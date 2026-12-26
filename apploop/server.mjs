// AppLoop beside your app: `node apploop/server.mjs`. Only for your own machine: whoever can reach it can say they are
// anybody. Before others use it, put a login in front of `personOf`.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { claudeBuilder } from './lib/claude.mjs';
import { Engine, Refused } from './lib/engine.mjs';
import { mailer } from './lib/mail.mjs';
import { git, stopAll } from './lib/run.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.ts': 'text/plain; charset=utf-8' };
const MOST = 40 * 1024 * 1024;

const text = (value, most = 4000) => (typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, most) : '');
const list = (value, most) => (Array.isArray(value) ? value.slice(0, most) : []);
const size = (value) => Math.max(0, Math.min(20_000, Math.round(Number(value) || 0)));
const partOf = (own) => (own && typeof own === 'object' ? { name: text(own.name, 200), path: text(own.path, 500), page: text(own.page, 300) } : null);
/** What came in, down to what we know. Nobody's own fields get into the store. */
export function reportOf(own) {
  const title = text(own?.title, 200);
  if (!title || !['problem', 'idea', 'question', 'praise'].includes(own.kind)) throw new Refused('Tell us a little more.');
  const answers = Object.fromEntries(Object.entries(own.answers ?? {}).slice(0, 20).map(([id, answer]) => [text(id, 40), Array.isArray(answer) ? list(answer, 20).map((one) => text(one, 500)) : answer === true ? true : text(answer)]));
  return {
    kind: own.kind, title, answers, part: partOf(own.part), mail: text(own.mail, 200),
    facts: list(own.facts, 20).map((fact) => ({ id: text(fact?.id, 60), name: text(fact?.name, 60), value: text(fact?.value, 300), ...(fact?.lines && { lines: list(fact.lines, 20).map((line) => text(line, 300)) }) })),
    pictures: list(own.pictures, 6).flatMap((picture) => {
      const [, type, data] = /^data:image\/(png|webp|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(picture?.src ?? '') ?? [];
      return data ? [{ id: text(picture.id, 60), name: text(picture.name, 100), width: size(picture.width), height: size(picture.height), marks: JSON.stringify(picture.marks ?? []).length < 200_000 ? list(picture.marks, 100) : [], type, data: Buffer.from(data, 'base64') }] : [];
    }),
  };
}

async function bodyOf(request) {
  // A form on another site can post, but not with this type and not without asking first.
  if (!request.headers['content-type']?.startsWith('application/json')) throw new Refused('Send JSON.');
  const parts = [];
  let length = 0;
  for await (const part of request) {
    if ((length += part.length) > MOST) throw new Refused('That is too large.');
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts).toString() || '{}'); } catch { throw new Refused('That is no JSON.'); }
}
const send = (response, status, body) => {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  response.end(JSON.stringify(body));
};

/** The API the app talks to. */
export function api(engine) {
  const { config } = engine;
  const known = () => [...config.origins, `http://localhost:${config.live.port}`, ...config.preview.ports.map((port) => `http://localhost:${port}`)];
  const listeners = new Set();
  let soon = null;
  engine.on('change', () => {
    soon ??= setTimeout(() => {
      soon = null;
      listeners.forEach((response) => response.write('data: change\n\n'));
    }, 60);
  });
  const personOf = (request) => String(request.headers['x-person'] ?? '');

  return createServer(async (request, response) => {
    const { origin, host } = request.headers;
    const { pathname: path, searchParams } = new URL(request.url, 'http://localhost');
    // Another site may not use it, also not under a name of its own that leads here.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host ?? '') || (origin && !known().includes(origin))) return send(response, 403, { problem: 'Not from here.' });
    if (origin) for (const [name, value] of [['access-control-allow-origin', origin], ['vary', 'origin'], ['access-control-allow-headers', 'content-type, x-person'], ['access-control-allow-methods', 'GET, POST']]) response.setHeader(name, value);
    if (request.method === 'OPTIONS') return response.writeHead(204).end();
    try {
      const [, number, what, file] = /^\/api\/issues\/(\d+)(?:\/([a-z]+))?(?:\/([\w.-]+))?$/.exec(path) ?? [];
      if (request.method === 'GET') {
        if (path === '/api/hello') {
          const port = Number(new URL(origin ?? 'http://localhost').port);
          return send(response, 200, { name: config.name, people: config.people.map(({ id, name, dev = false }) => ({ id, name, dev })), trying: engine.issues.find(({ preview }) => preview?.port === port)?.number ?? null, live: `http://localhost:${config.live.port}/` });
        }
        if (path === '/api/issues') return send(response, 200, engine.issues.map(({ session, prompt, mail, ...issue }) => issue));
        if (path === '/api/events') {
          response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
          response.write('data: change\n\n');
          listeners.add(response);
          return void request.on('close', () => listeners.delete(response));
        }
        if (what === 'lines') return send(response, 200, engine.lines.get(`${engine.one(Number(number)).number}/${searchParams.get('step')}`) ?? []);
        if (what === 'files') {
          const own = engine.one(Number(number)).pictures.find((picture) => picture.file === file);
          if (own) {
            response.writeHead(200, { 'content-type': TYPES[extname(own.file)], 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' });
            return void createReadStream(join(engine.home, 'files', number, own.file)).pipe(response);
          }
        }
      } else if (request.method === 'POST') {
        const by = personOf(request);
        const body = await bodyOf(request);
        const at = Number(number);
        if (path === '/api/issues') return send(response, 200, { number: engine.report(by, reportOf(body)).number });
        const said = text(body.text);
        const needed = () => { if (!said) throw new Refused('Say something first.'); return said; };
        const act = { vote: () => engine.vote(by, at), seen: () => engine.seen(by, at), comment: () => engine.comment(by, at, needed()), go: () => engine.go(by, at), change: () => engine.change(by, at, needed(), partOf(body.part)), agree: () => engine.agree(by, at), publish: () => engine.publish(by, at), stop: () => engine.stop(by, at), undo: () => engine.undo(by, at) }[what];
        if (act) {
          await act();
          return send(response, 200, {});
        }
      }
      send(response, 404, { problem: 'There is nothing here.' });
    } catch (error) {
      if (!(error instanceof Refused)) console.error(error);
      if (!response.headersSent) send(response, error instanceof Refused ? 400 : 500, { problem: error instanceof Refused ? error.message : 'Something went wrong here.' });
    }
  });
}

/** The live app: the files of the last release. */
export const site = (engine) => createServer((request, response) => {
  const root = engine.data.site && engine.site(engine.data.site);
  if (!root || !existsSync(root)) return response.writeHead(503, { 'content-type': TYPES['.html'], 'retry-after': '5' }).end('<!doctype html><meta http-equiv="refresh" content="5"><p>The first version is being built.');
  let path;
  try { path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); } catch { return response.writeHead(400).end(); }
  let file = normalize(join(root, path));
  const isFile = (own) => existsSync(own) && statSync(own).isFile();
  if (!file.startsWith(root + sep) || !isFile(file)) {
    if (extname(path)) return response.writeHead(404).end();
    file = join(root, 'index.html');
  }
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
  createReadStream(file).pipe(response);
});

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const root = await git(process.cwd(), 'rev-parse', '--show-toplevel');
  const config = JSON.parse(readFileSync(join(root, 'apploop.config.json'), 'utf8'));
  const engine = new Engine({ root, config, builder: claudeBuilder, mail: mailer(config.mail, join(root, '.apploop', 'mail')) });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopAll(); process.exit(0); });
  api(engine).listen(config.api.port, '127.0.0.1');
  site(engine).listen(config.live.port, '127.0.0.1');
  console.log(`AppLoop for ${config.name}\n  the app   http://localhost:${config.live.port}/\n  the board http://localhost:${config.live.port}/loop`);
  await engine.open();
  console.log('Ready.');
}
