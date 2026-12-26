import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { start } from './run.mjs';

const line = (text) => String(text).replace(/[\r\n]+/g, ' ').trim();
export const isAddress = (text) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(text ?? '');

/** Keeps every mail as a file, and hands it to `command` (such as `msmtp -t`) when there is one. */
export function mailer({ from, command }, folder) {
  mkdirSync(folder, { recursive: true });
  let count = 0;
  return ({ to, subject, text }) => {
    if (!isAddress(to)) return;
    const mail = [`From: AppLoop <${line(from)}>`, `To: ${to}`, `Subject: =?UTF-8?B?${Buffer.from(line(subject)).toString('base64')}?=`, `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', text, ''].join('\n');
    writeFileSync(join(folder, `${Date.now()}-${++count}.eml`), mail);
    console.log(`[mail] ${to}: ${line(subject)}`);
    if (command) start(command, { input: mail, onLine: (own) => console.log(`[mail] ${own}`) });
  };
}
