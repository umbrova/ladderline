import { existsSync, writeFileSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import { basename, join } from "node:path";
import { load as parseYaml, dump as dumpYaml } from "js-yaml";
import { resolvePerson, listTrackedPeople, personLabels, personRef, type Person } from "./people.js";
import { loadLadder, getValidTags } from "./ladder.js";
import { cycleMatcher, findCycleForDate } from "./cycles.js";
import { assertValidDate, isValidDate, localToday } from "./dates.js";
import { normalizeText, firstLineOf } from "./text.js";
import {
  LadderlineError,
  MissingTagError,
  InvalidTagError,
  NoteNotFoundError,
  AmbiguousNoteError,
  InvalidNoteFilenameError,
  findClosestMatch,
} from "./errors.js";

export interface NoteFrontmatter {
  person?: string;
  tag?: string;
  date: string;
  cycle?: string;
}

export interface NoteOptions {
  tag?: string;
  notag?: boolean;
  date?: string;
  text: string;
}

export interface Note {
  filename: string;
  frontmatter: NoteFrontmatter;
  body: string;
}

export interface ProblemText {
  message: string;
  suggestion?: string;
}

/** A note file that can't be used, and why. It's left out of cases and counts, but always reported. */
export interface NoteProblem {
  personId: string;
  personName: string;
  filename: string;
  /** Path inside the workspace, like sarah-chen/2026-02-10-ownership.md. */
  file: string;
  message: string;
  suggestion?: string;
  /** The same in the dashboard's words, where they differ. */
  onDashboard?: ProblemText;
  /** The note's text, when it could be read, so the dashboard can still show it. */
  body?: string;
  date?: string;
}

// ---------------------------------------------------------------------------
// Parsing one note file
// ---------------------------------------------------------------------------

type ParsedNote =
  | { ok: true; fields: Record<string, unknown>; body: string }
  | { ok: false; message: string; body?: string };

/**
 * Splits a note into its YAML frontmatter and its text. Accepts a BOM and
 * Windows line endings. Never throws: anything wrong comes back as a message.
 */
export function parseNoteText(raw: string): ParsedNote {
  const lines = normalizeText(raw).split("\n");
  if (lines[0].trim() !== "---") {
    return { ok: false, message: "has no frontmatter: a note must start with a --- line", body: lines.join("\n").trim() };
  }
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === "---");
  if (end === -1) {
    return { ok: false, message: "has frontmatter that is never closed with a --- line", body: lines.slice(1).join("\n").trim() };
  }
  const body = lines.slice(end + 1).join("\n").trim();
  let fields: unknown;
  try {
    fields = parseYaml(lines.slice(1, end).join("\n"));
  } catch (err) {
    return { ok: false, message: `has frontmatter that isn't valid YAML (${firstLineOf(err)})`, body };
  }
  if (typeof fields !== "object" || fields === null || Array.isArray(fields)) {
    return { ok: false, message: "has frontmatter that isn't a list of fields like date: 2026-02-10", body };
  }
  return { ok: true, fields: fields as Record<string, unknown>, body };
}

/** Checks a parsed note's fields. validTags is the person's ladder, or undefined if it can't be loaded. */
function checkFields(fields: Record<string, unknown>, validTags?: string[]): { frontmatter?: NoteFrontmatter; message?: string; suggestion?: string; onDashboard?: ProblemText } {
  const { date, tag, cycle, person } = fields;
  if (date === undefined || date === null || date === "") return { message: "has no date" };
  if (typeof date !== "string" || !isValidDate(date)) {
    return { message: `has an invalid date "${String(date)}"`, suggestion: "Use a real date in YYYY-MM-DD form, for example date: 2026-02-10." };
  }
  // The dashboard says "skill", but the file to fix has a tag: field.
  const fix = "Fix the tag: line in the file.";
  if (tag !== undefined && tag !== null && typeof tag !== "string") {
    const value = JSON.stringify(tag);
    return { message: `has a tag that isn't text: ${value}`, onDashboard: { message: `has a skill that isn't text: ${value}`, suggestion: fix } };
  }
  if (typeof tag === "string" && validTags && !validTags.includes(tag)) {
    const closest = findClosestMatch(tag, validTags);
    return {
      message: `has an unknown tag "${tag}"`,
      suggestion: closest ? `Did you mean: ${closest}?` : `Tags on this person's ladder: ${validTags.join(", ")}`,
      onDashboard: {
        message: `has an unknown skill "${tag}"`,
        suggestion: closest ? `Did you mean: ${closest}? ${fix}` : `Skills on this person's ladder: ${validTags.join(", ")}. ${fix}`,
      },
    };
  }
  return {
    frontmatter: {
      ...(person !== undefined && person !== null ? { person: String(person) } : {}),
      date,
      ...(typeof tag === "string" && tag !== "" ? { tag } : {}),
      ...(cycle !== undefined && cycle !== null && cycle !== "" ? { cycle: String(cycle) } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Reading a person's notes
// ---------------------------------------------------------------------------

function noteFilesIn(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => entry.name)
    .sort();
}

/**
 * Every note file of one person: the usable notes, and a problem for each file
 * that can't be used. One bad file never hides or breaks the others.
 */
export function readPersonNotes(workspacePath: string, person: Person): { notes: Note[]; problems: NoteProblem[] } {
  let validTags: string[] | undefined;
  try {
    validTags = getValidTags(loadLadder(workspacePath, person.record.ladder));
  } catch (err) {
    if (!(err instanceof LadderlineError)) throw err;
    // A missing or broken ladder is reported for the person (see listPeople); tags just can't be checked.
  }

  const notes: Note[] = [];
  const problems: NoteProblem[] = [];
  const folder = person.archived ? `archived/${person.id}` : person.id;

  for (const filename of noteFilesIn(person.dir)) {
    const problem = (message: string, extra: Partial<NoteProblem> = {}): NoteProblem => ({
      personId: person.id,
      personName: person.record.name,
      filename,
      file: `${folder}/${filename}`,
      message,
      ...extra,
    });

    let raw: string;
    try {
      raw = readFileSync(join(person.dir, filename), "utf-8");
    } catch (err) {
      problems.push(problem(`can't be read (${firstLineOf(err)})`));
      continue;
    }

    const parsed = parseNoteText(raw);
    if (!parsed.ok) {
      problems.push(problem(parsed.message, { body: parsed.body }));
      continue;
    }
    const checked = checkFields(parsed.fields, validTags);
    if (!checked.frontmatter) {
      const date = typeof parsed.fields.date === "string" ? parsed.fields.date : undefined;
      problems.push(problem(checked.message!, { suggestion: checked.suggestion, onDashboard: checked.onDashboard, body: parsed.body, date }));
      continue;
    }
    notes.push({ filename, frontmatter: checked.frontmatter, body: parsed.body });
  }

  return { notes, problems };
}

export function listNotesWithProblems(workspacePath: string, personRefOrName: string): { notes: Note[]; problems: NoteProblem[] } {
  return readPersonNotes(workspacePath, resolvePerson(workspacePath, personRefOrName));
}

/** The usable notes of one person (a name or id:<id>). */
export function listNotes(workspacePath: string, personRefOrName: string): Note[] {
  return listNotesWithProblems(workspacePath, personRefOrName).notes;
}

/** Problems with note files, for one person (a name or id:<id>) or for every active person. */
export function listNoteProblems(workspacePath: string, filters: { person?: string } = {}): NoteProblem[] {
  const people = filters.person ? [resolvePerson(workspacePath, filters.person)] : listTrackedPeople(workspacePath);
  return people.flatMap((p) => readPersonNotes(workspacePath, p).problems);
}

export interface ListedNote {
  personId: string;
  personName: string;
  personLabel: string;
  filename: string;
  file: string;
  frontmatter: NoteFrontmatter;
  body: string;
  /** Set only for a note that can't be used (with includeProblems). */
  problem?: ProblemText & { onDashboard?: ProblemText };
}

/**
 * Notes across people. Usable notes only, unless includeProblems: then every
 * bad note file is listed too (first), marked with its problem, so it can
 * always be seen. Filters on tag, cycle and notag apply to usable notes.
 */
export function listAllNotes(
  workspacePath: string,
  filters: { person?: string; tag?: string; cycle?: string; notagOnly?: boolean; includeProblems?: boolean }
): ListedNote[] {
  const everyone = listTrackedPeople(workspacePath);
  const labels = personLabels(everyone);
  const targets = filters.person ? [resolvePerson(workspacePath, filters.person)] : everyone;

  const inCycle = filters.cycle ? cycleMatcher(workspacePath, filters.cycle) : undefined;
  const notes: ListedNote[] = [];
  const bad: ListedNote[] = [];
  for (const person of targets) {
    const base = { personId: person.id, personName: person.record.name, personLabel: labels.get(person.id) ?? person.record.name };
    const { notes: personNotes, problems } = readPersonNotes(workspacePath, person);
    for (const note of personNotes) {
      if (filters.tag && note.frontmatter.tag !== filters.tag) continue;
      if (inCycle && !inCycle(note.frontmatter)) continue;
      if (filters.notagOnly && note.frontmatter.tag) continue;
      notes.push({ ...base, ...note, file: `${person.id}/${note.filename}` });
    }
    if (filters.includeProblems) {
      for (const p of problems) {
        bad.push({
          ...base,
          filename: p.filename,
          file: p.file,
          frontmatter: { date: p.date ?? "" },
          body: p.body ?? "",
          problem: { message: p.message, suggestion: p.suggestion, onDashboard: p.onDashboard },
        });
      }
    }
  }

  notes.sort((a, b) => b.frontmatter.date.localeCompare(a.frontmatter.date));
  return [...bad, ...notes];
}

/**
 * Notes without a tag, either for one person or across everyone tracked.
 * This is the same underlying data as the dashboard's "Notes" tab
 * filtered to tag: none — one implementation, not two.
 */
export function listNotagNotes(workspacePath: string, personRefOrName?: string): ListedNote[] {
  return listAllNotes(workspacePath, { person: personRefOrName, notagOnly: true });
}

// ---------------------------------------------------------------------------
// Adding and deleting
// ---------------------------------------------------------------------------

export function addNote(
  workspacePath: string,
  personRefOrName: string,
  options: NoteOptions
): { path: string; warning?: string } {
  const person = resolvePerson(workspacePath, personRefOrName);

  if (!options.tag && !options.notag) {
    throw new MissingTagError();
  }

  // The date becomes part of the file name, so it must be a real YYYY-MM-DD date.
  if (options.date !== undefined) {
    assertValidDate(options.date, "--date");
  }

  if (options.tag) {
    const validTags = getValidTags(loadLadder(workspacePath, person.record.ladder));
    if (!validTags.includes(options.tag)) {
      throw new InvalidTagError(options.tag, validTags);
    }
  }

  const date = options.date ?? localToday();
  const cycle = findCycleForDate(workspacePath, date);
  const warning = cycle
    ? undefined
    : `No defined cycle covers ${date} — note saved without a cycle. Run: ladderline cycle add <name> --start <date> --end <date>`;

  const tagPart = options.tag ?? "notag";
  let filename = `${date}-${tagPart}.md`;
  let counter = 2;
  while (existsSync(join(person.dir, filename))) {
    filename = `${date}-${tagPart}-${counter}.md`;
    counter++;
  }

  const frontmatter: NoteFrontmatter = {
    person: person.id,
    date,
    ...(options.tag ? { tag: options.tag } : {}),
    ...(cycle ? { cycle } : {}),
  };

  const content = `---\n${dumpYaml(frontmatter)}---\n${options.text}\n`;
  const filePath = join(person.dir, filename);
  writeFileSync(filePath, content, { flag: "wx" });

  return { path: filePath, warning };
}

export function findMatchingNotes(
  workspacePath: string,
  personRefOrName: string,
  options: { tag?: string; notag?: boolean; date: string }
): Note[] {
  return listNotes(workspacePath, personRefOrName).filter((n) => {
    if (n.frontmatter.date !== options.date) return false;
    if (options.notag) return !n.frontmatter.tag;
    return n.frontmatter.tag === options.tag;
  });
}

export function deleteNote(
  workspacePath: string,
  personRefOrName: string,
  options: { tag?: string; notag?: boolean; date: string; filename?: string }
): string {
  const person = resolvePerson(workspacePath, personRefOrName);
  const label = person.record.name;

  if (options.filename) {
    // Only a .md note file directly inside the person's folder: no folders, no "..".
    const filename = options.filename;
    if (filename !== basename(filename) || /[\\/]/.test(filename) || !filename.endsWith(".md")) {
      throw new InvalidNoteFilenameError(filename, label);
    }
    if (!noteFilesIn(person.dir).includes(filename)) throw new NoteNotFoundError(label);
    const path = join(person.dir, filename);
    unlinkSync(path);
    return path;
  }

  const matches = findMatchingNotes(workspacePath, personRef(person), {
    tag: options.tag,
    notag: options.notag,
    date: options.date,
  });

  if (matches.length === 0) throw new NoteNotFoundError(label);
  if (matches.length > 1) {
    throw new AmbiguousNoteError(label, matches.map((m) => m.filename));
  }

  const path = join(person.dir, matches[0].filename);
  unlinkSync(path);
  return path;
}
