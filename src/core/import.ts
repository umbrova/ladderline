import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import AdmZip from "adm-zip";
import { isInside } from "./safe-path.js";
import { UnsafeImportEntryError } from "./errors.js";

export interface ImportResult {
  createdFreshWorkspace: boolean;
  imported: string[];
  skippedConflicts: string[];
}

export function importZip(targetDir: string, zipPath: string, options: { force?: boolean }): ImportResult {
  const zip = new AdmZip(zipPath);

  // Check every entry before writing anything: each one must land inside
  // ladderline/. Entry names come straight from the zip, so "../x", "/x"
  // or a file next to ladderline/ would otherwise be written as-is.
  const workspaceDir = resolve(targetDir, "ladderline");
  for (const entry of zip.getEntries()) {
    const dest = resolve(targetDir, entry.entryName);
    const isWorkspaceFolderItself = entry.isDirectory && dest === workspaceDir;
    if (!isWorkspaceFolderItself && !isInside(workspaceDir, dest)) {
      throw new UnsafeImportEntryError(entry.entryName);
    }
  }

  const workspaceAlreadyExists = existsSync(join(targetDir, "ladderline", "config.yaml"));

  if (!workspaceAlreadyExists) {
    zip.extractAllTo(targetDir, true);
    const imported = zip.getEntries().filter((e) => !e.isDirectory).map((e) => e.entryName);
    return { createdFreshWorkspace: true, imported, skippedConflicts: [] };
  }

  const imported: string[] = [];
  const skippedConflicts: string[] = [];

  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;

    const destPath = join(targetDir, entry.entryName);
    const incomingData = entry.getData();

    if (!existsSync(destPath)) {
      mkdirSync(dirname(destPath), { recursive: true });
      writeFileSync(destPath, incomingData);
      imported.push(entry.entryName);
      continue;
    }

    const existingData = readFileSync(destPath);
    if (existingData.equals(incomingData)) {
      continue;
    }

    if (options.force) {
      writeFileSync(destPath, incomingData);
      imported.push(entry.entryName);
    } else {
      skippedConflicts.push(entry.entryName);
    }
  }

  return { createdFreshWorkspace: false, imported, skippedConflicts };
}
