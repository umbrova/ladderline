import { findWorkspaceRoot } from "../core/workspace.js";
import { addNote } from "../core/notes.js";
import { buildStalenessNudgeText } from "../core/insights.js";
import { printInfo, printSuccess, printWarning, printErrorAndSetExitCode } from "./output.js";

/** One line about people with gaps in their evidence. A problem here must never look like the note failed. */
function printGapReminder(workspace: string): void {
  let reminder: string | null;
  try {
    reminder = buildStalenessNudgeText(workspace);
  } catch {
    return;
  }
  if (reminder) printInfo(reminder);
}

export function runNote(
  personName: string,
  text: string,
  options: { tag?: string; notag?: boolean; date?: string }
): void {
  try {
    const workspace = findWorkspaceRoot();
    const result = addNote(workspace, personName, { ...options, text });
    printSuccess(`Note saved: ${result.path}`);
    if (result.warning) printWarning(result.warning);
    printGapReminder(workspace);
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}