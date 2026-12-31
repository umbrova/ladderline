import { findWorkspaceRoot } from "../core/workspace.js";
import { trackPersonDetailed } from "../core/people.js";
import { printInfo, printSuccess, printErrorAndSetExitCode } from "./output.js";

export function runTrack(name: string, options: { ladder: string; as: string; id?: string }): void {
  try {
    const workspace = findWorkspaceRoot();
    const { id, notices } = trackPersonDetailed(workspace, name, options);
    printSuccess(`Now tracking "${name}" (${options.as}) against ${options.ladder} — ID: ${id}`);
    for (const notice of notices) printInfo(notice);
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}
