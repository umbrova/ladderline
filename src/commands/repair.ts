import { findWorkspaceRoot } from "../core/workspace.js";
import { findLegacyLeftovers, applyRepair } from "../core/repair.js";
import { ask, confirm } from "./prompt.js";
import { printSuccess, printWarning, printErrorAndSetExitCode } from "./output.js";

/** Parses "1,3-4", "all" or "none" into note indexes (0-based). Undefined if it can't be read. */
function parseSelection(answer: string, count: number): number[] | undefined {
  const text = answer.trim().toLowerCase();
  if (text === "all") return [...Array(count).keys()];
  if (text === "none" || text === "") return [];
  const chosen = new Set<number>();
  for (const part of text.split(/[\s,]+/).filter(Boolean)) {
    const range = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!range) return undefined;
    const from = Number(range[1]);
    const to = Number(range[2] ?? range[1]);
    if (from < 1 || to > count || from > to) return undefined;
    for (let i = from; i <= to; i++) chosen.add(i - 1);
  }
  return [...chosen].sort((a, b) => a - b);
}

/**
 * Moves files that 0.1.x left outside a person's folder into a folder of their
 * own. Shows the plan, lets the user pick which notes belong to the person,
 * and asks before changing anything. Nothing is ever overwritten.
 */
export async function runRepair(): Promise<void> {
  try {
    const workspace = findWorkspaceRoot();
    const leftovers = findLegacyLeftovers(workspace);
    if (leftovers.length === 0) {
      console.log("Nothing to repair — no files left over from 0.1.x.");
      return;
    }

    for (const leftover of leftovers) {
      console.log(`\n── ${leftover.where} ──`);
      if (!leftover.person) {
        printWarning(
          `${leftover.notes.length} note(s) here, but ${leftover.personProblem ?? "no person.yaml"}, so there's no one to move them to. Move them by hand.`
        );
        continue;
      }

      const { name, ladder, as } = leftover.person;
      console.log(`person.yaml: "${name}" (${as}, ${ladder}) → will move to ${leftover.proposedId}/`);
      console.log(
        `⚠ In 0.1.x, everyone whose name gave the same empty or reserved ID shared this place, so these notes may be about different people. Check each one and choose only the notes about "${name}".`
      );
      if (leftover.notes.length === 0) console.log("  (no notes)");
      leftover.notes.forEach((note, i) => {
        console.log(`  ${String(i + 1).padStart(2)}. ${note.date}  ${note.firstLine}   [${note.filename}]`);
      });
      for (const file of leftover.otherFiles) console.log(`      ${file} — not a note, stays where it is`);

      let chosen: number[] = [];
      if (leftover.notes.length > 0) {
        const answer = await ask(`Which notes are about "${name}"? Numbers like 1,3-4, "all" or "none":`);
        const parsed = parseSelection(answer, leftover.notes.length);
        if (parsed === undefined) {
          printWarning(`"${answer}" isn't a list of note numbers — skipped ${leftover.where}, nothing changed.`);
          continue;
        }
        chosen = parsed;
      }

      const stay = leftover.notes.length - chosen.length;
      console.log(
        `Plan: create ${leftover.proposedId}/ with person.yaml and ${chosen.length} note(s); ${stay} note(s) stay in ${leftover.where}. In moved notes only the person: field changes.`
      );
      if (!(await confirm(`Move them now?`))) {
        console.log(`Skipped ${leftover.where} — nothing changed.`);
        continue;
      }

      const result = applyRepair(workspace, leftover.location, {
        notes: chosen.map((i) => leftover.notes[i].filename),
      });
      printSuccess(`Moved ${result.moved.length} file(s) into ${result.id}/: ${result.moved.join(", ")}`);
      for (const s of result.skipped) printWarning(`Left ${s.file} where it was: ${s.reason}`);
    }
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}
