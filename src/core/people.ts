import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { load as parseYaml, dump as dumpYaml } from "js-yaml";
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
  BrokenPersonFileError,
  IdPrefixNameError,
  EmailTakenError,
  ABOUT_EXAMPLE,
  type ListedPerson,
  findClosestMatch,
} from "./errors.js";
import { ladderHint, listLadders, loadLadder, type LadderHint } from "./ladder.js";
import { isDirectChildFolder } from "./safe-path.js";
import { readTextFile, firstLineOf } from "./text.js";
import { emailKey, isEmail, parseAbout, parseEmail, readTextField, setPersonFields, type PersonChanges } from "./person-file.js";
import { legacyLeftoverHint } from "./repair.js";

export const VALID_RELATIONSHIPS = ["report", "self", "mentee", "cross-team", "peer"] as const;
export type Relationship = (typeof VALID_RELATIONSHIPS)[number];

export function assertValidRelationship(value: string): asserts value is Relationship {
  if (!VALID_RELATIONSHIPS.includes(value as Relationship)) throw new InvalidRelationshipError(value, [...VALID_RELATIONSHIPS]);
}

export interface PersonRecord {
  name: string;
  ladder: string;
  as: Relationship;
  /** Optional. Never put in a case, a prompt file or a filtered export. */
  email?: string;
  /** Optional: one short line, like "Designer, Pune". */
  about?: string;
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
  /** The same in the dashboard's words, where they differ. */
  onDashboard?: { message: string; suggestion?: string };
}

/** Someone whose folder has a person.yaml that can't be used. */
export interface BrokenPerson {
  id: string;
  archived: boolean;
  /** Their name, if it can still be made out in the file. */
  name?: string;
  file: string;
  /** What's wrong, to follow the file name: "isn't valid YAML (…)". */
  problem: string;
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
export function exactNameKey(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** A name compared loosely: also ignoring punctuation and dashes, like 0.1.x did. */
function looseNameKey(name: string): string {
  return nameToWords(name);
}

export function isSameName(a: string, b: string): boolean {
  return exactNameKey(a) === exactNameKey(b);
}

/** True if two names have a whole word in common: "Demo Person" and "demo Rao", but not "Demography". */
export function sharesWord(a: string, b: string): boolean {
  const words = new Set(nameToWords(a).split("-").filter(Boolean));
  return nameToWords(b).split("-").some((word) => words.has(word));
}

// ---------------------------------------------------------------------------
// Reading people from disk
// ---------------------------------------------------------------------------

/** The name in a person.yaml that isn't valid YAML, read from its name: line alone. */
function nameFromBrokenYaml(text: string): string | undefined {
  const line = /^name[ \t]*:[ \t]*(\S.*)$/m.exec(text)?.[1].trim();
  if (!line) return undefined;
  try {
    const value = parseYaml(line);
    if (typeof value === "string" && value.trim() !== "") return value;
  } catch {
    // The name itself is what's broken, for example an unclosed quote.
  }
  return line.replace(/^["']|["']$/g, "").trim() || undefined;
}

/** The name in a person.yaml's text (see normalizeText), if it can be made out at all. */
export function readPersonName(text: string): string | undefined {
  try {
    const name = (parseYaml(text) as { name?: unknown } | null | undefined)?.name;
    return typeof name === "string" && name.trim() !== "" ? name : undefined;
  } catch {
    return nameFromBrokenYaml(text);
  }
}

function readPersonFolder(parentDir: string, folder: string, archived: boolean, fileLabel: string, exampleLadder: () => LadderHint): { person?: Person; broken?: BrokenPerson } {
  const dir = join(parentDir, folder);
  const yamlPath = join(dir, "person.yaml");
  if (!existsSync(yamlPath)) return {};

  let text = "";
  let data: unknown;
  try {
    text = readTextFile(yamlPath);
    data = parseYaml(text);
  } catch (err) {
    return {
      broken: { id: folder, archived, name: nameFromBrokenYaml(text), file: fileLabel, problem: `isn't valid YAML (${firstLineOf(err)})` },
    };
  }
  const d = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
  const missing = ["name", "ladder", "as"].filter((field) => typeof d[field] !== "string" || (d[field] as string).trim() === "");
  if (missing.length > 0) {
    const { file, tip } = exampleLadder();
    return {
      broken: {
        id: folder,
        archived,
        name: missing.includes("name") ? undefined : (d.name as string),
        file: fileLabel,
        problem: `is missing ${missing.map((m) => `"${m}"`).join(", ")}`,
        suggestion: `A person.yaml needs name, ladder and as, for example:\n  name: Sarah Chen\n  ladder: ${file}\n  as: report${tip ? `\n${tip}` : ""}`,
      },
    };
  }
  const email = readTextField(d.email);
  const about = readTextField(d.about);
  const record: PersonRecord = {
    name: d.name as string,
    ladder: d.ladder as string,
    as: d.as as Relationship,
    ...(email ? { email } : {}),
    ...(about ? { about } : {}),
  };
  return { person: { id: folder, dir, archived, record } };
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
): { people: Person[]; warnings: PersonWarning[]; broken: BrokenPerson[] } {
  const people: Person[] = [];
  const broken: BrokenPerson[] = [];
  const exampleLadder = () => ladderHint(workspacePath);

  for (const folder of folderNames(workspacePath)) {
    if (LADDERLINE_FOLDERS.includes(idKey(folder))) continue;
    const result = readPersonFolder(workspacePath, folder, false, `${folder}/person.yaml`, exampleLadder);
    if (result.person) people.push(result.person);
    if (result.broken) broken.push(result.broken);
  }

  if (options.includeArchived) {
    const archivedRoot = join(workspacePath, "archived");
    for (const folder of folderNames(archivedRoot)) {
      const result = readPersonFolder(archivedRoot, folder, true, `archived/${folder}/person.yaml`, exampleLadder);
      if (result.person) people.push(result.person);
      if (result.broken) broken.push(result.broken);
    }
  }

  const warnings: PersonWarning[] = broken.map((b) => ({
    personId: b.id,
    file: b.file,
    message: `${b.problem}, so this person is left out.`,
    suggestion: b.suggestion,
  }));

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

  return { people: people.sort(byId), warnings, broken };
}

/** Every active person, in ID order. */
export function listTrackedPeople(workspacePath: string): Person[] {
  return listPeople(workspacePath).people;
}

/** How to refer to a person on the command line, so it always picks exactly them. */
export function personRef(person: Person): string {
  return person.archived ? `id:archived/${person.id}` : `id:${person.id}`;
}

const sameName = (a: Person, b: Person) => exactNameKey(a.record.name) === exactNameKey(b.record.name);
const isSamePerson = (a: Person, b: Person) => a.id === b.id && a.archived === b.archived;

/**
 * What tells a person apart from others with the same name: their About line,
 * or else their email. Undefined if they have neither (or only an About line
 * that a namesake has too), so only their ID does.
 */
export function personDetail(person: Person, among: Person[]): string | undefined {
  const { about, email } = person.record;
  const shared = about !== undefined && among.some((p) => !isSamePerson(p, person) && sameName(p, person) && exactNameKey(p.record.about ?? "") === exactNameKey(about));
  return shared ? email : (about ?? email);
}

/** What to show with a name, for people who share theirs with another active person: see personDetail, or else the ID. */
export function namesakeDetails(people: Person[]): Map<string, string> {
  const shared = people.filter((p) => people.some((other) => !isSamePerson(p, other) && sameName(p, other)));
  return new Map(shared.map((p) => [p.id, personDetail(p, people) ?? p.id]));
}

/** "Priya", or "Priya (Designer, Pune)" when another active person has exactly the same name. */
export function personLabels(people: Person[]): Map<string, string> {
  const details = namesakeDetails(people);
  return new Map(people.map((p) => [p.id, details.has(p.id) ? `${p.record.name} (${details.get(p.id)})` : p.record.name]));
}

/** A person as shown in a list of several. */
export function listedPerson(person: Person, among: Person[]): ListedPerson {
  return { id: person.id, archived: person.archived, record: person.record, detail: personDetail(person, among) };
}

/** How what was typed led to a person: id:<id>, their whole name, their email, or the first words of their name. */
export type MatchedBy = "id" | "name" | "email" | "partial";

/**
 * Finds exactly one person from what was typed: id:<id>, a name, an email, or
 * the first words of a name ("Meera" for Meera Joshi). Names match loosely
 * (case, spaces, dashes and punctuation are ignored), but an exact match wins
 * over a loose one, and both win over the first words. More than one match is
 * an error that lists them all; so is no match. Only active people are
 * searched, unless includeArchived. That is for purge alone, which finds
 * archived people too (also as id:archived/<id>) but never by part of a name.
 * People whose person.yaml is broken are matched too, so the error says that
 * instead of "isn't tracked", and a name they share with someone else is never
 * quietly taken to mean the other person.
 */
export function matchPerson(
  workspacePath: string,
  ref: string,
  options: { includeArchived?: boolean; /** false inside repair itself */ repairHint?: boolean } = {}
): { person: Person; by: MatchedBy } {
  const { people, broken } = listPeople(workspacePath, { includeArchived: options.includeArchived });
  const candidates: Candidate[] = [
    ...people.map((person) => ({ id: person.id, archived: person.archived, name: person.record.name, detail: personDetail(person, people), person })),
    ...broken.map((b) => ({ id: b.id, archived: b.archived, name: b.name, broken: b })),
  ];
  const named = candidates.filter((c): c is Candidate & { name: string } => c.name !== undefined);
  const notTracked = (known: string[], query: string, fullNames?: string[]) =>
    new PersonNotTrackedError(ref, {
      ladder: ladderHint(workspacePath),
      closest: findClosestMatch(query, [...new Set(known)]),
      fullNames,
      hint: options.repairHint === false ? undefined : legacyLeftoverHint(workspacePath),
    });

  if (ref.startsWith("id:")) {
    let wanted = ref.slice(3).trim();
    let archived = false;
    if (options.includeArchived && idKey(wanted).startsWith("archived/")) {
      wanted = wanted.slice("archived/".length);
      archived = true;
    }
    const matches = candidates.filter((c) => c.archived === archived && idKey(c.id) === idKey(wanted));
    if (matches.length > 0) return { person: onlyMatch(ref, matches), by: "id" };
    throw notTracked(candidates.map((c) => `id:${c.id}`), `id:${wanted}`);
  }

  const exact = named.filter((c) => exactNameKey(c.name) === exactNameKey(ref));
  if (exact.length > 0) return { person: onlyMatch(ref, exact), by: "name" };

  const byEmail = isEmail(ref) ? candidates.filter((c) => c.person?.record.email !== undefined && emailKey(c.person.record.email) === emailKey(ref)) : [];
  if (byEmail.length > 0) return { person: onlyMatch(ref, byEmail), by: "email" };

  const loose = looseNameKey(ref) === "" ? [] : named.filter((c) => looseNameKey(c.name) === looseNameKey(ref));
  if (loose.length > 0) return { person: onlyMatch(ref, loose), by: "name" };

  // A broken file may not show its name at all, so also try the folder this name would have.
  const byFolder = candidates.filter((c) => c.broken && [makePersonId(ref), slugify(ref)].includes(idKey(c.id)));
  if (byFolder.length > 0) return { person: onlyMatch(ref, byFolder), by: "name" };

  const partial = named.filter((c) => startsWithWords(c.name, ref));
  if (partial.length > 0 && !options.includeArchived) return { person: onlyMatch(ref, partial), by: "partial" };

  throw notTracked(named.map((c) => c.name), ref, partial.map((c) => c.name));
}

/** matchPerson, for when it doesn't matter how the person was found. */
export function resolvePerson(workspacePath: string, ref: string, options: Parameters<typeof matchPerson>[2] = {}): Person {
  return matchPerson(workspacePath, ref, options).person;
}

/** True if `typed` is the first word or words of a name, compared loosely: "meera" for "Meera Joshi", never "Mee". */
function startsWithWords(name: string, typed: string): boolean {
  const wanted = looseNameKey(typed);
  if (wanted === "") return false;
  const words = name.trim().split(/\s+/);
  return words.some((_, i) => i < words.length - 1 && looseNameKey(words.slice(0, i + 1).join(" ")) === wanted);
}

interface Candidate {
  id: string;
  archived: boolean;
  name?: string;
  detail?: string;
  /** Exactly one of these two is set. */
  person?: Person;
  broken?: BrokenPerson;
}

/** The one person that matched. More than one is ambiguous, and a broken person.yaml is an error. */
function onlyMatch(ref: string, matches: Candidate[]): Person {
  if (matches.length > 1) {
    throw new AmbiguousPersonError(
      ref,
      matches.map((c) => ({
        id: c.id,
        archived: c.archived,
        record: { name: c.name ?? c.id, ladder: c.person?.record.ladder ?? "" },
        detail: c.detail,
        broken: c.broken !== undefined,
      }))
    );
  }
  const [match] = matches;
  if (match.person) return match.person;
  throw new BrokenPersonFileError(ref, match.broken!);
}

/** True if any active person matches: one, several, or one whose person.yaml is broken. */
export function isTracked(workspacePath: string, name: string): boolean {
  try {
    resolvePerson(workspacePath, name);
    return true;
  } catch (err) {
    if (err instanceof AmbiguousPersonError || err instanceof BrokenPersonFileError) return true;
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

export interface TrackOptions {
  ladder: string;
  as: string;
  id?: string;
  email?: string;
  about?: string;
}

/** Throws if the ladder isn't registered here or --as isn't a relationship. */
export function assertTrackOptions(workspacePath: string, options: { ladder: string; as: string }): asserts options is { ladder: string; as: Relationship } {
  assertValidRelationship(options.as);
  const registeredLadders = listLadders(workspacePath);
  if (!registeredLadders.includes(options.ladder)) throw new LadderNotFoundError(options.ladder, registeredLadders);
}

/** Two active people can't have the same email. Archived people's emails are free again. */
function assertFreeEmail(people: Person[], email: string | undefined, except?: Person): void {
  if (email === undefined) return;
  const holder = people.find((p) => p.record.email !== undefined && emailKey(p.record.email) === emailKey(email) && !(except && isSamePerson(p, except)));
  if (holder) throw new EmailTakenError(email, { name: holder.record.name, id: holder.id });
}

/** True if an email, or an About line that no namesake has, tells someone apart from these people with the same name. */
function tellsApart(details: { email?: string; about?: string }, namesakes: Person[]): boolean {
  const { email, about } = details;
  if (email !== undefined) return true;
  return about !== undefined && !namesakes.some((p) => exactNameKey(p.record.about ?? "") === exactNameKey(about));
}

/** For a message about a taken name: what is known about whoever has it. */
function describeNamesakes(namesakes: Person[], people: Person[]): string {
  return namesakes.map((p) => personDetail(p, people) ?? `ID: ${p.id}`).join("; ");
}

export function trackPersonDetailed(workspacePath: string, name: string, options: TrackOptions): { id: string; notices: string[] } {
  if (/^\s*id:/i.test(name)) throw new IdPrefixNameError(name);
  const email = parseEmail(options.email ?? "");
  const about = parseAbout(options.about ?? "");

  let id: string;
  let notices: string[] = [];
  const { broken } = listPeople(workspacePath, { includeArchived: true });
  const active = listTrackedPeople(workspacePath);

  if (options.id !== undefined) {
    const wanted = options.id;
    if (wanted === "" || makePersonId(wanted) !== wanted) {
      throw new InvalidPersonIdError(wanted, makePersonId(wanted));
    }
    if (isReservedId(wanted)) throw new ReservedPersonIdError(wanted);
    const brokenHolder = broken.find((b) => idKey(b.id) === idKey(wanted));
    if (brokenHolder) throw new BrokenPersonFileError(`id:${wanted}`, brokenHolder, `Or choose another --id.`);
    const holder = takenIds(workspacePath).get(idKey(wanted));
    if (holder !== undefined) throw new PersonIdTakenError(wanted, holder ?? { name: wanted, archived: false });
    id = wanted;
  } else {
    const base = makePersonId(name);
    if (base === "" || isReservedId(base)) throw new InvalidPersonNameError(name, base);
    const namesakes = active.filter((p) => exactNameKey(p.record.name) === exactNameKey(name));
    if (namesakes.length > 0 && !tellsApart({ email, about }, namesakes)) {
      const { arg, tip } = ladderHint(workspacePath);
      const example = `ladderline track "${name}" --about "${ABOUT_EXAMPLE}" --ladder ${arg} --as <relationship>`;
      throw new PersonAlreadyTrackedError(name, describeNamesakes(namesakes, active), example, tip);
    }
    // Don't start a second Sarah Chen because the first one's person.yaml can't be read.
    const sameBroken = broken.find(
      (b) => !b.archived && (b.name === undefined ? idKey(b.id) === idKey(base) : exactNameKey(b.name) === exactNameKey(name))
    );
    if (sameBroken) {
      throw new BrokenPersonFileError(name, sameBroken, `If this is a different person, choose an ID for them with --id.`);
    }
    ({ id, notices } = freePersonId(workspacePath, base));
    // The notices explain an unexpected number in the ID. With a namesake it's expected.
    if (namesakes.length > 0) notices = [];
  }

  assertTrackOptions(workspacePath, options);
  assertFreeEmail(active, email);

  const personDir = join(workspacePath, id);
  if (!isDirectChildFolder(workspacePath, personDir)) throw new InvalidPersonNameError(name, id);
  mkdirSync(personDir); // not recursive: fails rather than reuse a folder that appeared meanwhile

  const record = { name, ...(email ? { email } : {}), ...(about ? { about } : {}), ladder: options.ladder, as: options.as };
  writeFileSync(join(personDir, "person.yaml"), dumpYaml(record, { lineWidth: -1 }), { flag: "wx" });
  return { id, notices };
}

/** Starts tracking a person and returns their new ID (their folder name). */
export function trackPerson(workspacePath: string, name: string, options: TrackOptions): string {
  return trackPersonDetailed(workspacePath, name, options).id;
}

/**
 * Changes an active person's name, email or About line. An empty email or about
 * clears it. The folder and ID never change, and neither does anything else in
 * the file. Returns the fields that really changed.
 */
export function editPerson(
  workspacePath: string,
  ref: string,
  options: { name?: string; email?: string; about?: string }
): { person: Person; changed: Array<keyof PersonChanges> } {
  const person = resolvePerson(workspacePath, ref);
  const { record } = person;
  const wanted: PersonChanges = {};
  if (options.name !== undefined) wanted.name = parseNewName(options.name);
  if (options.email !== undefined) wanted.email = parseEmail(options.email);
  if (options.about !== undefined) wanted.about = parseAbout(options.about);

  const changed = (Object.keys(wanted) as Array<keyof PersonChanges>).filter((key) => wanted[key] !== record[key]);
  if (changed.length === 0) return { person, changed };
  const changes: PersonChanges = Object.fromEntries(changed.map((key) => [key, wanted[key]]));
  const after = { ...record, ...changes };

  const active = listTrackedPeople(workspacePath);
  assertFreeEmail(active, changes.email, person);
  // Clearing a field is always allowed: their ID still tells namesakes apart.
  if (changes.name !== undefined || changes.about !== undefined) {
    const namesakes = active.filter((p) => !isSamePerson(p, person) && exactNameKey(p.record.name) === exactNameKey(after.name));
    if (namesakes.length > 0 && !tellsApart(after, namesakes)) {
      const nameOption = changes.name === undefined ? "" : ` --name "${after.name}"`;
      throw new PersonAlreadyTrackedError(after.name, describeNamesakes(namesakes, active), `ladderline edit "${personRef(person)}"${nameOption} --about "${ABOUT_EXAMPLE}"`);
    }
  }

  const path = join(person.dir, "person.yaml");
  const bytes = readFileSync(path);
  const raw = bytes.toString("utf-8");
  if (!Buffer.from(raw, "utf-8").equals(bytes)) {
    throw new LadderlineError(`${person.id}/person.yaml isn't saved as UTF-8 text, so Ladderline can't change it safely.`, `Nothing was changed. Save it as UTF-8, then try again.`);
  }
  writeFileSync(path, setPersonFields(raw, changes));
  return { person: resolvePerson(workspacePath, personRef(person)), changed };
}

/** A new name for someone who already has an ID, so it only has to be one that commands can find. */
function parseNewName(value: string): string {
  const name = value.trim();
  if (/^id:/i.test(name)) throw new IdPrefixNameError(name);
  const problem = looseNameKey(name) === "" ? "it needs at least one letter or digit" : /[\p{Cc}\u2028\u2029]/u.test(name) ? "it must be one line of text" : undefined;
  if (problem) throw new LadderlineError(`"${name}" can't be used as a name: ${problem}.`, `Nothing was changed.`);
  return name;
}

/** Active people whose files, edited by hand or imported, share an email. */
export function sharedEmailWarnings(workspacePath: string): PersonWarning[] {
  const holders = new Map<string, Person>();
  const warnings: PersonWarning[] = [];
  for (const person of listTrackedPeople(workspacePath)) {
    const { email } = person.record;
    if (email === undefined) continue;
    const first = holders.get(emailKey(email));
    if (!first) {
      holders.set(emailKey(email), person);
      continue;
    }
    warnings.push({
      personId: person.id,
      file: `${person.id}/person.yaml`,
      message: `has the same email as "${first.record.name}" (${first.id}/person.yaml).`,
      suggestion: `Two people can't have the same email. Correct one of them: ladderline edit "${personRef(person)}" --email <email>`,
    });
  }
  return warnings;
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
  const sharedName = everyone.some((p) => !isSamePerson(p, person) && sameName(p, person));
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
