import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { createWorkspace } from "../../src/core/workspace.js";
import { trackPerson } from "../../src/core/people.js";
import { addNote } from "../../src/core/notes.js";
import { addCycle, listCycles } from "../../src/core/cycles.js";
import { LadderlineError } from "../../src/core/errors.js";

describe("date validation", () => {
  let testDir: string;
  let workspace: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "ladderline-test-"));
    workspace = createWorkspace(testDir);
    trackPerson(workspace, "Sarah Chen", { ladder: "engineering-ladder.yaml", as: "report" });
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it("refuses a note date that would write outside the workspace", () => {
    const marker = `ladderline-escape-${randomUUID()}`;
    const personDir = join(workspace, "sarah-chen");
    // Where the unfixed code would write: three levels above the person's folder.
    const escapedPath = resolve(personDir, `../../../${marker}-reliability.md`);
    try {
      expect(() =>
        addNote(workspace, "Sarah Chen", { tag: "reliability", date: `../../../${marker}`, text: "x" })
      ).toThrow(LadderlineError);
      expect(existsSync(escapedPath)).toBe(false);
    } finally {
      rmSync(escapedPath, { force: true });
    }
  });

  it.each(["2026-02-30", "2026-13-01", "2026-00-10", "2026-02-00", "2025-02-29", "26-02-10", "2026-2-10", "2026-02-10T00:00", "", "yesterday"])(
    "refuses the note date %j",
    (date) => {
      expect(() => addNote(workspace, "Sarah Chen", { tag: "reliability", date, text: "x" })).toThrow(/YYYY-MM-DD/);
      expect(readdirSync(join(workspace, "sarah-chen"))).toEqual(["person.yaml"]);
    }
  );

  it.each(["2026-02-10", "2024-02-29", "2026-12-31"])("accepts the real date %j", (date) => {
    const { path } = addNote(workspace, "Sarah Chen", { tag: "reliability", date, text: "x" });
    expect(existsSync(path)).toBe(true);
  });

  it("still defaults to today when no date is given", () => {
    const { path } = addNote(workspace, "Sarah Chen", { tag: "reliability", text: "x" });
    expect(existsSync(path)).toBe(true);
  });

  it.each([
    ["2026-02-30", "2026-03-31"],
    ["2026-01-01", "2026-04-31"],
    ["Jan 1", "2026-03-31"],
    ["2026-01-01", ""],
  ])("refuses the cycle dates %j to %j", (start, end) => {
    expect(() => addCycle(workspace, "2026-Q1", start, end)).toThrow(/YYYY-MM-DD/);
    expect(listCycles(workspace)).toEqual([]);
  });

  it("still accepts a valid cycle", () => {
    addCycle(workspace, "2026-Q1", "2026-01-01", "2026-03-31");
    expect(listCycles(workspace)).toEqual([{ name: "2026-Q1", start: "2026-01-01", end: "2026-03-31" }]);
  });
});
