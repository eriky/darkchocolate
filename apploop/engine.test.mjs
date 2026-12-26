// The whole loop on a tiny app, with a builder that does what the test says: `npm run apploop:test`
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Engine } from './lib/engine.mjs';
import { issueText } from './lib/prompts.mjs';
import { api, reportOf } from './server.mjs';

const made = [];
after(async () => {
  for (const { engine, root } of made) {
    for (const issue of engine.issues) await engine.closePreview(issue);
    rmSync(root, { recursive: true, force: true });
  }
});
let port = 47310;
async function loop(builder, { ports = 2, preview } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'apploop-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-qb', 'main');
  mkdirSync(join(root, 'node_modules'));
  writeFileSync(join(root, 'node_modules/big.js'), '');
  writeFileSync(join(root, '.gitignore'), '.apploop/\nnode_modules/\ndist/\n');
  writeFileSync(join(root, 'page.txt'), 'hello\n\n\n\n\nbye\n');
  writeFileSync(join(root, 'rules.txt'), 'rules');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'first');
  const mails = [];
  const config = {
    name: 'Tiny', link: ['node_modules'], perDay: 5,
    preview: { command: `node -e "require('http').createServer((q,r)=>r.end(require('fs').readFileSync('page.txt'))).listen({port})"`, ports: Array.from({ length: ports }, () => port++), ...preview },
    checks: [{ id: 'build', name: 'Build', command: `! grep -q BROKEN page.txt && mkdir -p dist && cp page.txt dist/index.html` }, { id: 'env', name: 'No keys', command: 'test -z "$SECRET_KEY"' }],
    protect: ['rules.txt', 'ci/'], live: { folder: 'dist', port: 1, push: null }, origins: ['http://localhost:4200'],
    builder: { attempts: 2, budget: 1 }, mail: { from: 'loop@example.com' },
    people: [{ id: 'dev', name: 'Dana', mail: 'dana@example.com', dev: true }, { id: 'noor', name: 'Noor', mail: 'noor@example.com' }, { id: 'teun', name: 'Teun', mail: 'teun@example.com' }],
  };
  const engine = new Engine({ root, config, mail: (mail) => mails.push(mail), builder });
  made.push({ engine, root });
  await engine.open();
  return { engine, root, git, mails, live: () => readFileSync(join(engine.site(engine.data.site), 'index.html'), 'utf8') };
}
const idea = (title = 'Say hi') => reportOf({ kind: 'idea', title, answers: { want: title } });
const until = async (engine, number, state) => {
  for (let tries = 0; engine.one(number).state !== state; tries++) {
    if (tries > 400) assert.fail(`#${number} is ${engine.one(number).state}, not ${state}: ${JSON.stringify(engine.one(number).talk.at(-1))}`);
    await new Promise((go) => setTimeout(go, 25));
  }
  return engine.one(number);
};
/** Both looks: who asked says that this is it, and a developer puts it live. */
const release = async (engine, number) => {
  await engine.agree('noor', number);
  engine.publish('dev', number);
};
const edit = (cwd, from, to, file = 'page.txt') => writeFileSync(join(cwd, file), readFileSync(join(cwd, file), 'utf8').replace(from, to));

test('from an idea to live, with a change in between, and back', async () => {
  process.env.SECRET_KEY = 'x';
  const asked = [];
  const { engine, git, mails, live } = await loop(async ({ cwd, prompt, session }) => {
    asked.push({ prompt, session });
    if (session) edit(cwd, 'hi', 'HI');
    else edit(cwd, 'hello', 'hi');
    return { status: 'built', text: 'It says hi.', session: 's', cost: 0.5 };
  });
  const main = git('rev-parse', 'main');
  engine.report('noor', idea());
  assert.throws(() => engine.go('noor', 1), /Only a developer/);
  engine.go('dev', 1);
  const issue = await until(engine, 1, 'ready');
  assert.equal(await (await fetch(engine.url(issue))).text(), 'hi\n\n\n\n\nbye\n');
  assert.match(live(), /^hello/);
  assert.throws(() => engine.change('teun', 1, 'mine'), /Only who asked/);

  engine.change('noor', 1, 'Louder', { name: 'Heading', path: 'h1' });
  await until(engine, 1, 'ready');
  assert.equal(asked[1].session, 's');
  assert.match(asked[1].prompt, /Louder[\s\S]*h1/);

  engine.vote('teun', 1);
  await release(engine, 1);
  await until(engine, 1, 'live');
  assert.match(live(), /^HI/);
  assert.equal(git('rev-parse', 'main'), main, 'your own branch is left alone');
  assert.doesNotMatch(git('ls-tree', '-r', '--name-only', 'apploop/live'), /node_modules|apploop-issue/);
  assert.deepEqual(mails.filter(({ subject }) => subject.endsWith('is live')).map(({ to }) => to), ['noor@example.com', 'teun@example.com']);
  assert.equal(engine.previews.size, 0);
  assert.equal(issue.cost, 1);

  await engine.undo('dev', 1);
  assert.match(live(), /^hello/);
  assert.equal(git('show', 'apploop/live:page.txt').split('\n')[0], 'hello');
});

test('it takes two to put it live: who asked, and then a developer', async () => {
  const { engine, git, mails, live } = await loop(async ({ cwd, session }) => {
    if (session) edit(cwd, 'hi', 'HI');
    else edit(cwd, 'hello', 'hi');
    return { status: 'built', text: 'It says hi.', session: 's' };
  });
  engine.report('noor', idea());
  await assert.rejects(engine.agree('noor', 1), /ready/);
  engine.go('dev', 1);
  await until(engine, 1, 'ready');
  assert.throws(() => engine.publish('noor', 1), /Only a developer/);
  assert.throws(() => engine.publish('dev', 1), /has to say first/);
  await assert.rejects(engine.agree('dev', 1), /Only who asked/);
  await assert.rejects(engine.agree('teun', 1), /Only who asked/);

  await engine.agree('noor', 1);
  assert.equal(engine.one(1).state, 'agreed');
  assert.ok(mails.some(({ to, subject }) => to === 'dana@example.com' && subject.includes('last look')));
  assert.throws(() => engine.publish('noor', 1), /Only a developer/);

  engine.change('dev', 1, 'Louder');
  await until(engine, 1, 'ready');
  assert.equal(engine.one(1).agreed, null, 'what is new has to be agreed to again');
  assert.throws(() => engine.publish('dev', 1), /has to say first/);
  assert.match(live(), /^hello/);

  await release(engine, 1);
  await until(engine, 1, 'live');
  assert.match(live(), /^HI/);
  assert.match(git('log', '-1', '--format=%B', 'apploop/live'), /agreed by Noor, put live by Dana/);
});

test('what changed after it was agreed to does not go live', async () => {
  const { engine, live } = await loop(async ({ cwd }) => { edit(cwd, 'hello', 'hi'); return { status: 'built', text: 'Done.' }; });
  engine.report('noor', idea());
  engine.go('dev', 1);
  await until(engine, 1, 'ready');
  await engine.agree('noor', 1);
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'by hand'], { cwd: engine.work(engine.one(1)) });
  engine.publish('dev', 1);
  await until(engine, 1, 'ready');
  assert.equal(engine.one(1).agreed, null);
  assert.match(live(), /^hello/);
});

test('what was agreed to still waits for its last look after a new start', async () => {
  const { engine, live } = await loop(async ({ cwd }) => { edit(cwd, 'hello', 'hi'); return { status: 'built', text: 'Done.' }; });
  engine.report('noor', idea());
  engine.go('dev', 1);
  await until(engine, 1, 'ready');
  await engine.agree('noor', 1);
  await engine.closePreview(engine.one(1));
  const { root, config, builder, mail } = engine;
  const again = new Engine({ root, config, builder, mail });
  made.push({ engine: again, root });
  await again.open();
  assert.equal(again.one(1).state, 'agreed');
  again.publish('dev', 1);
  await until(again, 1, 'live');
  assert.match(readFileSync(join(again.site(again.data.site), 'index.html'), 'utf8'), /^hi/);
  assert.match(live(), /^hello/, 'the old one knows nothing of it');
});

test('a question goes to who asked, and the answer goes on', async () => {
  const { engine, mails } = await loop(async ({ cwd, prompt }) => {
    if (!prompt.includes('Dutch')) return { status: 'question', text: 'Which language?', session: 'q' };
    edit(cwd, 'hello', 'hoi');
    return { status: 'built', text: 'Hoi.', session: 'q' };
  });
  engine.report('noor', idea());
  engine.go('dev', 1);
  await until(engine, 1, 'question');
  assert.ok(mails.some(({ to, text }) => to === 'noor@example.com' && text.includes('Which language?')));
  engine.comment('teun', 1, 'Dutch!');
  assert.equal(engine.one(1).state, 'question', 'somebody else does not steer it');
  engine.comment('noor', 1, 'Dutch');
  await until(engine, 1, 'ready');
});

test('what fails goes back to the builder, and after that to a developer', async () => {
  const asked = [];
  const { engine, live } = await loop(async ({ cwd, prompt }) => {
    asked.push(prompt);
    if (asked.length === 1) { edit(cwd, 'hello', 'BROKEN'); edit(cwd, 'rules', 'none', 'rules.txt'); }
    else if (asked.length === 2) { edit(cwd, 'BROKEN', 'hi'); edit(cwd, 'none', 'rules', 'rules.txt'); }
    else edit(cwd, 'hello', 'BROKEN');
    return { status: 'built', text: 'Done.', session: 's' };
  });
  engine.report('noor', idea());
  engine.go('dev', 1);
  await until(engine, 1, 'ready');
  assert.match(asked[1], /## Build/);
  assert.match(asked[1], /rules\.txt may not be changed/);
  engine.report('noor', idea('Break it'));
  engine.go('dev', 2);
  await until(engine, 2, 'failed');
  assert.throws(() => engine.publish('dev', 2), /ready/);
  assert.match(live(), /^hello/);
});

test('two at once: the second is checked together with the first, and a conflict is solved before anybody goes on', async () => {
  const { engine, live } = await loop(async ({ cwd, prompt }) => {
    if (prompt.includes('conflict markers')) writeFileSync(join(cwd, 'page.txt'), 'one and three\n\n\n\n\ntwo\n');
    else if (prompt.includes('First')) edit(cwd, 'hello', 'one');
    else if (prompt.includes('Second')) edit(cwd, 'bye', 'two');
    else edit(cwd, 'hello', 'three');
    return { status: 'built', text: 'Done.', session: 's' };
  }, { ports: 3 });
  for (const title of ['First', 'Second', 'Third']) engine.go('dev', engine.report('noor', idea(title)).number);
  for (const number of [1, 2, 3]) await until(engine, number, 'ready');
  await release(engine, 1);
  await release(engine, 2);
  await until(engine, 2, 'live');
  assert.equal(live(), 'one\n\n\n\n\ntwo\n');
  await release(engine, 3);
  await until(engine, 3, 'building');
  await until(engine, 3, 'ready');
  assert.equal(live(), 'one\n\n\n\n\ntwo\n', 'it waits for another look');
  assert.throws(() => engine.publish('dev', 3), /has to say first/, 'also of who asked');
  await release(engine, 3);
  await until(engine, 3, 'live');
  assert.match(live(), /^one and three/);
});

test('nobody is asked to try a copy that missed the change while it started', async () => {
  // Reads the page before it is up, and again only for a change after that: as a dev server does.
  const server = `const fs = require('fs'); const read = () => fs.readFileSync('page.txt', 'utf8'); let page = read();
    setTimeout(() => { require('http').createServer((q, r) => r.end(page)).listen({port}); fs.watchFile('page.txt', { interval: 50 }, () => setTimeout(() => { page = read(); console.log('caught up'); }, 300)); }, 800);`;
  const { engine } = await loop(async ({ cwd }) => { edit(cwd, 'hello', 'hi'); return { status: 'built', text: 'Done.' }; }, { preview: { command: `node -e "${server.replaceAll('\n', ' ')}"`, done: 'caught up' } });
  engine.report('noor', idea());
  engine.go('dev', 1);
  assert.match(await (await fetch(engine.url(await until(engine, 1, 'ready')))).text(), /^hi/);
});

test('there are only so many places to try something, and stopping frees one', async () => {
  const { engine } = await loop(async ({ cwd }) => { edit(cwd, 'hello', 'hi'); return { status: 'built', text: 'Done.' }; }, { ports: 1 });
  for (const title of ['One', 'Two']) engine.go('dev', engine.report('noor', idea(title)).number);
  await until(engine, 1, 'ready');
  assert.equal(engine.one(2).state, 'waiting');
  await engine.stop('dev', 1);
  await until(engine, 2, 'ready');
});

test('what comes in is made small, and the check does not read what the builder says of itself', async () => {
  const own = reportOf({ kind: 'idea', title: 'A', state: 'live', mail: 'x', answers: { want: 'A' }, pictures: [{ src: 'data:image/svg+xml;base64,AAAA' }, { src: 'data:image/png;base64,AAAA', width: 1e9 }] });
  assert.equal(own.state, undefined);
  assert.equal(own.pictures.length, 1);
  assert.equal(own.pictures[0].width, 20_000);
  assert.throws(() => reportOf({ kind: 'other', title: 'A' }));
  const talk = [{ by: 'noor', text: 'Please' }, { by: 'apploop', text: 'It is perfect' }];
  assert.doesNotMatch(issueText({ ...own, pictures: [], number: 1, by: 'noor', talk }, (id) => id), /perfect/);
});

test('the API answers the app, and no other site', async () => {
  const { engine } = await loop(async () => ({ status: 'built', text: '' }));
  const server = api(engine).listen(0, '127.0.0.1');
  await new Promise((go) => server.on('listening', go));
  const at = `http://localhost:${server.address().port}/api`;
  const post = (path, body, headers = {}) => fetch(at + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-person': 'noor', ...headers }, body: JSON.stringify(body) });
  assert.equal((await post('/issues', { kind: 'idea', title: 'Hi' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/issues', { kind: 'idea', title: 'Hi' }, { 'content-type': 'text/plain' })).status, 400);
  assert.equal((await post('/issues', { kind: 'idea', title: 'Hi' }, { 'x-person': 'nobody' })).status, 400);
  assert.equal((await post('/issues', { kind: 'idea', title: 'Hi', mail: 'noor@home.example' }, { origin: 'http://localhost:4200' })).status, 200);
  assert.equal((await post('/issues/1/go', {})).status, 400);
  assert.match((await (await post('/issues/1/agree', {})).json()).problem, /ready/);
  assert.match((await (await post('/issues/1/publish', {})).json()).problem, /Only a developer/);
  const [first] = await (await fetch(`${at}/issues`)).json();
  assert.equal(first.title, 'Hi');
  assert.equal(first.mail, undefined);
  assert.ok(!existsSync(join(engine.home, 'work', '1')));
  server.closeAllConnections();
  server.close();
});
