import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dump as dumpYaml } from "js-yaml";
import { CycleAlreadyExistsError, InvalidDateRangeError, CycleNotFoundError, InvalidCycleNameError } from "./errors.js";
import { listTrackedPeople, personRef } from "./people.js";
import { listNotes } from "./notes.js";
import { assertValidDate } from "./dates.js";
import { readYamlFile } from "./text.js";

export interface CycleRecord {
  name: string;
  start: string;
  end: string;
}

interface CyclesFile {
  cycles: CycleRecord[];
}

function cyclesPath(workspacePath: string): string {
  return join(workspacePath, "cycles.yaml");
}

export function listCycles(workspacePath: string): CycleRecord[] {
  const path = cyclesPath(workspacePath);
  if (!existsSync(path)) return [];
  const data = readYamlFile(path) as CyclesFile | null;
  return data?.cycles ?? [];
}

/**
 * A cycle name becomes a folder under cases/, so it must be one safe folder
 * name on every OS: not empty, not only dots, no path separators, none of the
 * characters Windows forbids, and no trailing dot or space (Windows drops them).
 */
export function isSafeCycleName(name: string): boolean {
  if (name.trim() === "" || /^\.+$/.test(name)) return false;
  if (/[\\/:*?"<>|\x00-\x1f]/.test(name)) return false;
  return !/[. ]$/.test(name);
}

export function assertSafeCycleName(name: string): void {
  if (!isSafeCycleName(name)) throw new InvalidCycleNameError(name);
}

export function addCycle(workspacePath: string, name: string, start: string, end: string): void {
  assertSafeCycleName(name);
  assertValidDate(start, "--start date");
  assertValidDate(end, "--end date");
  if (start > end) {
    throw new InvalidDateRangeError(start, end);
  }
  const existing = listCycles(workspacePath);
  if (existing.some((c) => c.name === name)) {
    throw new CycleAlreadyExistsError(name);
  }
  existing.push({ name, start, end });
  writeFileSync(cyclesPath(workspacePath), dumpYaml({ cycles: existing }));
}

export function findCycleForDate(workspacePath: string, date: string): string | undefined {
  const cycles = listCycles(workspacePath);
  const match = cycles.find((c) => isDateInCycle(date, c));
  return match?.name;
}

/**
 * Whether a note belongs to a cycle: its date is within it, whatever cycle the
 * note was saved with, so a cycle added later or overlapping another works
 * too. A note that names the cycle but is dated outside it still belongs.
 */
export function noteBelongsToCycle(note: { date: string; cycle?: string }, cycle: CycleRecord): boolean {
  return isDateInCycle(note.date, cycle) || note.cycle === cycle.name;
}

export function isDateInCycle(date: string, cycle: CycleRecord): boolean {
  return date >= cycle.start && date <= cycle.end;
}

/** noteBelongsToCycle() for a cycle's name. A cycle that was removed only matches notes that still name it. */
export function cycleMatcher(workspacePath: string, name: string): (note: { date: string; cycle?: string }) => boolean {
  const cycle = listCycles(workspacePath).find((c) => c.name === name);
  return (note) => (cycle ? noteBelongsToCycle(note, cycle) : note.cycle === name);
}

export function removeCycle(workspacePath: string, name: string): { warning?: string } {
  const cycles = listCycles(workspacePath);
  if (!cycles.some((c) => c.name === name)) {
    throw new CycleNotFoundError(name, cycles.map((c) => c.name));
  }

  let referencingCount = 0;
  for (const person of listTrackedPeople(workspacePath)) {
    referencingCount += listNotes(workspacePath, personRef(person)).filter(
      (n) => n.frontmatter.cycle === name
    ).length;
  }

  const remaining = cycles.filter((c) => c.name !== name);
  writeFileSync(join(workspacePath, "cycles.yaml"), dumpYaml({ cycles: remaining }));

  return referencingCount > 0
    ? { warning: `${referencingCount} note(s) still reference cycle "${name}" — they keep it as historical data.` }
    : {};
}
