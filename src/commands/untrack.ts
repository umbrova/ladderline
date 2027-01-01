import { findWorkspaceRoot } from "../core/workspace.js";
import { archivePerson, purgePerson, personRef, planPurge } from "../core/people.js";
import { pickPerson } from "./pick-person.js";
import { confirmByTyping } from "./prompt.js";
import { printSuccess, printErrorAndSetExitCode } from "./output.js";

export async function runUntrack(name: string, options: { purge?: boolean }): Promise<void> {
  try {
    const workspace = findWorkspaceRoot();

    // Purge is the only command that also finds archived people, and it never accepts part of a name.
    const person = await pickPerson(workspace, name, { purge: options.purge });
    if (!person) return;

    if (!options.purge) {
      const folder = archivePerson(workspace, personRef(person));
      printSuccess(
        `Archived "${person.record.name}" (ID: ${person.id}) — recoverable under archived/${folder}/, run with --purge to delete permanently.`
      );
      return;
    }

    const plan = planPurge(workspace, personRef(person));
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
