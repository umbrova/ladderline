import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { load as parseYaml, dump as dumpYaml } from "js-yaml";
import {
  PersonAlreadyTrackedError,
  PersonNotTrackedError,
  InvalidRelationshipError,
  LadderNotFoundError,
  InvalidPersonNameError,
  UnsafePersonFolderError,
} from "./errors.js";
import { listLadders } from "./ladder.js";
import { isDirectChildFolder } from "./safe-path.js";

export const VALID_RELATIONSHIPS = ["report", "self", "mentee", "cross-team", "peer"] as const;
export type Relationship = (typeof VALID_RELATIONSHIPS)[number];

export interface PersonRecord {
  name: string;
  ladder: string;
  as: Relationship;
}

export function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Folder names inside the workspace that belong to Ladderline itself, never to a person. */
const RESERVED_FOLDERS = ["ladders", "archived"];

export function isTracked(workspacePath: string, name: string): boolean {
  return existsSync(join(workspacePath, slugify(name), "person.yaml"));
}

export function trackPerson(
  workspacePath: string,
  name: string,
  options: { ladder: string; as: string }
): string {
  const id = slugify(name);
  if (id === "" || RESERVED_FOLDERS.includes(id)) {
    throw new InvalidPersonNameError(name, id);
  }

  if (isTracked(workspacePath, name)) {
    throw new PersonAlreadyTrackedError(name);
  }

  if (!VALID_RELATIONSHIPS.includes(options.as as Relationship)) {
    throw new InvalidRelationshipError(options.as, [...VALID_RELATIONSHIPS]);
  }

  const registeredLadders = listLadders(workspacePath);
  if (!registeredLadders.includes(options.ladder)) {
    throw new LadderNotFoundError(options.ladder, registeredLadders);
  }

  const slug = slugify(name);
  const personDir = join(workspacePath, slug);
  mkdirSync(personDir, { recursive: true });

  const record: PersonRecord = { name, ladder: options.ladder, as: options.as as Relationship };
  writeFileSync(join(personDir, "person.yaml"), dumpYaml(record));

  return slug;
}

export function loadPerson(workspacePath: string, name: string): PersonRecord {
  return loadPersonBySlug(workspacePath, slugify(name));
}

export function loadPersonBySlug(workspacePath: string, slug: string): PersonRecord {
  const path = join(workspacePath, slug, "person.yaml");
  const raw = readFileSync(path, "utf-8");
  return parseYaml(raw) as PersonRecord;
}

/** Every currently tracked person in this workspace — used by bulk case generation. */
export function listTrackedPeople(
  workspacePath: string
): Array<{ slug: string; record: PersonRecord }> {
  return readdirSync(workspacePath, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "ladders" && entry.name !== "archived")
    .filter((entry) => existsSync(join(workspacePath, entry.name, "person.yaml")))
    .map((entry) => ({ slug: entry.name, record: loadPersonBySlug(workspacePath, entry.name) }));
}

/**
 * The person's active and archived folder paths, refusing anything that isn't
 * a single folder directly inside the workspace (or directly inside archived/),
 * or that is one of Ladderline's own folders. This is the last check before a
 * rename or a recursive delete, so it doesn't rely on slugify() alone.
 */
function personFolders(workspacePath: string, name: string, action: "archive" | "purge") {
  const slug = slugify(name);
  const archivedRoot = join(workspacePath, "archived");
  const activePath = join(workspacePath, slug);
  const archivedPath = join(archivedRoot, slug);

  if (!isDirectChildFolder(workspacePath, activePath) || RESERVED_FOLDERS.includes(slug)) {
    throw new UnsafePersonFolderError(name, action, activePath);
  }
  if (!isDirectChildFolder(archivedRoot, archivedPath)) {
    throw new UnsafePersonFolderError(name, action, archivedPath);
  }
  return { activePath, archivedRoot, archivedPath };
}

export function archivePerson(workspacePath: string, name: string): void {
  const { activePath, archivedRoot, archivedPath } = personFolders(workspacePath, name, "archive");
  if (!isTracked(workspacePath, name)) {
    throw new PersonNotTrackedError(name);
  }
  mkdirSync(archivedRoot, { recursive: true });
  renameSync(activePath, archivedPath);
}

export function purgePerson(workspacePath: string, name: string): void {
  const { activePath, archivedPath } = personFolders(workspacePath, name, "purge");

  if (existsSync(join(activePath, "person.yaml"))) {
    rmSync(activePath, { recursive: true, force: true });
  } else if (existsSync(join(archivedPath, "person.yaml"))) {
    rmSync(archivedPath, { recursive: true, force: true });
  } else {
    throw new PersonNotTrackedError(name);
  }
}