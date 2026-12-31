import { existsSync, mkdirSync, writeFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { dump as dumpYaml } from "js-yaml";
import {
  LadderlineError,
  PersonAlreadyTrackedError,
  PersonNotTrackedError,
  InvalidRelationshipError,
  LadderNotFoundError,
  InvalidPersonNameError,
  UnsafePersonFolderError,
  AmbiguousPersonError,
  InvalidPersonIdError,
  ReservedPersonIdError,
  PersonIdTakenError,
  findClosestMatch,
} from "./errors.js";
import { listLadders, loadLadder } from "./ladder.js";
import { isDirectChildFolder } from "./safe-path.js";
import { readYamlFile, firstLineOf } from "./text.js";
import { legacyLeftoverHint } from "./repair.js";

export const VALID_RELATIONSHIPS = ["report", "self", "mentee", "cross-team", "peer"] as const;
export type Relationship = (typeof VALID_RELATIONSHIPS)[number];

export interface PersonRecord {
  name: string;
  ladder: string;
  as: Relationship;
}

/**
 * A tracked (or archived) person. Their ID is their folder name, exactly as it
 * is on disk — never rebuilt from their name — so a 0.1.x folder like jos/ for
 * "José" keeps working, and two people called Priya can live side by side.
 */
export interface Person {
  id: string;
  /** Absolute path of the person's folder. */
  dir: string;
  archived: boolean;
  record: PersonRecord;
}

/** A problem that affects one person (or one file), shown without stopping anyone else. */
export interface PersonWarning {
  personId?: string;
  file: string;
  message: string;
  suggestion?: string;
}

/** The 0.1.x ID rule (a–z and 0–9 only). Kept for reference: new IDs use makePersonId(). */
export function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// ---------------------------------------------------------------------------
// IDs and name matching
// ---------------------------------------------------------------------------

export const PERSON_ID_MAX_LENGTH = 60;

/** Folders inside the workspace that belong to Ladderline itself, never to a person. */
const LADDERLINE_FOLDERS = ["ladders", "archived"];
/** Names Windows can't use for a folder, whatever the case. */
const WINDOWS_DEVICE_NAMES = ["con", "prn", "aux", "nul", ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n) => [`com${n}`, `lpt${n}`])];
const RESERVED_IDS = new Set([...LADDERLINE_FOLDERS, ...WINDOWS_DEVICE_NAMES]);

/** How two IDs compare: in NFC and ignoring case, as Windows and macOS compare folder names. */
export function idKey(id: string): string {
  return id.normalize("NFC").toLowerCase();
}

export function isReservedId(id: string): boolean {
  return RESERVED_IDS.has(idKey(id));
}

/** Letters, marks and digits from any script, lowercased, everything else turned into single dashes. */
function nameToWords(name: string): string {
  return name
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Shortens an ID to at most `max` characters (code points), cutting only
 * between whole graphemes, so a letter is never split from its marks.
 */
function truncateId(id: string, max: number): string {
  let result = "";
  for (const { segment } of graphemeSegmenter.segment(id)) {
    if ([...result].length + [...segment].length > max) break;
    result += segment;
  }
  return result.replace(/-+$/, "");
}

/** The ID a new person with this name gets, before making it unique. May be empty. */
export function makePersonId(name: string): string {
  return truncateId(nameToWords(name), PERSON_ID_MAX_LENGTH);
}

function withSuffix(base: string, n: number): string {
  const suffix = `-${n}`;
  return truncateId(base, PERSON_ID_MAX_LENGTH - suffix.length) + suffix;
}

/** A name as typed, compared exactly: NFC, trimmed, single spaces, ignoring case. */
function exactNameKey(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** A name compared loosely: also ignoring punctuation and dashes, like 0.1.x did. */
function looseNameKey(name: string): string {
  return nameToWords(name);
}

// ---------------------------------------------------------------------------
// Reading people from disk
// ---------------------------------------------------------------------------

function readPersonFolder(parentDir: string, folder: string, archived: boolean, fileLabel: string): { person?: Person; warning?: PersonWarning } {
  const dir = join(parentDir, folder);
  const yamlPath = join(dir, "person.yaml");
  if (!existsSync(yamlPath)) return {};

  let data: unknown;
  try {
    data = readYamlFile(yamlPath);
  } catch (err) {
    return { warning: { personId: folder, file: fileLabel, message: `isn't valid YAML (${firstLineOf(err)}), so this person is left out.` } };
  }
  const d = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
  const missing = ["name", "ladder", "as"].filter((field) => typeof d[field] !== "string" || (d[field] as string).trim() === "");
  if (missing.length > 0) {
    return {
      warning: {
        personId: folder,
        file: fileLabel,
        message: `is missing ${missing.map((m) => `"${m}"`).join(", ")}, so this person is left out.`,
        suggestion: `A person.yaml needs name, ladder and as, for example:\n  name: Sarah Chen\n  ladder: generic-ic-ladder.yaml\n  as: report`,
      },
    };
  }
  return { person: { id: folder, dir, archived, record: { name: d.name as string, ladder: d.ladder as string, as: d.as as Relationship } } };
}

function folderNames(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

const byId = (a: Person, b: Person) => (a.id < b.id ? -1 : a.id > b.id ? 1 : Number(a.archived) - Number(b.archived));

/**
 * Everyone in the workspace, read from the folders and each person.yaml.
 * Active people by default; archived ones too with includeArchived. A broken
 * person.yaml (or, with checkLadders, a missing or broken ladder) becomes a
 * warning for that person only — it never stops anyone else being listed.
 */
export function listPeople(
  workspacePath: string,
  options: { includeArchived?: boolean; checkLadders?: boolean } = {}
): { people: Person[]; warnings: PersonWarning[] } {
  const people: Person[] = [];
  const warnings: PersonWarning[] = [];

  for (const folder of folderNames(workspacePath)) {
    if (LADDERLINE_FOLDERS.includes(idKey(folder))) continue;
    const { person, warning } = readPersonFolder(workspacePath, folder, false, `${folder}/person.yaml`);
    if (person) people.push(person);
    if (warning) warnings.push(warning);
  }

  if (options.includeArchived) {
    const archivedRoot = join(workspacePath, "archived");
    for (const folder of folderNames(archivedRoot)) {
      const { person, warning } = readPersonFolder(archivedRoot, folder, true, `archived/${folder}/person.yaml`);
      if (person) people.push(person);
      if (warning) warnings.push(warning);
    }
  }

  if (options.checkLadders) {
    for (const person of people) {
      try {
        loadLadder(workspacePath, person.record.ladder);
      } catch (err) {
        if (!(err instanceof LadderlineError)) throw err;
        warnings.push({
          personId: person.id,
          file: `${person.archived ? "archived/" : ""}${person.id}/person.yaml`,
          message: `${person.record.name}'s ladder can't be used: ${err.message}`,
          suggestion: err.suggestion,
        });
      }
    }
  }

  return { people: people.sort(byId), warnings };
}

/** Every active person, in ID order. */
export function listTrackedPeople(workspacePath: string): Person[] {
  return listPeople(workspacePath).people;
}

/** How to refer to a person on the command line, so it always picks exactly them. */
export function personRef(person: Person): string {
  return person.archived ? `id:archived/${person.id}` : `id:${person.id}`;
}

/** "Priya", or "Priya (priya-mobile)" when another active person has exactly the same name. */
export function personLabels(people: Person[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const p of people) counts.set(exactNameKey(p.record.name), (counts.get(exactNameKey(p.record.name)) ?? 0) + 1);
  return new Map(people.map((p) => [p.id, (counts.get(exactNameKey(p.record.name)) ?? 0) > 1 ? `${p.record.name} (${p.id})` : p.record.name]));
}

/**
 * Finds exactly one person from what was typed: a name, or id:<id>. Names
 * match loosely (case, spaces, dashes and punctuation are ignored), but an
 * exact name match wins over a loose one. More than one match is an error
 * that lists them all; so is no match. Only active people are searched,
 * unless includeArchived (used by purge alone); archived people are then
 * also reachable as id:archived/<id>.
 */
export function resolvePerson(workspacePath: string, ref: string, options: { includeArchived?: boolean } = {}): Person {
  const { people } = listPeople(workspacePath, { includeArchived: options.includeArchived });

  if (ref.startsWith("id:")) {
    let wanted = ref.slice(3).trim();
    let archived = false;
    if (options.includeArchived && idKey(wanted).startsWith("archived/")) {
      wanted = wanted.slice("archived/".length);
      archived = true;
    }
    const matches = people.filter((p) => p.archived === archived && idKey(p.id) === idKey(wanted));
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) throw new AmbiguousPersonError(ref, matches);
    throw notTracked(workspacePath, ref, people.map((p) => `id:${p.id}`), `id:${wanted}`);
  }

  const exact = people.filter((p) => exactNameKey(p.record.name) === exactNameKey(ref));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) throw new AmbiguousPersonError(ref, exact);

  const loose = looseNameKey(ref) === "" ? [] : people.filter((p) => looseNameKey(p.record.name) === looseNameKey(ref));
  if (loose.length === 1) return loose[0];
  if (loose.length > 1) throw new AmbiguousPersonError(ref, loose);

  throw notTracked(workspacePath, ref, people.map((p) => p.record.name), ref);
}

function notTracked(workspacePath: string, ref: string, candidates: string[], query: string): PersonNotTrackedError {
  const closest = findClosestMatch(query, [...new Set(candidates)]);
  return new PersonNotTrackedError(ref, { closest, hint: legacyLeftoverHint(workspacePath) });
}

/** True if exactly one, or more than one, active person matches. */
export function isTracked(workspacePath: string, name: string): boolean {
  try {
    resolvePerson(workspacePath, name);
    return true;
  } catch (err) {
    if (err instanceof AmbiguousPersonError) return true;
    if (err instanceof PersonNotTrackedError) return false;
    throw err;
  }
}

export function loadPerson(workspacePath: string, name: string): PersonRecord {
  return resolvePerson(workspacePath, name).record;
}

// ---------------------------------------------------------------------------
// Tracking
// ---------------------------------------------------------------------------

/** Every ID in use, active or archived, plus any other folder name already in the workspace. */
function takenIds(workspacePath: string): Map<string, { name: string; archived: boolean } | null> {
  const taken = new Map<string, { name: string; archived: boolean } | null>();
  // Any entry already in the workspace, person or not, is taken (null: not a person).
  for (const entry of existsSync(workspacePath) ? readdirSync(workspacePath) : []) taken.set(idKey(entry), null);
  // Then archived folders and people, then active people, so an active person wins in messages.
  for (const folder of folderNames(join(workspacePath, "archived"))) taken.set(idKey(folder), { name: folder, archived: true });
  const { people } = listPeople(workspacePath, { includeArchived: true });
  for (const p of people.filter((p) => p.archived)) taken.set(idKey(p.id), { name: p.record.name, archived: true });
  for (const p of people.filter((p) => !p.archived)) taken.set(idKey(p.id), { name: p.record.name, archived: false });
  return taken;
}

/**
 * The first free ID from `base`: base, base-2, base-3 … skipping IDs used by
 * active or archived people (archived IDs are never reused) and reserved names.
 */
export function freePersonId(workspacePath: string, base: string): { id: string; notices: string[] } {
  const taken = takenIds(workspacePath);
  const isFree = (id: string) => !taken.has(idKey(id)) && !isReservedId(id);
  let id = base;
  for (let n = 2; !isFree(id); n++) id = withSuffix(base, n);

  const notices: string[] = [];
  const holder = taken.get(idKey(base));
  if (id !== base && holder?.archived) {
    notices.push(`An archived person already has the ID "${base}", so this person gets "${id}".`);
  } else if (id !== base && holder) {
    notices.push(`"${holder.name}" already has the ID "${base}", so this person gets "${id}".`);
  }
  return { id, notices };
}

export function trackPersonDetailed(
  workspacePath: string,
  name: string,
  options: { ladder: string; as: string; id?: string }
): { id: string; notices: string[] } {
  let id: string;
  let notices: string[] = [];

  if (options.id !== undefined) {
    const wanted = options.id;
    if (wanted === "" || makePersonId(wanted) !== wanted) {
      throw new InvalidPersonIdError(wanted, makePersonId(wanted));
    }
    if (isReservedId(wanted)) throw new ReservedPersonIdError(wanted);
    const holder = takenIds(workspacePath).get(idKey(wanted));
    if (holder !== undefined) throw new PersonIdTakenError(wanted, holder ?? { name: wanted, archived: false });
    id = wanted;
  } else {
    const base = makePersonId(name);
    if (base === "" || isReservedId(base)) throw new InvalidPersonNameError(name, base);
    const sameName = listTrackedPeople(workspacePath).find((p) => exactNameKey(p.record.name) === exactNameKey(name));
    if (sameName) {
      throw new PersonAlreadyTrackedError(name, sameName.id, freePersonId(workspacePath, `${base}-2`).id);
    }
    ({ id, notices } = freePersonId(workspacePath, base));
  }

  if (!VALID_RELATIONSHIPS.includes(options.as as Relationship)) {
    throw new InvalidRelationshipError(options.as, [...VALID_RELATIONSHIPS]);
  }
  const registeredLadders = listLadders(workspacePath);
  if (!registeredLadders.includes(options.ladder)) {
    throw new LadderNotFoundError(options.ladder, registeredLadders);
  }

  const personDir = join(workspacePath, id);
  if (!isDirectChildFolder(workspacePath, personDir)) throw new InvalidPersonNameError(name, id);
  mkdirSync(personDir); // not recursive: fails rather than reuse a folder that appeared meanwhile

  const record: PersonRecord = { name, ladder: options.ladder, as: options.as as Relationship };
  writeFileSync(join(personDir, "person.yaml"), dumpYaml(record), { flag: "wx" });
  return { id, notices };
}

/** Starts tracking a person and returns their new ID (their folder name). */
export function trackPerson(workspacePath: string, name: string, options: { ladder: string; as: string; id?: string }): string {
  return trackPersonDetailed(workspacePath, name, options).id;
}

// ---------------------------------------------------------------------------
// Archive and purge
// ---------------------------------------------------------------------------

/**
 * The last check before a rename or a recursive delete: the folder must be a
 * single folder directly inside the workspace (or directly inside archived/),
 * and never one of Ladderline's own folders.
 */
function assertPersonFolder(workspacePath: string, person: Person, action: "archive" | "purge"): void {
  const parent = person.archived ? join(workspacePath, "archived") : workspacePath;
  const ok =
    isDirectChildFolder(parent, person.dir) && !(!person.archived && LADDERLINE_FOLDERS.includes(idKey(person.id)));
  if (!ok) throw new UnsafePersonFolderError(person.record.name, action, person.dir);
}

/**
 * Moves an active person to archived/<id>. If an archived person already has
 * that ID, uses <id>-2, -3 … instead: archiving never fails or overwrites.
 * Returns the archived folder name.
 */
export function archivePerson(workspacePath: string, ref: string): string {
  const person = resolvePerson(workspacePath, ref);
  assertPersonFolder(workspacePath, person, "archive");

  const archivedRoot = join(workspacePath, "archived");
  const taken = new Set(folderNames(archivedRoot).map(idKey));
  let folder = person.id;
  for (let n = 2; taken.has(idKey(folder)); n++) folder = withSuffix(person.id, n);

  const dest = join(archivedRoot, folder);
  if (!isDirectChildFolder(archivedRoot, dest) || existsSync(dest)) {
    throw new UnsafePersonFolderError(person.record.name, "archive", dest);
  }
  mkdirSync(archivedRoot, { recursive: true });
  renameSync(person.dir, dest);
  return folder;
}

export interface PurgePlan {
  person: Person;
  id: string;
  /** The ID as typed to pick this person: priya, or archived/priya. */
  displayId: string;
  name: string;
  noteCount: number;
  archived: boolean;
  /** What the user must type to confirm: the name, or the ID if another person shares the name. */
  confirmText: string;
}

/** What a purge would delete, so the command can show it and ask first. Active and archived people. */
export function planPurge(workspacePath: string, ref: string): PurgePlan {
  const person = resolvePerson(workspacePath, ref, { includeArchived: true });
  assertPersonFolder(workspacePath, person, "purge");
  const noteCount = readdirSync(person.dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".md")).length;
  const everyone = listPeople(workspacePath, { includeArchived: true }).people;
  const isSelf = (p: Person) => p.id === person.id && p.archived === person.archived;
  const sharedName = everyone.some((p) => !isSelf(p) && exactNameKey(p.record.name) === exactNameKey(person.record.name));
  const displayId = person.archived ? `archived/${person.id}` : person.id;
  return {
    person,
    id: person.id,
    displayId,
    name: person.record.name,
    noteCount,
    archived: person.archived,
    confirmText: sharedName ? displayId : person.record.name,
  };
}

/** Permanently deletes one person's folder, active or archived. */
export function purgePerson(workspacePath: string, ref: string): void {
  const person = resolvePerson(workspacePath, ref, { includeArchived: true });
  assertPersonFolder(workspacePath, person, "purge");
  rmSync(person.dir, { recursive: true, force: true });
}
