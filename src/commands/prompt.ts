import { createInterface, type Interface } from "node:readline";

/**
 * Interactive prompts. These live in commands/, not core/ — core functions
 * stay pure and testable without needing to mock stdin; only this
 * command-layer helper touches the terminal directly.
 *
 * All prompts share ONE readline interface that queues incoming lines.
 * Creating a new interface per question hangs on piped (non-TTY) stdin,
 * because the first interface consumes the whole stream; with a shared
 * queue, `printf '1\ny\n' | ladderline repair` answers each question in
 * turn. When input ends, any remaining question gets an empty answer
 * (which every caller treats as "no").
 */
let rl: Interface | undefined;
const lines: string[] = [];
const waiting: Array<(line: string) => void> = [];
let ended = false;

function reader(): Interface {
  if (!rl) {
    rl = createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
    rl.on("line", (line) => {
      const next = waiting.shift();
      if (next) next(line);
      else lines.push(line);
    });
    rl.on("close", () => {
      ended = true;
      while (waiting.length > 0) waiting.shift()!("");
    });
  }
  return rl;
}

/** Asks a question and returns the answer as typed (trimmed). */
export async function ask(question: string): Promise<string> {
  const r = reader();
  process.stdout.write(`${question} `);
  if (lines.length > 0) return lines.shift()!.trim();
  if (ended) return "";
  r.resume();
  const answer = await new Promise<string>((resolve) => waiting.push(resolve));
  return answer.trim();
}

/** Stops reading from stdin, so the process can exit. Call once a command is done asking. */
export function closePrompts(): void {
  rl?.close();
  rl = undefined;
  lines.length = 0;
  ended = false;
}

/** A simple y/N confirmation prompt. */
export async function confirm(question: string): Promise<boolean> {
  return /^y(es)?$/i.test(await ask(`${question} (y/N)`));
}

/**
 * A "type the exact text to confirm" prompt, used for the most
 * destructive actions (untrack --purge) — the same pattern GitHub uses
 * for deleting a repository.
 */
export async function confirmByTyping(question: string, requiredText: string): Promise<boolean> {
  return (await ask(question)) === requiredText;
}
