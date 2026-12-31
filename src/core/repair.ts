import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dump as dumpYaml } from "js-yaml";
import { freePersonId, makePersonId, type PersonRecord } from "./people.js";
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
  return `0.1.x left a person's files in ${places}. Run "ladderline repair" to move them into a folder of their own.`;
}

/**
 * Sets the person: field in a note's frontmatter, and changes nothing else:
 * not the other fields, the text, the line endings or a byte-order mark.
 */
export function setPersonField(raw: string, id: string): string {
  const bom = raw.startsWith("﻿") ? "﻿" : "";
  const text = raw.slice(bom.length);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(eol);
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === "---");
  if (lines[0].trim() !== "---" || end === -1) throw new LadderlineError(`This note has no frontmatter to update.`);

  const personLine = dumpYaml({ person: id }).trimEnd();
  const index = lines.slice(1, end).findIndex((line) => /^person\s*:/.test(line));
  if (index === -1) lines.splice(1, 0, personLine);
  else lines[index + 1] = personLine;
  return bom + lines.join(eol);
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
  const move = (filename: string, transform: (raw: string) => string) => {
    const from = join(sourceDir, filename);
    const to = join(targetDir, filename);
    if (existsSync(to)) {
      skipped.push({ file: filename, reason: `${id}/${filename} already exists` });
      return;
    }
    writeFileSync(to, transform(readFileSync(from, "utf-8")), { flag: "wx" });
    unlinkSync(from);
    moved.push(filename);
  };

  move("person.yaml", (raw) => raw);
  const known = new Set(leftover.notes.map((n) => n.filename));
  for (const filename of options.notes) {
    if (!known.has(filename)) {
      skipped.push({ file: filename, reason: `isn't one of the notes in ${leftover.where}` });
      continue;
    }
    move(filename, (raw) => setPersonField(raw, id));
  }
  return { id, moved, skipped };
}
