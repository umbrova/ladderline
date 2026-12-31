import { findWorkspaceRoot } from "../core/workspace.js";
import { listNotagNotes, listNoteProblems } from "../core/notes.js";
import { listPeople } from "../core/people.js";
import { printErrorAndSetExitCode, printFileWarnings } from "./output.js";

export function runNotagList(options: { person?: string }): void {
  try {
    const workspace = findWorkspaceRoot();
    // Both throw for an unknown or ambiguous --person, before anything is printed.
    const notes = listNotagNotes(workspace, options.person);
    const problems = [
      ...(options.person ? [] : listPeople(workspace).warnings),
      ...listNoteProblems(workspace, { person: options.person }),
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
