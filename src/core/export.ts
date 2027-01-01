import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import AdmZip from "adm-zip";
import { listTrackedPeople, resolvePerson } from "./people.js";
import { withoutEmail } from "./person-file.js";
import { readPersonNotes } from "./notes.js";
import { assertSafeCycleName, listCycles, noteBelongsToCycle, type CycleRecord } from "./cycles.js";
import { assertValidDate } from "./dates.js";
import { ladderFilePath } from "./ladder.js";
import { gitRootOf } from "./safe-path.js";
import { CycleNotFoundError, LadderlineError, NothingMatchedError } from "./errors.js";

export interface ExportFilters {
  /** A name, an email or id:<id>. An unknown or ambiguous person is an error. */
  person?: string;
  cycle?: string;
  since?: string;
}

const ROOT = "ladderline";

/** An empty filter (--person "") still counts as one, so it can never turn into a full export. */
export function isFullExport(filters: ExportFilters): boolean {
  return filters.person === undefined && filters.cycle === undefined && filters.since === undefined;
}

/**
 * Every file in the workspace, as paths with forward slashes; git's own files
 * (.git), which are never copied; and anything that can't go in a zip: links,
 * and names containing a backslash (which a zip reads as a folder).
 */
export function listWorkspaceFiles(workspacePath: string): { files: string[]; leftOut: string[]; git: string[] } {
  const files: string[] = [];
  const git: string[] = [];
  const leftOut: string[] = [];
  const visit = (folder: string) => {
    for (const entry of readdirSync(join(workspacePath, folder), { withFileTypes: true })) {
      const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
      if (gitRootOf(entry.name) !== undefined) git.push(path);
      else if (entry.name.includes("\\")) leftOut.push(path);
      else if (entry.isDirectory()) visit(path);
      else if (entry.isFile()) files.push(path);
      else leftOut.push(path);
    }
  };
  visit("");
  return { files: files.sort(), leftOut, git };
}

/** Unchanged bytes if there's no email to leave out. */
function withoutEmailBytes(bytes: Buffer): Buffer {
  const raw = bytes.toString("utf-8");
  const text = withoutEmail(raw);
  return text === raw ? bytes : Buffer.from(text, "utf-8");
}

/** With no filters, a complete backup: every file as it is, except git's own. With filters, a slice of the active people. */
export function buildExportZip(workspacePath: string, filters: ExportFilters): AdmZip {
  const zip = new AdmZip();
  const add = (path: string) => zip.addFile(`${ROOT}/${path}`, readFileSync(join(workspacePath, path)));

  if (isFullExport(filters)) {
    listWorkspaceFiles(workspacePath).files.forEach(add);
    return zip;
  }

  if (filters.since !== undefined) assertValidDate(filters.since, "--since date");
  let cycle: CycleRecord | undefined;
  if (filters.cycle !== undefined) {
    const cycles = listCycles(workspacePath);
    cycle = cycles.find((c) => c.name === filters.cycle);
    if (!cycle) throw new CycleNotFoundError(filters.cycle, cycles.map((c) => c.name));
    // The name becomes part of the zip's file name, and cycles.yaml can be edited by hand.
    assertSafeCycleName(cycle.name);
  }

  // Only active people: archived ones are only ever in a full export.
  const people = filters.person === undefined ? listTrackedPeople(workspacePath) : [resolvePerson(workspacePath, filters.person)];

  add("config.yaml");
  if (existsSync(join(workspacePath, "cycles.yaml"))) add("cycles.yaml");

  const includedLadders = new Set<string>();
  let noteCount = 0;
  for (const person of people) {
    let files: string[];
    if (cycle || filters.since !== undefined) {
      // A slice by cycle or date can only use notes whose date and cycle can be read.
      files = readPersonNotes(workspacePath, person)
        .notes.filter((n) => (!cycle || noteBelongsToCycle(n.frontmatter, cycle)) && (filters.since === undefined || n.frontmatter.date >= filters.since))
        .map((n) => n.filename);
    } else {
      // Everything one person has: every note file, even ones that can't be read.
      files = readdirSync(person.dir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith(".md"))
        .map((e) => e.name)
        .sort();
    }

    noteCount += files.length;
    if (files.length === 0 && filters.person === undefined) continue;

    // The folder name is the person's ID, unchanged.
    // A filtered export is for sharing, so it never has the person's email.
    zip.addFile(`${ROOT}/${person.id}/person.yaml`, withoutEmailBytes(readFileSync(join(person.dir, "person.yaml"))));
    for (const file of files) add(`${person.id}/${file}`);
    try {
      includedLadders.add(basename(ladderFilePath(workspacePath, person.record.ladder)));
    } catch (err) {
      // A missing ladder, or one outside ladders/, isn't copied; it's reported for that person elsewhere.
      if (!(err instanceof LadderlineError)) throw err;
    }
  }
  // One person with no notes yet is still a match for --person alone.
  if (noteCount === 0 && (cycle || filters.since !== undefined)) {
    const used = [filters.person && `--person "${people[0].record.name}"`, cycle && `--cycle "${cycle.name}"`, filters.since && `--since ${filters.since}`];
    throw new NothingMatchedError(`No notes match ${used.filter(Boolean).join(" and ")}, so no zip was written.`);
  }
  for (const ladder of includedLadders) add(`ladders/${ladder}`);

  return zip;
}
