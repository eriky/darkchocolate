import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync, cpSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { answerPrompt, firstPrompt, fixPrompt, issueText, mergePrompt, nextPrompt } from './prompts.mjs';
import { git, start } from './run.mjs';

const LIVE = 'refs/heads/apploop/live';
const NOTES = '.apploop-issue';
const APPLOOP = 'apploop';
const MOST_LINES = 2000;
/** It passed its checks, and its copy is up to try. */
const TRIED = ['ready', 'agreed'];
/** Something the person who asked can read. */
export class Refused extends Error {}
const quoted = (text) => `'${text.replaceAll("'", `'\\''`)}'`;
const now = () => new Date().toISOString();

/**
 * The loop: report, go, build, checks, try, live. Which step comes next is decided here, in plain code; the agents
 * only fill in a step. All it knows of an app is in `apploop.config.json`.
 *
 * new → (go) waiting → building → checking → ready → (who asked agrees) agreed → (a developer) publishing → live
 *            building → question → building;  ready, agreed → (a change) building;  any → stopped or failed → (go) again
 */
export class Engine extends EventEmitter {
  constructor({ root, config, builder, mail, home = join(root, '.apploop'), tools = resolve(import.meta.dirname, '..') }) {
    super();
    Object.assign(this, { root, config, builder, mail, home, tools });
    this.jobs = new Map(); // number → { abort, promise }
    this.previews = new Map(); // number → { port, kill }
    this.lines = new Map(); // `${number}/${step}` → string[]
    this.releasing = Promise.resolve();
    for (const folder of ['files', 'work', 'sites']) mkdirSync(join(home, folder), { recursive: true });
    const file = join(home, 'data.json');
    this.data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { issues: [], site: null };
  }

  // What is kept

  get issues() { return this.data.issues; }
  one(number) {
    const issue = this.issues.find((own) => own.number === number);
    if (!issue) throw new Refused('There is no such number.');
    return issue;
  }
  person(id) {
    const person = this.config.people.find((own) => own.id === id);
    if (!person) throw new Refused('Say who you are first.');
    return person;
  }
  nameOf = (id) => this.config.people.find((own) => own.id === id)?.name ?? 'AppLoop';
  save() {
    const file = join(this.home, 'data.json');
    writeFileSync(`${file}.new`, JSON.stringify(this.data, null, 1));
    renameSync(`${file}.new`, file);
    this.emit('change');
  }
  set(issue, change) {
    Object.assign(issue, change);
    this.save();
  }
  say(issue, by, text, more = {}) {
    issue.talk.push({ id: `s${issue.talk.length + 1}`, by, at: now(), text, ...more });
  }
  /** Tells whoever asked; `all` also those who voted for it. */
  tell(issue, subject, text, { all = false, devs = false } = {}) {
    const people = devs ? this.config.people.filter(({ dev }) => dev) : [issue.by, ...(all ? issue.votes : [])].map((id) => this.config.people.find((own) => own.id === id)).filter(Boolean);
    for (const person of people) this.mail({ to: !devs && person.id === issue.by && issue.mail ? issue.mail : person.mail, subject: `#${issue.number} ${subject}`, text: `Hello ${person.name},\n\n${text}\n\n“${issue.title}”\n${this.board(issue)}\n` });
    if (!devs) issue.news = [...new Set([...issue.news, ...people.map(({ id }) => id)])];
  }
  board = (issue) => `http://localhost:${this.config.live.port}/loop/${issue.number}`;
  url = (issue) => `http://localhost:${issue.preview.port}/`;
  work = (issue) => join(this.home, 'work', String(issue.number));

  // What people do

  report(by, own) {
    this.person(by);
    const day = Date.now() - 24 * 3600_000;
    if (this.issues.filter((one) => one.by === by && Date.parse(one.at) > day).length >= (this.config.perDay ?? 20)) throw new Refused('That is a lot for one day. Go on tomorrow, or call us.');
    const number = Math.max(0, ...this.issues.map((one) => one.number)) + 1;
    const folder = join(this.home, 'files', String(number));
    mkdirSync(folder, { recursive: true });
    const pictures = own.pictures.map(({ data, type, ...picture }, at) => {
      const file = `picture-${at + 1}.${type}`;
      writeFileSync(join(folder, file), data);
      return { ...picture, file };
    });
    const issue = { ...own, pictures, number, by, at: now(), state: 'new', votes: [], talk: [], steps: [], news: [], round: 0, cost: 0, session: null, preview: null, summary: '', agreed: null };
    this.issues.push(issue);
    this.save();
    if (!this.person(by).dev) this.tell(issue, 'came in', `${this.nameOf(by)} sent this. It waits for your go.`, { devs: true });
    this.save();
    return issue;
  }
  vote(by, number) {
    const issue = this.one(number);
    this.person(by);
    this.set(issue, { votes: issue.votes.includes(by) ? issue.votes.filter((id) => id !== by) : [...issue.votes, by] });
  }
  seen(by, number) {
    const issue = this.one(number);
    if (issue.news.includes(by)) this.set(issue, { news: issue.news.filter((id) => id !== by) });
  }
  /** Something said. When the builder waits for an answer, that is what it goes on with. */
  comment(by, number, text) {
    const issue = this.one(number);
    this.person(by);
    this.say(issue, by, text);
    if (by !== issue.by) issue.news = [...new Set([...issue.news, issue.by])];
    this.save();
    if (issue.state === 'question' && this.mayTry(by, issue)) this.enqueue(issue, answerPrompt(text));
  }
  mayTry = (by, issue) => by === issue.by || !!this.person(by).dev;
  dev(by) {
    if (!this.person(by).dev) throw new Refused('Only a developer can do that.');
  }
  /** One developer says yes: it is built, checked and put up to try. */
  go(by, number) {
    this.dev(by);
    const issue = this.one(number);
    if (!['new', 'stopped', 'failed'].includes(issue.state)) throw new Refused('It has been started already.');
    issue.goBy = by;
    this.tell(issue, 'is being made', `${this.nameOf(by)} said yes. You get a mail as soon as you can try it.`);
    this.enqueue(issue, null);
  }
  /** Asked while trying it: the preview changes under your hands. */
  change(by, number, text, part) {
    const issue = this.one(number);
    if (!this.mayTry(by, issue)) throw new Refused('Only who asked for it and the developers can change it.');
    if (!TRIED.includes(issue.state)) throw new Refused('Wait until it is ready to try.');
    this.say(issue, by, text, part ? { part } : {});
    this.enqueue(issue, nextPrompt(text, part));
  }
  async stop(by, number) {
    this.dev(by);
    const issue = this.one(number);
    if (['live', 'publishing', 'stopped'].includes(issue.state)) throw new Refused('There is nothing to stop.');
    this.jobs.get(number)?.abort.abort();
    await this.jobs.get(number)?.promise;
    await this.closePreview(issue);
    this.tell(issue, 'is not made for now', 'It stays on the list, with what was said about it.');
    this.set(issue, { state: 'stopped' });
    this.next();
  }
  /** Who asked is happy with it, as it is now: a developer has the last look. */
  async agree(by, number) {
    const issue = this.one(number);
    this.person(by);
    if (by !== issue.by) throw new Refused('Only who asked for it can say that this is it.');
    const ready = () => { if (issue.state !== 'ready') throw new Refused('It has to be ready and pass its checks first.'); };
    ready();
    const commit = await this.head(issue);
    ready();
    this.say(issue, by, 'This is what I meant.');
    if (!this.person(by).dev) this.tell(issue, 'waits for your last look', `${this.nameOf(by)} tried it and is happy with it. Try it and read the change (branch apploop/${number}), then put it live or say what should be different.`, { devs: true });
    this.set(issue, { state: 'agreed', agreed: { by, commit, at: now() } });
  }
  /** A developer had the last look: it goes live by itself. */
  publish(by, number) {
    this.dev(by);
    const issue = this.one(number);
    if (!TRIED.includes(issue.state)) throw new Refused('It has to be ready and pass its checks first.');
    if (issue.state !== 'agreed') throw new Refused('Who asked for it has to say first that this is it.');
    issue.liveBy = by;
    this.say(issue, by, 'Put it live.');
    this.set(issue, { state: 'publishing' });
    // One at a time: each is checked together with all that went before.
    this.releasing = this.releasing.then(() => this.job(issue, (signal) => this.release(issue, signal)));
  }
  /** The last release goes back at once. */
  async undo(by, number) {
    this.dev(by);
    const issue = this.one(number);
    const { live } = issue;
    if (issue.state !== 'live' || !live || (await git(this.root, 'rev-parse', LIVE)) !== live.commit) throw new Refused('Only what went live last can be taken back.');
    // A new version that is the old one again, so that nothing that was pushed has to be rewritten.
    const commit = await git(this.root, ...this.as(), 'commit-tree', await git(this.root, 'rev-parse', `${live.before.commit}^{tree}`), '-p', live.commit, '-m', `Take back: ${issue.title}\n\nAppLoop #${number}, by ${this.nameOf(by)}`);
    await git(this.root, 'update-ref', LIVE, commit, live.commit);
    Object.assign(this.data, { site: live.before.site, commit });
    this.say(issue, by, 'Took it back: the version before it is live again.');
    this.tell(issue, 'was taken back', 'Something was wrong with it, so the version before it is live again.');
    this.set(issue, { state: 'stopped', live: null });
    await this.push();
  }

  // The work

  /** What somebody agreed to is what was there then, so anything new has to be agreed to again. */
  enqueue(issue, prompt) {
    issue.agreed = null;
    issue.prompt = prompt;
    this.set(issue, { state: 'waiting' });
    this.next();
  }
  /** Starts what waits, as far as there are places to try something. A preview can take gigabytes, so there are few. */
  next() {
    for (const issue of this.issues.filter(({ state }) => state === 'waiting')) {
      if (this.jobs.has(issue.number)) continue;
      if (!this.previews.has(issue.number) && this.previews.size >= this.config.preview.ports.length) continue;
      if (!this.previews.has(issue.number)) this.previews.set(issue.number, { port: this.freePort(), kill: () => {} });
      void this.job(issue, (signal) => this.build(issue, issue.prompt, signal));
    }
  }
  freePort() {
    const used = [...this.previews.values()].map(({ port }) => port);
    return this.config.preview.ports.find((port) => !used.includes(port));
  }
  job(issue, run) {
    const abort = new AbortController();
    const promise = run(abort.signal).catch(async (error) => {
      if (abort.signal.aborted) return;
      console.error(error);
      await this.closePreview(issue);
      this.say(issue, APPLOOP, `It stopped: ${error.message}`);
      this.tell(issue, 'got stuck', error.message, { devs: true });
      this.set(issue, { state: 'failed' });
    }).finally(() => {
      this.jobs.delete(issue.number);
      this.next();
    });
    this.jobs.set(issue.number, { abort, promise });
    return promise;
  }
  /** Runs one step and keeps how it went. */
  async step(issue, id, name, run) {
    const step = { id: `${issue.round}-${id}`, name, round: issue.round, state: 'running', at: now(), ms: 0 };
    const lines = [];
    this.lines.set(`${issue.number}/${step.id}`, lines);
    issue.steps.push(step);
    this.save();
    const begun = Date.now();
    try {
      const result = await run((line) => { lines.push(line.replace(/\u001b\[[\d;]*[A-Za-z]/g, '')); if (lines.length > MOST_LINES) lines.shift(); });
      step.state = result === false ? 'failed' : 'done';
      return { ok: result !== false, result, name, lines };
    } catch (error) {
      step.state = 'failed';
      lines.push(error.message);
      throw error;
    } finally {
      step.ms = Date.now() - begun;
      this.save();
    }
  }
  /** A copy of the app of its own, with the notes of the visitor in it. */
  async prepare(issue) {
    const cwd = this.work(issue);
    const branch = `apploop/${issue.number}`;
    if (!existsSync(cwd)) {
      await git(this.root, 'worktree', 'prune');
      const known = await git(this.root, 'branch', '--list', branch);
      await git(this.root, 'worktree', 'add', ...(known ? [cwd, branch] : ['-b', branch, cwd, LIVE]));
      this.link(cwd);
      issue.session = null;
    }
    mkdirSync(join(cwd, NOTES), { recursive: true });
    for (const { file } of issue.pictures) copyFileSync(join(this.home, 'files', String(issue.number), file), join(cwd, NOTES, file));
    writeFileSync(join(cwd, NOTES, 'issue.md'), issueText(issue, this.nameOf));
    return cwd;
  }
  link(cwd) {
    for (const path of this.config.link ?? []) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      if (!existsSync(join(cwd, path))) symlinkSync(join(this.root, path), join(cwd, path));
    }
  }
  /** Before the builder begins, so that it is warm, and you can watch. */
  openPreview(issue, cwd) {
    const place = this.previews.get(issue.number);
    if (place.running) return;
    const lines = [];
    this.lines.set(`${issue.number}/preview`, lines);
    const { done, kill } = start(this.config.preview.command.replaceAll('{port}', place.port), { cwd, onLine: (line) => { lines.push(line); if (lines.length > MOST_LINES) lines.shift(); } });
    Object.assign(place, { kill, done, running: true });
    this.set(issue, { preview: { port: place.port, up: false } });
    void done.then(() => {
      place.running = false;
      if (issue.preview && this.previews.get(issue.number) === place) this.set(issue, { preview: { ...issue.preview, up: false } });
    });
    void (async () => {
      while (place.running && !issue.preview?.up) {
        const up = await fetch(`http://localhost:${place.port}/`).then(({ ok }) => ok, () => false);
        if (up && issue.preview && place.running) this.set(issue, { preview: { ...issue.preview, up: true } });
        else await new Promise((go) => setTimeout(go, 500));
      }
    })();
  }
  /** The place is free when the preview is really gone, with its port and its memory. */
  async closePreview(issue) {
    const place = this.previews.get(issue.number);
    issue.preview = null;
    place?.kill();
    await place?.done;
    this.previews.delete(issue.number);
  }
  async previewUp(issue, signal) {
    for (let tries = 0; !issue.preview?.up; tries++) {
      if (signal.aborted) return;
      if (tries > 360 || !this.previews.get(issue.number)?.running) throw new Error(`The preview does not start:\n${this.lines.get(`${issue.number}/preview`)?.slice(-15).join('\n')}`);
      await new Promise((go) => setTimeout(go, 500));
    }
  }

  /**
   * Waits until the copy shows what was just made. A server that is still starting misses a change, so each changed file
   * is touched once it is up; `preview.done` is what it prints when it has caught up.
   */
  async caughtUp(issue, cwd, signal, onLine) {
    await this.previewUp(issue, signal);
    const { done } = this.config.preview;
    if (!done || signal.aborted) return;
    const lines = this.lines.get(`${issue.number}/preview`);
    const times = () => lines.filter((line) => line.includes(done)).length;
    const before = times();
    for (const file of await this.files(cwd)) if (existsSync(join(cwd, file))) utimesSync(join(cwd, file), new Date(), new Date());
    for (let tries = 0; tries < 360 && !signal.aborted; tries++) {
      if (times() > before) return;
      await new Promise((go) => setTimeout(go, 250));
    }
    onLine('It took too long. Reload the copy when it does not show the change.');
  }

  async build(issue, prompt, signal) {
    this.set(issue, { state: 'building' });
    const cwd = await this.prepare(issue);
    this.openPreview(issue, cwd);
    let ask = prompt && issue.session ? prompt : `${firstPrompt(issueText(issue, this.nameOf))}${prompt ? `\n\n${prompt}` : ''}`;
    const { attempts, budget } = this.config.builder;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      issue.round += 1;
      this.set(issue, { state: 'building' });
      const { result: made } = await this.step(issue, 'make', attempt > 1 ? 'Mend' : 'Make', (onLine) => this.builder({ cwd, prompt: ask, session: issue.session, budget, signal, onLine }));
      signal.throwIfAborted();
      issue.session = made.session ?? null;
      issue.cost += made.cost ?? 0;
      if (made.status === 'question') {
        this.say(issue, APPLOOP, made.text, { question: true });
        this.tell(issue, 'has a question for you', `${made.text}\n\nAnswer on the page below and it goes on by itself.`);
        return this.set(issue, { state: 'question' });
      }
      if (this.config.tidy) await this.step(issue, 'tidy', 'Tidy', (onLine) => this.run(this.config.tidy, cwd, signal, onLine));
      const changed = await this.commit(issue, cwd, made.text);
      if (!changed && !(await this.differs(cwd))) throw new Error(`Nothing was changed. ${made.text}`);
      issue.summary = made.text;
      // First what somebody is waiting for, then the checks: together they take the machine from each other.
      await this.step(issue, 'show', 'Show', (onLine) => this.caughtUp(issue, cwd, signal, onLine));
      signal.throwIfAborted();
      const failed = await this.check(issue, cwd, signal);
      signal.throwIfAborted();
      if (!failed.length) {
        this.say(issue, APPLOOP, made.text);
        this.tell(issue, 'is ready to try', `${made.text}\n\nTry it here: ${this.url(issue)}?as=${issue.by}\nNot quite it? Point at it there and say what should be different. Happy? Say so with one button, and a developer puts it live.`);
        return this.set(issue, { state: 'ready' });
      }
      ask = fixPrompt(failed);
    }
    this.say(issue, APPLOOP, `After ${attempts} tries the checks still fail. A developer has to look at it.`);
    this.tell(issue, 'does not pass its checks', `It was tried ${attempts} times.`, { devs: true });
    await this.closePreview(issue);
    this.set(issue, { state: 'failed' });
  }
  run = async (command, cwd, signal, onLine, env) => (await start(`nice -n 10 sh -c ${quoted(command.replaceAll('{apploop}', quoted(this.tools)))}`, { cwd, signal, onLine, ...(env && { env }) }).done) === 0;
  /** Keeps what was made, without the notes and what is only linked. */
  async commit(issue, cwd, text) {
    await git(cwd, 'add', '-A', '--', '.', ...[NOTES, ...(this.config.link ?? [])].map((path) => `:(exclude)${path}`));
    const merging = existsSync(resolve(cwd, await git(cwd, 'rev-parse', '--git-path', 'MERGE_HEAD')));
    if (!merging && !(await git(cwd, 'diff', '--cached', '--name-only'))) return false;
    await git(cwd, ...this.as(), 'commit', '-q', '--no-verify', '-m', `${text.split('\n')[0].slice(0, 100)}\n\nAppLoop #${issue.number}: ${issue.title}`);
    return true;
  }
  as = () => ['-c', 'user.name=AppLoop', '-c', `user.email=${this.config.mail.from}`];
  files = async (cwd) => (await git(cwd, 'diff', '--name-only', '--no-renames', `${LIVE}...HEAD`)).split('\n').filter(Boolean);
  head = (issue) => git(this.work(issue), 'rev-parse', 'HEAD');
  differs = async (cwd) => (await this.files(cwd)).length > 0;

  /** All checks at once. The rules come from the running AppLoop, never from the copy that is judged. */
  async check(issue, cwd, signal) {
    this.set(issue, { state: 'checking' });
    writeFileSync(join(cwd, NOTES, 'issue.md'), issueText(issue, this.nameOf));
    const files = await this.files(cwd);
    const guard = this.step(issue, 'guard', 'Limits', async (onLine) => {
      const wrong = files.filter((file) => this.config.protect.some((path) => file === path || (path.endsWith('/') && file.startsWith(path))));
      wrong.forEach((file) => onLine(`${file} may not be changed by AppLoop. Put it back as it is on the live branch.`));
      return !wrong.length;
    });
    const steps = this.config.checks.filter(({ when }) => !when || files.some((file) => when.some((path) => file.startsWith(path)))).map(({ id, name, command, agent }) => {
      const env = agent ? { ...process.env, APPLOOP_BASE: LIVE } : undefined;
      return this.step(issue, id, name, (onLine) => this.run(command, cwd, signal, onLine, env));
    });
    return (await Promise.all([guard, ...steps])).filter(({ ok }) => !ok);
  }

  async release(issue, signal) {
    const cwd = this.work(issue);
    if ((await this.head(issue)) !== issue.agreed.commit) {
      this.say(issue, APPLOOP, 'It is not what was agreed to any more. Have another look.');
      this.tell(issue, 'needs another look', 'It changed after you agreed to it, so it did not go live.');
      return this.set(issue, { state: 'ready', agreed: null });
    }
    const before = { commit: await git(this.root, 'rev-parse', LIVE), site: this.data.site };
    const upToDate = await git(cwd, 'merge-base', '--is-ancestor', LIVE, 'HEAD').then(() => true, () => false);
    if (!upToDate) {
      issue.round += 1;
      const merged = await git(cwd, ...this.as(), 'merge', '-q', '--no-edit', LIVE).then(() => true, () => false);
      const failed = merged ? await this.check(issue, cwd, signal) : [];
      if (!merged || failed.length) {
        this.say(issue, APPLOOP, 'Something else went live first, and the two do not fit together yet. I am solving that; then have another look.');
        issue.agreed = null;
        const files = (await git(cwd, 'diff', '--name-only', '--diff-filter=U')).split('\n').filter(Boolean);
        return this.build(issue, merged ? fixPrompt(failed) : mergePrompt(files), signal);
      }
      this.set(issue, { state: 'publishing' });
    }
    const commit = await git(this.root, ...this.as(), 'commit-tree', await git(cwd, 'rev-parse', 'HEAD^{tree}'), '-p', before.commit, '-p', await git(cwd, 'rev-parse', 'HEAD'), '-m', `${issue.title}\n\nAppLoop #${issue.number}, go by ${this.nameOf(issue.goBy)}, agreed by ${this.nameOf(issue.agreed.by)}, put live by ${this.nameOf(issue.liveBy)}\n\n${issue.summary}`);
    // What was checked is what goes live: the same build, not a new one.
    this.keepSite(cwd, commit);
    await git(this.root, 'update-ref', LIVE, commit, before.commit);
    Object.assign(this.data, { site: commit, commit });
    await this.closePreview(issue);
    await git(this.root, 'worktree', 'remove', '--force', cwd);
    this.say(issue, APPLOOP, 'It is live.');
    this.tell(issue, 'is live', `${issue.summary}\n\nThank you for the idea.`, { all: true });
    this.set(issue, { state: 'live', live: { commit, before, at: now() } });
    await this.push();
  }
  keepSite(cwd, commit) {
    const to = this.site(commit);
    rmSync(to, { recursive: true, force: true });
    cpSync(join(cwd, this.config.live.folder), to, { recursive: true });
  }
  site = (commit) => join(this.home, 'sites', commit);
  async push() {
    if (this.config.live.push) await git(this.root, 'push', this.config.live.push.remote, `${LIVE}:refs/heads/${this.config.live.push.branch}`);
  }

  // Starting

  /** The live branch begins where you are now; your own branch is never touched. What was busy waits for a new go. */
  async open() {
    if (await git(this.root, 'branch', '--list', 'apploop')) throw new Error('You have a branch “apploop”, and git cannot keep “apploop/live” beside it. Give yours another name.');
    await git(this.root, 'rev-parse', '--verify', '-q', LIVE).catch(async () => git(this.root, 'update-ref', LIVE, await git(this.root, 'rev-parse', 'HEAD')));
    for (const issue of this.issues) {
      issue.preview = null;
      issue.steps.forEach((step) => { if (step.state === 'running') step.state = 'failed'; });
      if (['building', 'checking', 'publishing', 'waiting'].includes(issue.state)) {
        this.say(issue, APPLOOP, 'AppLoop was started again while this was busy. Give it a new go.');
        issue.state = 'failed';
      } else if (TRIED.includes(issue.state)) {
        if (this.previews.size < this.config.preview.ports.length && existsSync(this.work(issue))) {
          this.previews.set(issue.number, { port: this.freePort(), kill: () => {} });
          this.openPreview(issue, this.work(issue));
        } else issue.state = 'stopped';
      }
    }
    this.save();
    // Also when you put work of your own on the live branch while this was off.
    if (!this.data.site || this.data.commit !== (await git(this.root, 'rev-parse', LIVE)) || !existsSync(this.site(this.data.site))) await this.firstSite();
  }
  async firstSite() {
    const cwd = join(this.home, 'work', 'live');
    const commit = await git(this.root, 'rev-parse', LIVE);
    if (existsSync(cwd)) await git(this.root, 'worktree', 'remove', '--force', cwd);
    await git(this.root, 'worktree', 'prune');
    await git(this.root, 'worktree', 'add', '-q', '--detach', cwd, commit);
    this.link(cwd);
    const { command } = this.config.checks.find(({ id }) => id === 'build');
    const lines = [];
    if (!(await this.run(command, cwd, undefined, (line) => lines.push(line)))) throw new Error(`The app does not build as it is now:\n${lines.slice(-20).join('\n')}`);
    this.keepSite(cwd, commit);
    await git(this.root, 'worktree', 'remove', '--force', cwd);
    Object.assign(this.data, { site: commit, commit });
    this.save();
  }
}
