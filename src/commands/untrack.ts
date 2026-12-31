import { findWorkspaceRoot } from "../core/workspace.js";
import { archivePerson, purgePerson, planPurge, resolvePerson } from "../core/people.js";
import { confirmByTyping } from "./prompt.js";
import { printSuccess, printErrorAndSetExitCode } from "./output.js";

export async function runUntrack(name: string, options: { purge?: boolean }): Promise<void> {
  try {
    const workspace = findWorkspaceRoot();

    if (!options.purge) {
      const person = resolvePerson(workspace, name);
      const folder = archivePerson(workspace, name);
      printSuccess(
        `Archived "${person.record.name}" (ID: ${person.id}) — recoverable under archived/${folder}/, run with --purge to delete permanently.`
      );
      return;
    }

    // Purge is the only command that also finds archived people.
    const plan = planPurge(workspace, name);
    const notes = `${plan.noteCount} note${plan.noteCount === 1 ? "" : "s"}`;
    console.log(
      `This will PERMANENTLY delete ${plan.name} — ID: ${plan.displayId} — ${notes}${plan.archived ? " (archived)" : ""}.\n` +
        `Folder: ${plan.person.dir}\nThis cannot be undone.`
    );

    const question =
      plan.confirmText === plan.name
        ? `Type "${plan.name}" to confirm:`
        : `Another person is also called "${plan.name}". Type the ID "${plan.confirmText}" to confirm:`;
    if (!(await confirmByTyping(question, plan.confirmText))) {
      console.log("Aborted, nothing changed.");
      return;
    }

    purgePerson(workspace, `id:${plan.displayId}`);
    printSuccess(`Permanently deleted all data for "${plan.name}" (ID: ${plan.displayId}).`);
  } catch (err) {
    printErrorAndSetExitCode(err, (ref) => `ladderline untrack "${ref}"${options.purge ? " --purge" : ""}`);
  }
}
