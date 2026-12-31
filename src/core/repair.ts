import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dump as dumpYaml } from "js-yaml";
import { freePersonId, makePersonId, resolvePerson, type PersonRecord } from "./people.js";
import { parseNoteText } from "./notes.js";
import { isValidDate } from "./dates.js";
import { readYamlFile, firstLineOf } from "./text.js";
import { LadderlineError } from "./errors.js";

/**
 * Where 0.1.x could leave a person's files outside a folder of their own:
 * the workspace root (every name whose ID came out empty, like "प्रिया",
 * shared it), ladders/ (a person called "Ladders") and archived/ ("Archived").
 */
export type LegacyLocation = "" | "ladders" | "archived";
const LOCATIONS: LegacyLocation[] = ["", "ladders", "archived"];

export interface LeftoverNote {
  filename: string;
  date: string;
  firstLine: string;
}

export interface LegacyLeftover {
  location: LegacyLocation;
  /** For messages: "the workspace root", "ladders/" or "archived/". */
  where: string;
  /** The person.yaml found there, if it can be read. */
  person?: PersonRecord;
  personProblem?: string;
  /** The folder the person would move to. */
  proposedId: string;
  notes: LeftoverNote[];
  /** .md files there that aren't notes (no frontmatter, or no valid date). They always stay. */
  otherFiles: string[];
}

const whereLabel = (location: LegacyLocation) => (location === "" ? "the workspace root" : `${location}/`);

function readLeftoverPerson(dir: string): { person?: PersonRecord; problem?: string } {
  const path = join(dir, "person.yaml");
  if (!existsSync(path)) return {};
  try {
    const data = readYamlFile(path) as Record<string, unknown> | null;
    if (data && typeof data.name === "string" && data.name.trim() !== "") {
      return { person: { name: data.name, ladder: String(data.ladder ?? ""), as: String(data.as ?? "") as PersonRecord["as"] } };
    }
    return { problem: `person.yaml has no name` };
  } catch (err) {
    return { problem: `person.yaml isn't valid YAML (${firstLineOf(err)})` };
  }
}

function findLeftoverAt(workspacePath: string, location: LegacyLocation): LegacyLeftover | undefined {
  const dir = join(workspacePath, location);
  if (!existsSync(dir)) return undefined;
  const { person, problem } = readLeftoverPerson(dir);

  const notes: LeftoverNote[] = [];
  const otherFiles: string[] = [];
  const mdFiles = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => e.name)
    .sort();
  for (const filename of mdFiles) {
    const parsed = parseNoteText(readFileSync(join(dir, filename), "utf-8"));
    const date = parsed.ok ? parsed.fields.date : undefined;
    if (parsed.ok && typeof date === "string" && isValidDate(date)) {
      notes.push({ filename, date, firstLine: parsed.body.split("\n").find((l) => l.trim() !== "")?.trim() ?? "" });
    } else {
      otherFiles.push(filename);
    }
  }

  if (!person && !problem && notes.length === 0) return undefined;
  const base = makePersonId(person?.name ?? "") || "person";
  return {
    location,
    where: whereLabel(location),
    person,
    personProblem: problem,
    proposedId: freePersonId(workspacePath, base).id,
    notes,
    otherFiles,
  };
}

/** Everything 0.1.x left outside a person's folder. Only `repair` acts on it. */
export function findLegacyLeftovers(workspacePath: string): LegacyLeftover[] {
  return LOCATIONS.map((loc) => findLeftoverAt(workspacePath, loc)).filter((l): l is LegacyLeftover => l !== undefined);
}

/** A one-line pointer to `ladderline repair`, or undefined if there's nothing to repair. */
export function legacyLeftoverHint(workspacePath: string): string | undefined {
  let leftovers: LegacyLeftover[];
  try {
    leftovers = findLegacyLeftovers(workspacePath);
  } catch {
    return undefined;
  }
  if (leftovers.length === 0) return undefined;
  const places = leftovers.map((l) => l.where).join(", ");
  return `0.1.x left a person's files in ${places}. Run "ladderline repair" to move them to the right person's folder.`;
}

/**
 * Sets the person: field in a note's frontmatter, and changes nothing else:
 * not the other fields, the text, the line endings or a byte-order mark.
 */
export function setPersonField(raw: string, id: string): string {
  const bom = raw.startsWith("﻿") ? "﻿" : "";
  const text = raw.slice(bom.length);
  // Each line keeps its own ending, so a file with mixed line endings stays as it is.
  const parts = text.split(/(\r\n|\r|\n)/);
  const lines = parts.filter((_, i) => i % 2 === 0);
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === "---");
  if (lines[0].trim() !== "---" || end === -1) throw new LadderlineError(`This note has no frontmatter to update.`);

  const personLine = dumpYaml({ person: id }).trimEnd();
  const index = lines.slice(1, end).findIndex((line) => /^person\s*:/.test(line));
  if (index === -1) parts.splice(2, 0, personLine, parts[1]);
  else parts[(index + 1) * 2] = personLine;
  return bom + parts.join("");
}

/**
 * Moves one note to a new path, setting only its person: field. Returns why it
 * was left alone, if it was: text that isn't UTF-8 can't be rewritten safely.
 */
function moveNote(from: string, to: string, id: string): string | undefined {
  const bytes = readFileSync(from);
  const raw = bytes.toString("utf-8");
  if (!Buffer.from(raw, "utf-8").equals(bytes)) return "it isn't saved as UTF-8 text — save it as UTF-8, then run repair again";
  writeFileSync(to, setPersonField(raw, id), { flag: "wx" });
  unlinkSync(from);
  return undefined;
}

export interface RepairResult {
  id: string;
  moved: string[];
  skipped: Array<{ file: string; reason: string }>;
}

/**
 * Moves one leftover person into a new folder of their own: their person.yaml
 * and only the notes listed (the rest stay where they are). The folder ID is
 * worked out again now, so it is always a new, empty folder, and no file is
 * ever overwritten. In each moved note only the person: field changes.
 */
export function applyRepair(workspacePath: string, location: LegacyLocation, options: { notes: string[] }): RepairResult {
  const leftover = findLeftoverAt(workspacePath, location);
  if (!leftover?.person) {
    throw new LadderlineError(
      `There's no readable person.yaml in ${whereLabel(location)}, so there's no one to move these notes to.`,
      leftover?.personProblem ? `${leftover.personProblem}. Fix it, or move the notes by hand.` : `Nothing was changed.`
    );
  }

  const id = leftover.proposedId;
  const sourceDir = join(workspacePath, location);
  const targetDir = join(workspacePath, id);
  mkdirSync(targetDir); // not recursive: fails rather than reuse a folder that appeared meanwhile

  const moved: string[] = [];
  const skipped: RepairResult["skipped"] = [];

  writeFileSync(join(targetDir, "person.yaml"), readFileSync(join(sourceDir, "person.yaml")), { flag: "wx" });
  unlinkSync(join(sourceDir, "person.yaml"));
  moved.push("person.yaml");

  const known = new Set(leftover.notes.map((n) => n.filename));
  for (const filename of options.notes) {
    if (!known.has(filename)) {
      skipped.push({ file: filename, reason: `isn't one of the notes in ${leftover.where}` });
      continue;
    }
    // The folder was created just now, so every name in it is free.
    const reason = moveNote(join(sourceDir, filename), join(targetDir, filename), id);
    if (reason) skipped.push({ file: filename, reason });
    else moved.push(filename);
  }
  return { id, moved, skipped };
}

/** The first file name not used in `dir`: x.md, then x-2.md, x-3.md … */
function freeNoteName(dir: string, filename: string): string {
  const stem = filename.replace(/\.md$/, "");
  let name = filename;
  for (let n = 2; existsSync(join(dir, name)); n++) name = `${stem}-${n}.md`;
  return name;
}

export interface AssignResult {
  id: string;
  moved: Array<{ from: string; to: string }>;
  skipped: Array<{ file: string; reason: string }>;
}

/**
 * Moves leftover notes that have no person.yaml next to them to someone who is
 * already tracked (a name or id:<id>). A note whose file name is taken gets a
 * free one, and only its person: field changes.
 */
export function assignLeftoverNotes(workspacePath: string, location: LegacyLocation, ref: string, notes: string[]): AssignResult {
  const person = resolvePerson(workspacePath, ref, { repairHint: false });
  const leftover = findLeftoverAt(workspacePath, location);
  if (leftover?.person || leftover?.personProblem) {
    throw new LadderlineError(`There's a person.yaml in ${leftover.where}, so its notes can't be given to someone else yet.`, `Nothing was changed.`);
  }

  const result: AssignResult = { id: person.id, moved: [], skipped: [] };
  const known = new Set(leftover?.notes.map((n) => n.filename));
  for (const filename of notes) {
    if (!known.has(filename)) {
      result.skipped.push({ file: filename, reason: `isn't one of the notes in ${whereLabel(location)}` });
      continue;
    }
    const to = freeNoteName(person.dir, filename);
    const reason = moveNote(join(workspacePath, location, filename), join(person.dir, to), person.id);
    if (reason) result.skipped.push({ file: filename, reason });
    else result.moved.push({ from: filename, to });
  }
  return result;
}
