// Shared base class for every Ladderline-specific, "expected" error.
// Commands throw these; a single catch-all in cli.ts renders them as
// ✗ <message> / <suggestion> instead of a raw stack trace.
//
// This file starts small on purpose — it grows in Phase 4 once `note`
// needs "did you mean" fuzzy matching. Starting it now (rather than
// waiting) means `init` already follows the refuse-and-explain
// philosophy from day one, instead of a special case being bolted on later.

export class LadderlineError extends Error {
  constructor(message: string, public suggestion?: string) {
    super(message);
  }
}

export class WorkspaceAlreadyExistsError extends LadderlineError {
  constructor(path: string) {
    super(
      `A Ladderline workspace already exists  at "${path}".`,
      `Nothing was changed. Delete that folder first if you really want to start over.`
    );
  }
}

export class WorkspaceNotFoundError extends LadderlineError {
  constructor() {
    super(
      `No Ladderline workspace found here or in any parent folder.`,
      `Run: ladderline init`
    );
  }
}

export class InvalidLadderFileError extends LadderlineError {
  constructor(path: string, reason: string) {
    super(
      `"${path}" isn't a valid ladder file: ${reason}.`,
      `A ladder needs a "ladder" name and a "competencies" list, each with an "id" and "name".`
    );
  }
}

export class LadderAlreadyExistsError extends LadderlineError {
  constructor(filename: string) {
    super(
      `A ladder named "${filename}" is already registered in this workspace.`,
      `Nothing was changed.`
    );
  }
}

export class LadderNotFoundError extends LadderlineError {
  constructor(filename: string, available: string[]) {
    const closest = findClosestMatch(filename, available);
    super(
      `"${filename}" isn't a ladder registered in this workspace.`,
      closest ? `Did you mean: ${closest}?` : `Run: ladderline ladder list`
    );
  }
}

export class PersonAlreadyTrackedError extends LadderlineError {
  constructor(name: string) {
    super(`"${name}" is already tracked.`, `Nothing was changed.`);
  }
}

export class InvalidRelationshipError extends LadderlineError {
  constructor(value: string, validValues: string[]) {
    const closest = findClosestMatch(value, validValues);
    super(
      `"${value}" isn't a valid --as value.`,
      closest ? `Did you mean: ${closest}?` : `Valid values: ${validValues.join(", ")}`
    );
  }
}

/**
 * Simple Levenshtein-distance based "did you mean" suggestion, shared
 * by every error type above that needs one — one implementation, used
 * consistently for tags, ladder names, relationship values, and later
 * person names and cycle names too.
 */
export function findClosestMatch(input: string, options: string[]): string | undefined {
  if (options.length === 0) return undefined;

  function distance(a: string, b: string): number {
    const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
      new Array(b.length + 1).fill(0)
    );
    for (let i = 0; i <= a.length; i++) dp[i][0] = i;
    for (let j = 0; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        dp[i][j] =
          a[i - 1] === b[j - 1]
            ? dp[i - 1][j - 1]
            : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
    return dp[a.length][b.length];
  }

  let best: string | undefined;
  let bestDistance = Infinity;
  for (const option of options) {
    const d = distance(input, option);
    if (d < bestDistance) {
      bestDistance = d;
      best = option;
    }
  }

  const threshold = Math.max(2, Math.floor(input.length / 3));
  return bestDistance <= threshold ? best : undefined;
}

export class PersonNotTrackedError extends LadderlineError {
  constructor(name: string) {
    super(
      `"${name}" isn't tracked yet.`,
      `Run: ladderline track "${name}" --ladder <file> --as <report|self|mentee|cross-team|peer>`
    );
  }
}

export class MissingTagError extends LadderlineError {
  constructor() {
    super(
      `A note needs either --tag <id> or the explicit --notag flag.`,
      `This is deliberate — it stops a tag from being silently skipped by accident.`
    );
  }
}

export class InvalidTagError extends LadderlineError {
  constructor(tag: string, validTags: string[]) {
    const closest = findClosestMatch(tag, validTags);
    super(
      `"${tag}" isn't a competency on this person's ladder.`,
      closest ? `Did you mean: ${closest}?` : `Use --notag if this genuinely doesn't fit a tag yet.`
    );
  }
}

export class CycleAlreadyExistsError extends LadderlineError {
  constructor(name: string) {
    super(`A cycle named "${name}" already exists.`, `Nothing was changed.`);
  }
}

export class InvalidDateRangeError extends LadderlineError {
  constructor(start: string, end: string) {
    super(
      `Invalid cycle range: start (${start}) must be before end (${end}).`,
      `Check the --start and --end dates and try again.`
    );
  }
}

export class CycleNotFoundError extends LadderlineError {
  constructor(name: string, available: string[]) {
    const closest = findClosestMatch(name, available);
    super(
      `"${name}" isn't a defined cycle.`,
      closest ? `Did you mean: ${closest}?` : `Run: ladderline cycle add ${name} --start <date> --end <date>`
    );
  }
}

export class EmptyCaseError extends LadderlineError {
  constructor(personName: string, cycleName: string) {
    super(
      `No notes found for "${personName}" in cycle "${cycleName}".`,
      `Nothing to build a case from yet.`
    );
  }
}

export class NoteNotFoundError extends LadderlineError {
  constructor(personName: string) {
    super(`No note matches those details for "${personName}".`, `Nothing was changed.`);
  }
}

export class AmbiguousNoteError extends LadderlineError {
  constructor(personName: string, candidates: string[]) {
    super(
      `More than one note matches for "${personName}": ${candidates.join(", ")}`,
      `Be more specific, or pass --filename <exact file> to pick one.`
    );
  }
}

export class LadderInUseError extends LadderlineError {
  constructor(filename: string, people: string[]) {
    super(
      `${people.length} ${people.length === 1 ? "person is" : "people are"} still assigned to "${filename}": ${people.join(", ")}`,
      `Reassign them first, or use --force to remove it anyway.`
    );
  }
}

export class InvalidPersonNameError extends LadderlineError {
  constructor(name: string, slug: string) {
    super(
      slug === ""
        ? `Can't track "${name}": a person's ID becomes their folder name, and this name gives an empty ID (only the letters a–z and digits 0–9 are kept).`
        : `Can't track "${name}": its ID "${slug}" is a folder name reserved for Ladderline itself.`,
      slug === ""
        ? `Nothing was changed. Include a Latin-letter spelling in the name, for example "प्रिया (Priya)" — the ID is then made from that part.`
        : `Nothing was changed. Add a surname or initial, for example: ladderline track "${name} K." …`
    );
  }
}

export class UnsafePersonFolderError extends LadderlineError {
  constructor(name: string, action: "archive" | "purge", path: string) {
    super(
      `Refusing to ${action} "${name}": its folder would be "${path}", which isn't one person's folder inside the workspace.`,
      `Nothing was changed. This can happen with a workspace made by an older version — move or delete that person's files by hand.`
    );
  }
}

export class InvalidDateError extends LadderlineError {
  constructor(value: string, label: string) {
    super(
      `"${value}" isn't a valid ${label}: use a real calendar date in YYYY-MM-DD form.`,
      `For example 2026-02-10. Nothing was changed.`
    );
  }
}

export class InvalidCycleNameError extends LadderlineError {
  constructor(name: string) {
    super(
      `"${name}" can't be used as a folder name, and cycle names become folders under cases/.`,
      `Use letters, digits, spaces, dots, dashes or underscores, for example 2026-Q1. Avoid / \\ : * ? " < > |, names made only of dots, and a trailing dot or space.`
    );
  }
}

export class InvalidNoteFilenameError extends LadderlineError {
  constructor(filename: string, personName: string) {
    super(
      `"${filename}" isn't the name of a note file in ${personName}'s folder.`,
      `--filename takes just the file name of a .md note, like 2026-02-10-reliability.md — no folders and no "..". Nothing was changed.`
    );
  }
}

export class UnsafeImportEntryError extends LadderlineError {
  constructor(entryName: string) {
    super(
      `The zip contains "${entryName}", which would be written outside the ladderline/ folder.`,
      `Nothing was imported. Only import zips made by ladderline export, or check this one by hand.`
    );
  }
}
