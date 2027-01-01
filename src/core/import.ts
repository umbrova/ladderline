import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { crc32, inflateRawSync } from "node:zlib";
import AdmZip from "adm-zip";
import { gitRootOf, isInside } from "./safe-path.js";
import { exactNameKey, idKey, readPersonName } from "./people.js";
import { keepSavedEmail } from "./person-file.js";
import { normalizeText } from "./text.js";
import {
  DifferentPeopleError,
  ImportTooLargeError,
  InvalidImportEntryError,
  LinkInTheWayError,
  UnreadableZipError,
  UnsafeImportEntryError,
  type PersonClash,
} from "./errors.js";

export const IMPORT_MAX_FILES = 20_000;
export const IMPORT_MAX_BYTES = 200 * 1024 * 1024;

export interface ImportResult {
  createdFreshWorkspace: boolean;
  imported: string[];
  skippedConflicts: string[];
  /** Git's own files and folders in the zip (.git), which are never written. */
  skippedGit: string[];
}

/** One file from the zip, unpacked in memory. `path` is inside ladderline/, with forward slashes. */
interface IncomingFile {
  path: string;
  data: Buffer;
}

/** These file systems treat Priya/ and priya/ as the same folder. */
const IGNORES_CASE = process.platform === "win32" || process.platform === "darwin";
const pathKey = (path: string) => (IGNORES_CASE ? path.normalize("NFC").toLowerCase() : path);

// ---------------------------------------------------------------------------
// Reading and checking the zip
// ---------------------------------------------------------------------------

function openZip(zipPath: string): AdmZip.IZipEntry[] {
  try {
    return new AdmZip(zipPath).getEntries();
  } catch (err) {
    throw new UnreadableZipError(zipPath, err instanceof Error ? err.message : String(err));
  }
}

/**
 * Unpacks one entry, stopping as soon as it goes over `maxBytes`. The sizes
 * written in the zip are never used: they can say anything.
 */
function unpack(entry: AdmZip.IZipEntry, maxBytes: number): Buffer {
  let data: Buffer;
  try {
    if (entry.header.flags & 1) throw new Error("it is password-protected");
    const packed = entry.getCompressedData();
    if (packed.length === 0) data = Buffer.alloc(0);
    else if (entry.header.method === 0) data = packed;
    else if (entry.header.method === 8) data = inflateRawSync(packed, { maxOutputLength: Math.max(1, maxBytes) });
    else throw new Error("it uses a kind of compression Ladderline can't read");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") throw new ImportTooLargeError(`more than ${IMPORT_MAX_BYTES / 1024 / 1024} MB of files`);
    throw new InvalidImportEntryError(entry.entryName, `is damaged or can't be unpacked (${err instanceof Error ? err.message : String(err)})`);
  }
  if (data.length > maxBytes) throw new ImportTooLargeError(`more than ${IMPORT_MAX_BYTES / 1024 / 1024} MB of files`);
  if (crc32(data) !== entry.header.crc) throw new InvalidImportEntryError(entry.entryName, "is damaged (its checksum doesn't match)");
  return data;
}

/** A name Windows can't use for a file, or would quietly turn into another name. */
function isInvalidOnWindows(path: string): boolean {
  return path.split("/").some((part) => /[<>:"|?*\x00-\x1f]|[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part));
}

/**
 * Where a zip entry lands inside ladderline/, with forward slashes ("" is the
 * folder itself), or undefined if it would land anywhere else. A backslash
 * counts as a folder separator on every OS, before anything is checked.
 */
export function workspacePathOf(entryName: string): string | undefined {
  const path = posix.normalize(entryName.replaceAll("\\", "/")).replace(/\/$/, "");
  if (path === "ladderline") return "";
  return path.startsWith("ladderline/") ? path.slice("ladderline/".length) : undefined;
}

/** Reads the whole zip into memory, refusing it if anything in it is unsafe, damaged or too big. */
function readZip(workspaceDir: string, zipPath: string): { files: IncomingFile[]; skippedGit: string[] } {
  const entries = openZip(zipPath);

  // Entry names come straight from the zip, so "../x", "/x" or a file next to
  // ladderline/ would otherwise be written as-is.
  const fileEntries: Array<{ entry: AdmZip.IZipEntry; path: string }> = [];
  const skippedGit = new Set<string>();
  for (const entry of entries) {
    const path = workspacePathOf(entry.entryName);
    const isWorkspaceFolderItself = path === "" && entry.isDirectory;
    if (path === undefined || (!isWorkspaceFolderItself && !isInside(workspaceDir, resolve(workspaceDir, path)))) {
      throw new UnsafeImportEntryError(entry.entryName);
    }
    // Git runs the programs in .git/hooks, so nothing from a zip may ever land in a .git.
    const git = gitRootOf(path);
    if (git !== undefined) skippedGit.add(`ladderline/${git}`);
    else if (!entry.isDirectory) fileEntries.push({ entry, path });
  }

  if (fileEntries.length > IMPORT_MAX_FILES) throw new ImportTooLargeError(`more than ${IMPORT_MAX_FILES.toLocaleString("en")} files`);

  let room = IMPORT_MAX_BYTES;
  const files = fileEntries.map(({ entry, path }) => {
    if (process.platform === "win32" && isInvalidOnWindows(path)) {
      throw new InvalidImportEntryError(entry.entryName, "has a name Windows can't use");
    }
    const data = unpack(entry, room);
    room -= data.length;
    return { path, data };
  });
  return { files, skippedGit: [...skippedGit] };
}

/**
 * Refuses to write anywhere a link could lead. Looks at the links themselves,
 * so one whose target is gone counts too (existsSync would call it missing).
 * ladderline/ itself may be a link to a workspace kept somewhere else.
 */
function checkLinks(workspaceDir: string, files: IncomingFile[], options: { isWorkspace: boolean; force?: boolean }): void {
  const statsOf = (path: string) => lstatSync(join(workspaceDir, path), { throwIfNoEntry: false });
  if (!options.isWorkspace && statsOf("")?.isSymbolicLink()) throw new LinkInTheWayError("ladderline");

  const realFolders = new Set<string>();
  for (const { path, data } of [{ path: "ladders", data: undefined }, ...files]) {
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const part = parts.slice(0, i).join("/");
      if (realFolders.has(part)) continue;
      const stats = statsOf(part);
      if (stats?.isSymbolicLink()) throw new LinkInTheWayError(`ladderline/${part}`);
      if (stats?.isDirectory()) {
        realFolders.add(part);
        continue;
      }
      // A hard link shares its content with a file that can be anywhere, so overwriting it changes both.
      if (options.force && part === path && data && stats?.isFile() && stats.nlink > 1 && !readFileSync(join(workspaceDir, path)).equals(data)) {
        throw new LinkInTheWayError(`ladderline/${path}`);
      }
      break; // nothing here yet, or a file: there's nothing further down
    }
  }
}

/** Refuses two entries for one file, and a name used as both a file and a folder, in the zip or on disk. */
function checkPaths(workspaceDir: string, files: IncomingFile[]): void {
  const seen = new Set<string>();
  for (const { path } of files) {
    if (seen.has(pathKey(path))) throw new InvalidImportEntryError(path, "is in the zip more than once");
    seen.add(pathKey(path));
  }
  const checkedFolders = new Set<string>();
  for (const { path } of files) {
    const dest = join(workspaceDir, path);
    if (existsSync(dest) && !statSync(dest).isFile()) throw new InvalidImportEntryError(path, "is a file in the zip but a folder here");
    for (let folder = dirname(path); folder !== "." && !checkedFolders.has(folder); folder = dirname(folder)) {
      checkedFolders.add(folder);
      const onDisk = join(workspaceDir, folder);
      if (seen.has(pathKey(folder)) || (existsSync(onDisk) && !statSync(onDisk).isDirectory())) {
        throw new InvalidImportEntryError(folder, "is used as both a file and a folder");
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Keeping people apart
// ---------------------------------------------------------------------------

/** A place that holds one person's files: priya, archived/priya, or where 0.1.x left files without a folder. */
interface PersonPlace {
  /** The folder as written: "priya", "archived/priya", or "" for the workspace root. */
  folder: string;
  id: string;
  hasPersonFile: boolean;
  hasNotes: boolean;
  personYaml?: Buffer;
  name?: string;
}

/** 0.1.x could leave a person.yaml straight in these (see repair.ts). They aren't anyone's folder. */
const SHARED_PLACES = ["", "ladders", "archived"];

function placeOf(path: string): string | undefined {
  const parts = path.split("/");
  const folder = parts.slice(0, -1).join("/");
  if (SHARED_PLACES.includes(idKey(folder))) return folder;
  if (idKey(parts[0]) === "ladders") return undefined;
  return idKey(parts[0]) === "archived" ? parts.slice(0, 2).join("/") : parts[0];
}

/** Groups files by the person they belong to, keyed by the folder's ID (ignoring case, in NFC). */
function findPlaces(files: Array<{ path: string; read: () => Buffer }>): Map<string, PersonPlace> {
  const places = new Map<string, PersonPlace>();
  for (const { path, read } of files) {
    const folder = placeOf(path);
    if (folder === undefined) continue;
    const key = idKey(folder);
    const place = places.get(key) ?? { folder, id: idKey(folder.split("/").at(-1)!), hasPersonFile: false, hasNotes: false };
    places.set(key, place);
    const rest = folder === "" ? path : path.slice(folder.length + 1);
    if (rest === "person.yaml") {
      place.hasPersonFile = true;
      place.personYaml = read();
      place.name = readPersonName(normalizeText(place.personYaml.toString("utf-8")));
    } else if (!rest.includes("/") && rest.endsWith(".md")) {
      place.hasNotes = true;
    }
  }
  return places;
}

/** The person.yaml and top-level note files already here, in every place a person can be. */
function localPlaces(workspaceDir: string): Map<string, PersonPlace> {
  const files: Array<{ path: string; read: () => Buffer }> = [];
  const entriesOf = (folder: string) => (existsSync(join(workspaceDir, folder)) ? readdirSync(join(workspaceDir, folder), { withFileTypes: true }) : []);
  const addFiles = (folder: string) => {
    for (const e of entriesOf(folder)) {
      if (!e.isFile()) continue;
      const path = folder === "" ? e.name : `${folder}/${e.name}`;
      files.push({ path, read: () => readFileSync(join(workspaceDir, path)) });
    }
  };
  addFiles("");
  for (const e of entriesOf("")) if (e.isDirectory()) addFiles(e.name);
  for (const e of entriesOf("archived")) if (e.isDirectory()) addFiles(`archived/${e.name}`);
  return findPlaces(files);
}

/**
 * Finds every ID that would end up holding two people. The same folder on
 * both sides is compared first; an ID that is active on one side and archived
 * on the other is compared too, because IDs are never reused. If a name can't
 * be read, there is no way to tell who it is, so that counts as different.
 */
function findPersonClashes(local: Map<string, PersonPlace>, incoming: Map<string, PersonPlace>): PersonClash[] {
  const clashes: PersonClash[] = [];
  for (const [key, theirs] of incoming) {
    const isShared = SHARED_PLACES.includes(key);
    const same = local.get(key);
    const others = isShared || same ? [] : [...local].filter(([k, p]) => !SHARED_PLACES.includes(k) && p.id === theirs.id).map(([, p]) => p);
    for (const ours of same ? [same] : others) {
      // Notes with no person.yaml on either side aren't tied to anyone here. The shared places
      // can hold several people's notes already, so only two different person.yaml files count.
      if (!ours.hasPersonFile && !theirs.hasPersonFile) continue;
      if (isShared && !(ours.hasPersonFile && theirs.hasPersonFile)) continue;
      if (!ours.hasPersonFile && !ours.hasNotes) continue;
      if (!theirs.hasPersonFile && !theirs.hasNotes) continue;
      if (ours.personYaml && theirs.personYaml?.equals(ours.personYaml)) continue;
      if (ours.name !== undefined && theirs.name !== undefined && exactNameKey(ours.name) === exactNameKey(theirs.name)) continue;
      clashes.push({ id: key === "" ? "the workspace root" : isShared ? `${key}/` : ours.id, here: ours.name, inZip: theirs.name });
    }
  }
  return clashes;
}

/** A person.yaml from the zip, with the email saved here if the zip's has none (see keepSavedEmail). */
function withSavedEmail(workspaceDir: string, file: IncomingFile): IncomingFile {
  const folder = placeOf(file.path);
  if (folder === undefined || pathKey(file.path) !== pathKey(posix.join(folder, "person.yaml"))) return file;
  const dest = join(workspaceDir, file.path);
  if (!statSync(dest, { throwIfNoEntry: false })?.isFile()) return file;

  const saved = readFileSync(dest);
  const incoming = file.data.toString("utf-8");
  let text: string;
  try {
    text = keepSavedEmail(saved.toString("utf-8"), incoming);
  } catch {
    throw new InvalidImportEntryError(`ladderline/${file.path}`, "can't be read, so the email you saved for this person can't be kept in it");
  }
  if (text === incoming) return file;
  return { ...file, data: text === saved.toString("utf-8") ? saved : Buffer.from(text, "utf-8") };
}

// ---------------------------------------------------------------------------
// Importing
// ---------------------------------------------------------------------------

/**
 * Restores a zip into targetDir/ladderline, or merges it into the workspace
 * there. The whole zip is read and checked first, so if anything is wrong,
 * nothing is written. A file that already exists with different content is
 * kept, unless `force`. Even then, two different people are never merged, and
 * a person.yaml with no email never removes the one saved here.
 */
export function importZip(targetDir: string, zipPath: string, options: { force?: boolean }): ImportResult {
  const workspaceDir = resolve(targetDir, "ladderline");
  const createdFreshWorkspace = !existsSync(join(workspaceDir, "config.yaml"));

  const { files: zipFiles, skippedGit } = readZip(workspaceDir, zipPath);
  let files = zipFiles;
  if (createdFreshWorkspace && !files.some((f) => f.path === "config.yaml")) {
    throw new UnreadableZipError(zipPath, `it has no ladderline/config.yaml, so it isn't a Ladderline export`);
  }

  const local = localPlaces(workspaceDir);
  const incoming = findPlaces(files.map((f) => ({ path: f.path, read: () => f.data })));
  const clashes = findPersonClashes(local, incoming);
  if (clashes.length > 0) throw new DifferentPeopleError(clashes);

  // Same person, folder spelled differently (Priya/ and priya/): use the folder that's already here.
  files = files.map((f) => {
    const folder = placeOf(f.path);
    const here = folder ? local.get(idKey(folder)) : undefined;
    return here && here.folder !== folder ? { ...f, path: here.folder + f.path.slice(folder!.length) } : f;
  });
  files = files.map((f) => withSavedEmail(workspaceDir, f));
  checkLinks(workspaceDir, files, { isWorkspace: !createdFreshWorkspace, force: options.force });
  checkPaths(workspaceDir, files);

  const imported: string[] = [];
  const skippedConflicts: string[] = [];
  mkdirSync(join(workspaceDir, "ladders"), { recursive: true });
  for (const { path, data } of files) {
    const dest = join(workspaceDir, path);
    const label = `ladderline/${path}`;
    if (existsSync(dest)) {
      if (readFileSync(dest).equals(data)) continue;
      if (!options.force) {
        skippedConflicts.push(label);
        continue;
      }
    } else {
      mkdirSync(dirname(dest), { recursive: true });
    }
    writeFileSync(dest, data);
    imported.push(label);
  }
  return { createdFreshWorkspace, imported, skippedConflicts, skippedGit };
}
