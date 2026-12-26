import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
export const git = async (cwd, ...args) => (await exec('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 })).stdout.trim();

/** What a command of the app may know. The app runs code nobody has read yet, so it gets no keys of ours. */
const PLAIN = ['PATH', 'HOME', 'LANG', 'TMPDIR', 'SHELL', 'PLAYWRIGHT_BROWSERS_PATH'];
export const plainEnv = () => ({ ...Object.fromEntries(PLAIN.filter((name) => process.env[name]).map((name) => [name, process.env[name]])), CI: '1', NO_COLOR: '1', NG_CLI_ANALYTICS: 'false' });

const running = new Set();
/** Starts a command in a process group of its own, so that all it starts stops with it. `args` keeps it out of a shell. */
export function start(command, { cwd, env = plainEnv(), onLine = () => {}, signal, args, input } = {}) {
  const child = args ? spawn(command, args, { cwd, env, detached: true }) : spawn('sh', ['-c', command], { cwd, env, detached: true });
  running.add(child);
  const kill = () => {
    try { process.kill(-child.pid, 'SIGTERM'); } catch { /* It is gone already. */ }
  };
  if (signal?.aborted) kill();
  signal?.addEventListener('abort', kill, { once: true });
  child.stdin.on('error', () => {});
  child.stdin.end(input ?? '');
  for (const stream of [child.stdout, child.stderr]) {
    let rest = '';
    stream.setEncoding('utf8');
    stream.on('data', (text) => {
      const lines = (rest + text).split(/\r?\n/);
      rest = lines.pop();
      lines.forEach((line) => onLine(line));
    });
    stream.on('end', () => rest && onLine(rest));
  }
  const done = new Promise((resolve) => {
    child.on('error', (error) => { onLine(String(error)); running.delete(child); resolve(-1); });
    child.on('close', (code) => { running.delete(child); signal?.removeEventListener('abort', kill); resolve(code ?? -1); });
  });
  return { done, kill };
}
export const stopAll = () => running.forEach((child) => { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* Gone. */ } });
