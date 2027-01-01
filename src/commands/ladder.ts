import { findWorkspaceRoot } from "../core/workspace.js";
import { checkLadders, addLadder, removeLadder } from "../core/ladder.js";
import { printFileWarnings, printSuccess, printErrorAndSetExitCode } from "./output.js";

export function runLadderList(): void {
  try {
    const workspace = findWorkspaceRoot();
    const { usable, broken } = checkLadders(workspace);
    if (usable.length === 0) {
      console.log("No ladders registered yet. Run: ladderline ladder add <file.yaml>");
    } else {
      console.log("Registered ladders:");
      for (const l of usable) console.log(`  - ${l}`);
    }
    printFileWarnings(broken);
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}

export function runLadderAdd(filePath: string): void {
  try {
    const workspace = findWorkspaceRoot();
    const filename = addLadder(workspace, filePath);
    printSuccess(`Registered ladder: ${filename}`);
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}

export function runLadderRemove(filename: string, options: { force?: boolean }): void {
  try {
    const workspace = findWorkspaceRoot();
    removeLadder(workspace, filename, options);
    printSuccess(`Removed ladder: ${filename}`);
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}