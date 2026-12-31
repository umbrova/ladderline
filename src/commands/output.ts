import chalk from "chalk";
import { AmbiguousPersonError, LadderlineError, pickById } from "../core/errors.js";

// A long debugging session traced a real "no color" bug on Windows to a
// stale npm symlink resolution (fixed by `npm rm -g` + `npm link` again) —
// once that was fixed, isTTY reported correctly even through npm's .cmd
// shim wrapper. We never got a clean, isolated test of isTTY alone (without
// this fallback) on a correctly-linked install, so it's unconfirmed whether
// isTTY is fully reliable through the shim in every case. MSYSTEM (set by
// Git Bash) is kept as a low-cost fallback signal — redundant in the common
// case, but cheap insurance against an isTTY edge case we haven't isolated.
// Trade-off: this can't distinguish "a real interactive Git Bash window"
// from "Git Bash, but output redirected to a file" — both have MSYSTEM
// set — so color could leak into a redirected log file in that rare case.
const isInteractive = Boolean(process.stdout.isTTY) || Boolean(process.env.MSYSTEM);
chalk.level = isInteractive ? 3 : 0;

export function printInfo(message: string): void {
  console.log(chalk.cyan("ℹ") + " " + message);
}

export function printSuccess(message: string): void {
  console.log(chalk.green("✓") + " " + message);
}

export function printWarning(message: string): void {
  console.warn(chalk.yellow("⚠") + " " + message);
}

/** One ⚠ line per file that couldn't be used, naming the file, with its suggestion underneath. */
export function printFileWarnings(warnings: Array<{ file: string; message: string; suggestion?: string }>): void {
  for (const w of warnings) {
    printWarning(w.file ? `${w.file} ${w.message}` : w.message);
    if (w.suggestion) console.warn("  " + w.suggestion.replace(/\n/g, "\n  "));
  }
}

const GIT_PATHS_SHOWN = 5;

/** Says which .git files and folders export or import skipped. */
export function printGitSkipped(paths: string[]): void {
  if (paths.length === 0) return;
  const more = paths.length - GIT_PATHS_SHOWN;
  printInfo(`Skipped Git's own files, which Ladderline never copies: ${paths.slice(0, GIT_PATHS_SHOWN).join(", ")}${more > 0 ? ` and ${more} more` : ""}`);
}

/**
 * How a command takes a person, for its "Pick one by ID" hint. `ref` is like
 * id:priya-mobile. Most commands use --person, so that's the usual form.
 */
export type PersonForm = (ref: string) => string;
export const personOption: PersonForm = (ref) => `--person "${ref}"`;

export function suggestionFor(err: LadderlineError, personForm: PersonForm = personOption): string | undefined {
  return err instanceof AmbiguousPersonError ? pickById(personForm(err.exampleRef)) : err.suggestion;
}

export function printErrorAndSetExitCode(err: unknown, personForm?: PersonForm): void {
  if (err instanceof LadderlineError) {
    console.error(chalk.red("✗") + " " + err.message);
    const suggestion = suggestionFor(err, personForm);
    if (suggestion) console.error("  " + suggestion);
    process.exitCode = 1;
    return;
  }
  throw err;
}