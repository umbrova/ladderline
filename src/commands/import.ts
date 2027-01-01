import { dirname, join } from "node:path";
import { importZip } from "../core/import.js";
import { sharedEmailWarnings } from "../core/people.js";
import { findWorkspaceRoot, workspaceExists } from "../core/workspace.js";
import { printFileWarnings, printGitSkipped, printSuccess, printWarning, printErrorAndSetExitCode } from "./output.js";

export function runImport(zipPath: string, options: { force?: boolean }): void {
  try {
    // The workspace here or above, like every other command. Only if there is none, a new one here.
    const targetDir = workspaceExists() ? dirname(findWorkspaceRoot()) : process.cwd();
    const result = importZip(targetDir, zipPath, options);

    printSuccess(
      result.createdFreshWorkspace
        ? `Created a new workspace from ${zipPath} (${result.imported.length} files)`
        : `Merged ${result.imported.length} file(s) into the existing workspace: ${join(targetDir, "ladderline")}`
    );
    printGitSkipped(result.skippedGit);
    printFileWarnings(sharedEmailWarnings(join(targetDir, "ladderline")));
    if (result.skippedConflicts.length > 0) {
      printWarning(`${result.skippedConflicts.length} file(s) skipped (already exist with different content):`);
      for (const f of result.skippedConflicts) console.warn(`    - ${f}`);
      console.warn(`  Re-run with --force to overwrite them.`);
    }
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}
