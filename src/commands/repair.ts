import { findWorkspaceRoot } from "../core/workspace.js";
import { findLegacyLeftovers, applyRepair, assignLeftoverNotes, type LegacyLeftover, type LegacyLocation } from "../core/repair.js";
import { listedPerson, listTrackedPeople, personRef, type Person } from "../core/people.js";
import { describePeople, LadderlineError } from "../core/errors.js";
import { pickPerson } from "./pick-person.js";
import { ask, confirm } from "./prompt.js";
import { printSuccess, printWarning, printErrorAndSetExitCode, suggestionFor } from "./output.js";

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

function printNotes(leftover: LegacyLeftover): void {
  leftover.notes.forEach((note, i) => {
    console.log(`  ${String(i + 1).padStart(2)}. ${note.date}  ${note.firstLine}   [${note.filename}]`);
  });
  for (const file of leftover.otherFiles) console.log(`      ${file} — not a note, stays where it is`);
}

/**
 * Notes with no person.yaml next to them: asks who they are about, then which
 * ones, and moves those to that person. Repeats until none are left or the
 * answer is empty (which is also what the end of piped input gives).
 */
async function assignNotes(workspace: string, location: LegacyLocation): Promise<void> {
  for (;;) {
    const leftover = findLegacyLeftovers(workspace).find((l) => l.location === location);
    if (!leftover || leftover.person || leftover.personProblem || leftover.notes.length === 0) return;

    console.log(`\n── ${leftover.where}: ${leftover.notes.length} note(s) with no person.yaml ──`);
    printNotes(leftover);
    const people = listTrackedPeople(workspace);
    if (people.length === 0) {
      printWarning(`No one is tracked yet, so there's no one to give these notes to. Track them first (ladderline track), then run repair again.`);
      return;
    }
    console.log(`Tracked people:\n${describePeople(people.map((p) => listedPerson(p, people)))}`);

    const ref = await ask(`Who are some of these notes about? A name, email or id:<id>, or press Enter to leave the rest here:`);
    if (ref === "") {
      console.log(`Left ${leftover.notes.length} note(s) in ${leftover.where}.`);
      return;
    }
    let person: Person | undefined;
    try {
      person = await pickPerson(workspace, ref, { repairHint: false });
      if (!person) continue;
    } catch (err) {
      if (!(err instanceof LadderlineError)) throw err;
      printWarning(err.message);
      console.warn("  " + suggestionFor(err, (example) => example));
      continue;
    }

    const answer = await ask(`Which notes are about "${person.record.name}" (ID: ${person.id})? Numbers like 1,3-4, "all" or "none":`);
    const chosen = parseSelection(answer, leftover.notes.length);
    if (chosen === undefined) {
      printWarning(`"${answer}" isn't a list of note numbers — nothing changed.`);
      continue;
    }
    if (chosen.length === 0) continue;
    console.log(`Plan: move ${chosen.length} note(s) into ${person.id}/. Only the person: field changes, and a file name already used there gets a number.`);
    if (!(await confirm(`Move them now?`))) {
      console.log("Nothing changed.");
      continue;
    }

    const result = assignLeftoverNotes(workspace, location, personRef(person), chosen.map((i) => leftover.notes[i].filename));
    if (result.moved.length > 0) {
      const names = result.moved.map((m) => (m.from === m.to ? m.to : `${m.from} → ${m.to}`));
      printSuccess(`Moved ${result.moved.length} note(s) into ${result.id}/: ${names.join(", ")}`);
    }
    for (const s of result.skipped) printWarning(`Left ${s.file} where it was: ${s.reason}`);
  }
}

/**
 * Moves files that 0.1.x left outside a person's folder into a folder of their
 * own, then offers any notes left without a person.yaml to people already
 * tracked. Shows the plan, lets the user pick which notes belong to the person,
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
      if (!leftover.person && !leftover.personProblem) continue; // notes only: assigned below
      console.log(`\n── ${leftover.where} ──`);
      if (!leftover.person) {
        printWarning(`${leftover.notes.length} note(s) here, but ${leftover.personProblem}. Fix that file, then run repair again.`);
        continue;
      }

      const { name, ladder, as } = leftover.person;
      console.log(`person.yaml: "${name}" (${as}, ${ladder}) → will move to ${leftover.proposedId}/`);
      console.log(
        `⚠ In 0.1.x, everyone whose name gave the same empty or reserved ID shared this place, so these notes may be about different people. Check each one and choose only the notes about "${name}".`
      );
      if (leftover.notes.length === 0) console.log("  (no notes)");
      printNotes(leftover);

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

    // Looked up again, since the moves above can leave notes behind and add people.
    for (const leftover of findLegacyLeftovers(workspace)) await assignNotes(workspace, leftover.location);
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}
