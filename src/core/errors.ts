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
  constructor(path: string, public reason: string) {
    super(
      `"${path}" isn't a valid ladder file: ${reason}.`,
      `A ladder needs a "ladder" name and a "competencies" list, each with an "id" and "name".`
    );
  }
}

export class LadderFileMissingError extends LadderlineError {
  constructor(path: string, isFolder: boolean) {
    super(
      isFolder ? `"${path}" is a folder, not a ladder file.` : `There's no file at "${path}".`,
      `Nothing was changed. Check the path, for example: ladderline ladder add company-ladder.yaml`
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

/** The name belongs to someone already, and nothing given tells the two apart. */
export class PersonAlreadyTrackedError extends LadderlineError {
  constructor(name: string, existing: string, example: string, tip?: string) {
    super(
      `"${name}" is already tracked (${existing}).`,
      `Nothing was changed. If this is a different person, use their full name, or add --email or --about to tell them apart, for example:\n  ${example}${tip ? `\n  ${tip}` : ""}`
    );
  }
}

export class InvalidEmailError extends LadderlineError {
  constructor(email: string) {
    super(`"${email}" isn't a valid email.`, `Nothing was changed. Use one address, for example: --email meera@example.com`);
  }
}

export class InvalidAboutError extends LadderlineError {
  constructor(problem: string) {
    super(`That About line can't be used: ${problem}.`, `Nothing was changed. Keep it short, for example: --about "${ABOUT_EXAMPLE}"`);
  }
}

export class EmailTakenError extends LadderlineError {
  constructor(email: string, person: { name: string; id: string }) {
    super(
      `The email "${email}" is already used by "${person.name}" (ID: ${person.id}).`,
      `Nothing was changed. Two people can't have the same email.`
    );
  }
}

/** An About line for hints, that fits any department. */
export const ABOUT_EXAMPLE = "Team lead, Pune";

export interface ListedPerson {
  id: string;
  archived?: boolean;
  record: { name: string; ladder: string };
  /** Their About line, or else their email, if they have one. */
  detail?: string;
  /** Their person.yaml can't be used, so there may be no ladder to show. */
  broken?: boolean;
}

/** One line per person, for messages that list several: name, About or email, ID and ladder. */
export function describePeople(people: ListedPerson[]): string {
  return people
    .map((p) => {
      const detail = p.broken ? "person.yaml is broken" : `ladder: ${p.record.ladder}`;
      return `  - ${p.record.name}${p.detail ? ` — ${p.detail}` : ""} — ID: ${p.archived ? `archived/${p.id}` : p.id} — ${detail}${p.archived ? " (archived)" : ""}`;
    })
    .join("\n");
}

export class AmbiguousPersonError extends LadderlineError {
  /** One of the matches as id:<id>, so each command can show how to type it (see pickById). */
  public exampleRef: string;

  constructor(ref: string, public people: ListedPerson[]) {
    const example = people.filter((p) => !p.broken).at(-1) ?? people[people.length - 1];
    const exampleRef = `id:${example.archived ? `archived/${example.id}` : example.id}`;
    super(`"${ref}" matches ${people.length} people, so nothing was changed:\n${describePeople(people)}`, pickById(`"${exampleRef}"`));
    this.exampleRef = exampleRef;
  }
}

/** The hint under an ambiguous name. `form` is what to type, which depends on the command. */
export function pickById(form: string): string {
  return `Pick one by ID, for example: ${form}`;
}

/** The person exists, but their person.yaml can't be used. Not the same as "isn't tracked". */
export class BrokenPersonFileError extends LadderlineError {
  constructor(ref: string, broken: { file: string; problem: string; suggestion?: string }, extra?: string) {
    super(
      `"${ref}" can't be used, because their file is broken: ${broken.file} ${broken.problem}.`,
      [`Nothing was changed. Fix that file, then try again.`, extra, broken.suggestion].filter(Boolean).join("\n  ")
    );
  }
}

export class IdPrefixNameError extends LadderlineError {
  constructor(name: string) {
    super(
      `Can't track "${name}": a name can't start with "id:", because Ladderline reads that as a person's ID.`,
      `Nothing was changed. Use the person's name, and add --id <id> if you want to choose their ID.`
    );
  }
}

export class InvalidPersonIdError extends LadderlineError {
  constructor(id: string, suggested: string) {
    super(
      `"${id}" isn't a valid ID: an ID is lowercase letters, marks and digits (any script) joined by single dashes, at most 60 characters.`,
      suggested ? `Nothing was changed. Try: --id ${suggested}` : `Nothing was changed.`
    );
  }
}

export class ReservedPersonIdError extends LadderlineError {
  constructor(id: string) {
    super(
      `"${id}" can't be used as an ID: it's reserved (Ladderline's own folders, and names Windows can't use for a folder).`,
      `Nothing was changed. Choose another --id.`
    );
  }
}

export class PersonIdTakenError extends LadderlineError {
  constructor(id: string, takenBy: { name: string; archived: boolean }) {
    super(
      `The ID "${id}" is already used by ${takenBy.archived ? "an archived person, " : ""}"${takenBy.name}".`,
      `Nothing was changed. IDs are never reused, so choose another --id.`
    );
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
  constructor(name: string, extra: { closest?: string; hint?: string; /** Purge only: full names that start with what was typed. */ fullNames?: string[]; ladder: { arg: string; tip?: string } }) {
    const isId = name.startsWith("id:");
    const { arg, tip } = extra.ladder;
    const base = extra.fullNames?.length
      ? `To purge someone, give their full name, for example: "${extra.fullNames[0]}"`
      : extra.closest
      ? `Did you mean: ${extra.closest}?`
      : `Run: ladderline track "${isId ? "<name>" : name}" --ladder ${arg} --as <report|self|mentee|cross-team|peer>${tip ? `\n  ${tip}` : ""}`;
    const message = extra.fullNames?.length ? `"${name}" isn't anyone's full name.` : `"${name}" isn't tracked${isId ? "" : " yet"}.`;
    super(message, extra.hint ? `${base}\n  ${extra.hint}` : base);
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
  constructor(
    personName: string,
    cycleName: string,
    /** Notes that couldn't be used, so the command can still show why. */
    public warnings: Array<{ file: string; message: string; suggestion?: string }> = [],
    /** Notes from this cycle that can't be in a case because they have no tag. */
    public untagged?: { files: string[]; tags: string[] }
  ) {
    super(
      `No ${untagged?.files.length ? "tagged " : ""}notes found for "${personName}" in cycle "${cycleName}".`,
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
        ? `Can't track "${name}": a person's ID becomes their folder name, and this name gives an empty ID (it has no letters or digits).`
        : `Can't track "${name}": its ID "${slug}" is a reserved folder name (Ladderline's own folders, and names Windows can't use for a folder).`,
      slug === ""
        ? `Nothing was changed. A name needs at least one letter or digit, in any script.`
        : `Nothing was changed. Add a surname or initial, for example: ladderline track "${name} K." …, or choose an --id.`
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
      `--filename takes just the file name of a .md note, like 2026-02-10-ownership.md — no folders and no "..". Nothing was changed.`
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


export class LadderLocationError extends LadderlineError {
  constructor(ladder: string, hint: { file: string; tip?: string }) {
    super(
      `"${ladder}" can't be used as a ladder: it must be the name of a file directly inside ladders/.`,
      `Use only the file's name, for example ladder: ${hint.file}${hint.tip ? `\n  ${hint.tip}` : ""}`
    );
  }
}

export class InvalidCaseFormatError extends LadderlineError {
  constructor(format: string, formats: string[]) {
    super(`"${format}" isn't a format case can write.`, `Formats that work: ${formats.join(", ")}`);
  }
}

/** The filters are fine, but nothing in the workspace matches them. */
export class NothingMatchedError extends LadderlineError {}

export class InvalidPortError extends LadderlineError {
  constructor(value: string) {
    super(
      `"${value}" isn't a valid --port: use a whole number from 1 to 65535, or 0 for any free port.`,
      `For example: ladderline dashboard --port 4200`
    );
  }
}

export class PortUnavailableError extends LadderlineError {
  constructor(port: number, inUse: boolean, freePort: number) {
    super(
      inUse ? `Port ${port} is already in use, maybe by another dashboard.` : `This computer doesn't allow Ladderline to use port ${port}.`,
      `Try: ladderline dashboard --port ${freePort}`
    );
  }
}

export class UnreadableZipError extends LadderlineError {
  constructor(path: string, reason: string) {
    super(`"${path}" can't be read as a zip made by ladderline export: ${reason}`, `Nothing was imported. Check the path and the file.`);
  }
}

export class InvalidImportEntryError extends LadderlineError {
  constructor(entryName: string, problem: string) {
    super(`"${entryName}" ${problem}.`, `Nothing was imported.`);
  }
}

export class LinkInTheWayError extends LadderlineError {
  constructor(path: string) {
    super(
      `"${path}" is a link, and import never writes through a link, because it can lead outside the workspace.`,
      `Nothing was imported. Replace the link with a real file or folder, or remove it, then try again.`
    );
  }
}

export class ImportTooLargeError extends LadderlineError {
  constructor(found: string) {
    super(
      `This zip unpacks to ${found}, and import takes at most 20,000 files and 200 MB.`,
      `Nothing was imported. If you trust this zip, unzip it by hand instead.`
    );
  }
}

/** One ID held by different people here and in a zip. A name is undefined if it can't be read. */
export interface PersonClash {
  id: string;
  here?: string;
  inZip?: string;
}

export class DifferentPeopleError extends LadderlineError {
  constructor(clashes: PersonClash[]) {
    const who = (name?: string) => (name === undefined ? "a name that can't be read" : `"${name}"`);
    super(
      `The zip and this workspace use the same ID for different people, so nothing was imported:\n` +
        clashes.map((c) => `  - ${c.id}: ${who(c.here)} here, ${who(c.inZip)} in the zip`).join("\n"),
      `To keep them apart, import the zip in a folder with no Ladderline workspace in it or above it. If it's the same person, write their name the same way in both person.yaml files, then try again.`
    );
  }
}
