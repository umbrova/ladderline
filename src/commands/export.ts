import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { findWorkspaceRoot } from "../core/workspace.js";
import { buildExportZip, isFullExport, listWorkspaceFiles, type ExportFilters } from "../core/export.js";
import { IMPORT_MAX_BYTES, IMPORT_MAX_FILES } from "../core/import.js";
import { listPeople, personRef } from "../core/people.js";
import { NothingMatchedError } from "../core/errors.js";
import { pickPerson } from "./pick-person.js";
import { printSuccess, printWarning, printErrorAndSetExitCode, printFileWarnings, printGitSkipped } from "./output.js";

/** <base>.zip in the current folder, or <base>-2.zip, -3 … so an existing zip is never replaced. */
function freeZipPath(base: string): string {
  let path = resolve(`${base}.zip`);
  for (let n = 2; existsSync(path); n++) path = resolve(`${base}-${n}.zip`);
  return path;
}

export async function runExport(options: ExportFilters): Promise<void> {
  try {
    const workspace = findWorkspaceRoot();
    // An unknown or ambiguous --person, or an invalid --since, is an error, and no zip is written.
    const person = options.person === undefined ? undefined : await pickPerson(workspace, options.person);
    if (options.person !== undefined && !person) return;
    let zip: ReturnType<typeof buildExportZip>;
    try {
      zip = buildExportZip(workspace, person ? { ...options, person: personRef(person) } : options);
    } catch (err) {
      // Someone with a broken person.yaml may be why nothing matched.
      if (err instanceof NothingMatchedError && options.person === undefined) printFileWarnings(listPeople(workspace).warnings);
      throw err;
    }

    const parts = ["ladderline-export"];
    if (person) parts.push(person.id);
    if (options.cycle) parts.push(options.cycle);
    if (options.since) parts.push(`since-${options.since}`);

    const path = freeZipPath(parts.join("-"));
    writeFileSync(path, zip.toBuffer(), { flag: "wx" });
    printSuccess(`Exported: ${path}`);

    if (isFullExport(options)) {
      printFileWarnings(
        listPeople(workspace).broken.map((b) => ({ file: b.file, message: `${b.problem}. It's in the zip as it is.`, suggestion: b.suggestion }))
      );
      const { leftOut, git } = listWorkspaceFiles(workspace);
      printGitSkipped(git);
      for (const file of leftOut) {
        printWarning(`${file} isn't in the zip: it's a link, or its name can't be used in a zip.`);
      }
      const entries = zip.getEntries();
      const bytes = entries.reduce((sum, e) => sum + e.header.size, 0);
      if (entries.length > IMPORT_MAX_FILES || bytes > IMPORT_MAX_BYTES) {
        printWarning(`This backup is too big for ladderline import (at most 20,000 files and 200 MB). To restore it, unzip it by hand.`);
      }
    } else if (!person) {
      // Anyone whose person.yaml is broken isn't in a filtered zip, so say so.
      printFileWarnings(listPeople(workspace).warnings);
    }
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}
