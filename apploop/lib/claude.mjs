import { start } from './run.mjs';

/**
 * One turn of Claude Code that can only read (and with `write`, change) files in `cwd`: no shell, no network and no
 * settings of this machine. What it works on was typed by a visitor, so it must not be able to do more than that.
 */
export async function claude({ cwd, prompt, schema, write = false, session, budget = 3, signal, onLine = () => {} }) {
  const tools = write ? 'Read,Glob,Grep,Edit,Write' : 'Read,Glob,Grep';
  const args = ['-p', '--restricted', '--strict-mcp-config', '--tools', tools, '--permission-mode', write ? 'acceptEdits' : 'default', '--output-format', 'stream-json', '--verbose', '--json-schema', JSON.stringify(schema), '--max-budget-usd', String(budget)];
  if (session) args.push('--resume', session);
  let result = null;
  const code = await start('claude', {
    args, cwd, env: process.env, signal, input: prompt,
    onLine: (line) => {
      let event;
      try { event = JSON.parse(line); } catch { return line.trim() && onLine(line); }
      if (event.type === 'result') result = event;
      for (const part of event.type === 'assistant' ? (event.message?.content ?? []) : []) {
        if (part.type === 'text' && part.text.trim()) onLine(part.text.trim());
        if (part.type === 'tool_use' && part.name !== 'StructuredOutput') onLine(`${part.name} ${part.input.file_path ?? part.input.pattern ?? ''}`.replace(`${cwd}/`, ''));
      }
    },
  }).done;
  if (!result?.structured_output) throw new Error(result?.result || result?.errors?.join(' ') || `Claude stopped without an answer (${result?.subtype ?? code}).`);
  return { ...result.structured_output, session: result.session_id, cost: result.total_cost_usd ?? 0 };
}

const BUILT = {
  type: 'object', additionalProperties: false, required: ['status', 'text'],
  properties: {
    status: { enum: ['built', 'question'], description: 'question: nothing sensible can be made before the person who asked answers' },
    text: { type: 'string', description: 'built: in one or two plain sentences, what is different now, for the person who asked. question: one short question in plain words.' },
  },
};
/** The builder: any function with this shape can take its place. */
export const claudeBuilder = (options) => claude({ ...options, write: true, schema: BUILT });
