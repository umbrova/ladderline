import { trackPerson } from "./people.js";
import { DEFAULT_LADDER } from "./workspace.js";
import { addCycle } from "./cycles.js";
import { addNote } from "./notes.js";
import { addDays, localToday } from "./dates.js";

/** A date `offset` days from today, where today is the local date on this computer. */
function daysFromToday(offset: number): string {
  return addDays(localToday(), offset);
}

export function seedDemoData(workspacePath: string): void {
  addCycle(workspacePath, "demo-cycle", daysFromToday(-45), daysFromToday(45));

  trackPerson(workspacePath, "Demo Person", { ladder: DEFAULT_LADDER, as: "report" });

  addNote(workspacePath, "Demo Person", {
    tag: "delivering-results",
    date: daysFromToday(-18),
    text: "[DEMO] Finished the yearly supplier review two weeks early, with every contract checked.",
  });
  addNote(workspacePath, "Demo Person", {
    tag: "good-judgement",
    date: daysFromToday(-9),
    text: "[DEMO] Suggested trying the new process with one group first, which caught a problem early.",
  });
  addNote(workspacePath, "Demo Person", {
    tag: "working-with-others",
    date: daysFromToday(-3),
    text: "[DEMO] Got two teams that disagreed about the schedule to agree on one plan.",
  });
  addNote(workspacePath, "Demo Person", {
    tag: "ownership",
    date: daysFromToday(-5),
    text: "[DEMO] Noticed a mistake in a customer letter, told everyone affected, and fixed it.",
  });

  // "helping-others-grow" deliberately left with zero notes — shows a real gap.
}