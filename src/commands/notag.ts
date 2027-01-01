import { findWorkspaceRoot } from "../core/workspace.js";
import { listNotagNotes, listNoteProblems } from "../core/notes.js";
import { listPeople, personRef } from "../core/people.js";
import { pickPerson } from "./pick-person.js";
import { printErrorAndSetExitCode, printFileWarnings } from "./output.js";

export async function runNotagList(options: { person?: string }): Promise<void> {
  try {
    const workspace = findWorkspaceRoot();
    const picked = options.person ? await pickPerson(workspace, options.person) : undefined;
    if (options.person && !picked) return;
    const person = picked && personRef(picked);
    const notes = listNotagNotes(workspace, person);
    const problems = [
      ...(person ? [] : listPeople(workspace).warnings),
      ...listNoteProblems(workspace, { person }),
    ];

    if (notes.length === 0) {
      console.log("No notag entries found.");
    } else {
      console.log(`${notes.length} notag entr${notes.length === 1 ? "y" : "ies"}:`);
      for (const n of notes) {
        const snippet = n.body.length > 60 ? n.body.slice(0, 60) + "…" : n.body;
        console.log(`  - [${n.frontmatter.date}] ${n.personLabel}: "${snippet}"`);
      }
    }

    if (problems.length > 0) {
      console.log("");
      printFileWarnings(problems);
    }
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}
