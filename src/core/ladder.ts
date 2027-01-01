import { existsSync, readdirSync, copyFileSync, statSync, unlinkSync } from "node:fs";
import { join, basename, resolve } from "node:path";
import { load as parseYaml } from "js-yaml";
import {
  InvalidLadderFileError,
  LadderAlreadyExistsError,
  LadderFileMissingError,
  LadderNotFoundError,
  LadderInUseError,
  LadderLocationError,
} from "./errors.js";
import { listTrackedPeople } from "./people.js";
import { firstLineOf, readTextFile } from "./text.js";
import { isDirectChildFolder } from "./safe-path.js";

export interface Competency {
  id: string;
  name: string;
  current_level: string;
  next_level: string;
}

export interface Ladder {
  ladder: string;
  competencies: Competency[];
}

/** The ladder files in ladders/, broken ones included. */
export function listLadders(workspacePath: string): string[] {
  const laddersDir = join(workspacePath, "ladders");
  if (!existsSync(laddersDir)) return [];
  return readdirSync(laddersDir)
    .filter((f) => f.endsWith(".yaml") && statSync(join(laddersDir, f), { throwIfNoEntry: false })?.isFile())
    .filter((f) => !isLeftoverPersonFile(join(laddersDir, f)))
    .sort();
}

/** 0.1.x could leave someone's person.yaml in ladders/ (see repair.ts). It isn't a ladder, not even a broken one. */
function isLeftoverPersonFile(path: string): boolean {
  return basename(path).toLowerCase() === "person.yaml" && problemWith(path) !== undefined;
}

/** Why a file can't be used as a ladder, or undefined if it can. */
function problemWith(path: string): string | undefined {
  try {
    validateLadderShape(safeParseYaml(readTextFile(path), path), path);
    return undefined;
  } catch (err) {
    return err instanceof InvalidLadderFileError ? err.reason : firstLineOf(err);
  }
}

/** The ladders that can be used, and the files in ladders/ that are broken. */
export function checkLadders(workspacePath: string): { usable: string[]; broken: Array<{ file: string; message: string }> } {
  const usable: string[] = [];
  const broken: Array<{ file: string; message: string }> = [];
  for (const file of listLadders(workspacePath)) {
    const problem = problemWith(join(workspacePath, "ladders", file));
    if (problem === undefined) usable.push(file);
    else broken.push({ file: `ladders/${file}`, message: `isn't a valid ladder file: ${problem}` });
  }
  return { usable, broken };
}

/**
 * The path of a registered ladder. person.yaml can be edited by hand, so the
 * name in it must lead to a file directly inside ladders/: not a path to
 * somewhere else, not a subfolder, not a folder.
 */
export function ladderFilePath(workspacePath: string, filename: string): string {
  const laddersDir = join(workspacePath, "ladders");
  const path = resolve(laddersDir, filename);
  if (!isDirectChildFolder(laddersDir, path)) throw new LadderLocationError(filename, ladderHint(workspacePath));
  const stats = statSync(path, { throwIfNoEntry: false });
  if (!stats) throw new LadderNotFoundError(filename, listLadders(workspacePath));
  if (!stats.isFile()) throw new LadderLocationError(filename, ladderHint(workspacePath));
  return path;
}

function validateLadderShape(data: unknown, sourcePath: string): asserts data is Ladder {
  if (typeof data !== "object" || data === null) {
    throw new InvalidLadderFileError(sourcePath, "the file isn't a YAML object");
  }
  const d = data as Record<string, unknown>;

  if (typeof d.ladder !== "string" || d.ladder.trim() === "") {
    throw new InvalidLadderFileError(sourcePath, `missing a "ladder" name`);
  }
  if (!Array.isArray(d.competencies) || d.competencies.length === 0) {
    throw new InvalidLadderFileError(sourcePath, `missing a "competencies" list`);
  }
  for (const c of d.competencies) {
    if (typeof c !== "object" || c === null || typeof (c as any).id !== "string") {
      throw new InvalidLadderFileError(
        sourcePath,
        `every competency needs an "id" (found one without a valid id)`
      );
    }
    if (typeof (c as any).name !== "string") {
      throw new InvalidLadderFileError(
        sourcePath,
        `competency "${(c as any).id}" is missing a "name"`
      );
    }
  }
}

function safeParseYaml(raw: string, sourcePath: string): unknown {
  try {
    return parseYaml(raw);
  } catch (err) {
    const reason = err instanceof Error ? err.message.split("\n")[0] : "invalid YAML syntax";
    throw new InvalidLadderFileError(sourcePath, reason);
  }
}

export function addLadder(workspacePath: string, sourceFilePath: string): string {
  const stats = statSync(sourceFilePath, { throwIfNoEntry: false });
  if (!stats || stats.isDirectory()) throw new LadderFileMissingError(sourceFilePath, stats !== undefined);

  const raw = readTextFile(sourceFilePath);
  const parsed = safeParseYaml(raw, sourceFilePath);
  validateLadderShape(parsed, sourceFilePath);

  const filename = basename(sourceFilePath);
  const destPath = join(workspacePath, "ladders", filename);

  if (existsSync(destPath)) {
    throw new LadderAlreadyExistsError(filename);
  }

  copyFileSync(sourceFilePath, destPath);
  return filename;
}

export function loadLadder(workspacePath: string, filename: string): Ladder {
  const path = ladderFilePath(workspacePath, filename);
  const raw = readTextFile(path);
  const parsed = safeParseYaml(raw, path);
  validateLadderShape(parsed, path);
  return parsed;
}

/** What a hint shows where a ladder goes. */
export interface LadderHint {
  /** The workspace's only ladder, or "<file>" when there are several, or none. */
  file: string;
  /** The same, ready to type in a command (quoted if it needs to be). */
  arg: string;
  /** Where to find or add a ladder, when `file` is "<file>". */
  tip?: string;
}

/** A ladder for hints that really exists in this workspace. Files that aren't usable ladders don't count. */
export function ladderHint(workspacePath: string): LadderHint {
  const { usable } = checkLadders(workspacePath);
  if (usable.length === 1) {
    const [file] = usable;
    return { file, arg: /^[\p{L}\p{M}\p{N}._-]+$/u.test(file) ? file : `"${file}"` };
  }
  const tip = usable.length === 0 ? "Add a ladder first: ladderline ladder add <file>" : "See your ladders: ladderline ladder list";
  return { file: "<file>", arg: "<file>", tip };
}

export function getValidTags(ladder: Ladder): string[] {
  return ladder.competencies.map((c) => c.id);
}

export function removeLadder(
  workspacePath: string,
  filename: string,
  options: { force?: boolean }
): void {
  if (!listLadders(workspacePath).includes(filename)) {
    throw new LadderNotFoundError(filename, listLadders(workspacePath));
  }

  const assigned = listTrackedPeople(workspacePath).filter((p) => p.record.ladder === filename);

  if (assigned.length > 0 && !options.force) {
    throw new LadderInUseError(filename, assigned.map((p) => p.record.name));
  }

  unlinkSync(join(workspacePath, "ladders", filename));
}