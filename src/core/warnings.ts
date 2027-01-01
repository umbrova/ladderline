import { listPeople, sharedEmailWarnings, type PersonWarning } from "./people.js";
import { listNoteProblems } from "./notes.js";
import { legacyLeftoverHint } from "./repair.js";

/**
 * Everything in the workspace that needs attention but stops nothing: files
 * left by 0.1.x, a broken person.yaml, a missing or broken ladder, two
 * people with one email, and note files that can't be used. Each one names
 * its file.
 */
export function listWorkspaceWarnings(workspacePath: string): PersonWarning[] {
  const warnings: PersonWarning[] = [];
  const hint = legacyLeftoverHint(workspacePath);
  if (hint) warnings.push({ file: "", message: hint });
  warnings.push(...listPeople(workspacePath, { checkLadders: true }).warnings, ...sharedEmailWarnings(workspacePath));
  for (const p of listNoteProblems(workspacePath)) {
    warnings.push({ personId: p.personId, file: p.file, message: p.message, suggestion: p.suggestion, onDashboard: p.onDashboard });
  }
  return warnings;
}
