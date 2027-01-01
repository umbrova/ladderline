import { findWorkspaceRoot } from "../core/workspace.js";
import { editPerson, personRef } from "../core/people.js";
import { LadderlineError } from "../core/errors.js";
import { pickPerson } from "./pick-person.js";
import { printInfo, printSuccess, printErrorAndSetExitCode } from "./output.js";

const LABELS = { name: "name", email: "email", about: "About line" };

export async function runEdit(ref: string, options: { name?: string; email?: string; about?: string }): Promise<void> {
  try {
    const workspace = findWorkspaceRoot();
    const { name, email, about } = options;
    if (name === undefined && email === undefined && about === undefined) {
      throw new LadderlineError(`Say what to change: add --name, --email or --about.`, `For example: ladderline edit "${ref}" --about "Team lead, Pune"`);
    }
    const person = await pickPerson(workspace, ref);
    if (!person) return;

    const result = editPerson(workspace, personRef(person), { name, email, about });
    if (result.changed.length === 0) {
      printInfo(`Nothing to change for "${person.record.name}": that's what their file already says.`);
      return;
    }
    const done = result.changed.map((key) => `${LABELS[key]} ${result.person.record[key] === undefined ? "cleared" : `is now "${result.person.record[key]}"`}`);
    printSuccess(`Updated "${person.record.name}": ${done.join(", ")}`);
  } catch (err) {
    printErrorAndSetExitCode(err, (picked) => `ladderline edit "${picked}" …`);
  }
}
