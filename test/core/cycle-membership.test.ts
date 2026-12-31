import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildCaseData, formatCaseAsMarkdown } from "../../src/core/case.js";
import { addCycle } from "../../src/core/cycles.js";
import { addNote, listAllNotes } from "../../src/core/notes.js";
import { buildExportZip } from "../../src/core/export.js";
import { buildInsights } from "../../src/core/insights.js";
import { trackPerson } from "../../src/core/people.js";
import { EmptyCaseError } from "../../src/core/errors.js";
import { freshWorkspace, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

let ws: TempWorkspace;
beforeEach(() => {
  ws = freshWorkspace();
  trackPerson(ws.workspace, "Sarah Chen", { ladder: NEW_LADDER, as: "report" });
});
afterEach(() => ws.cleanup());

const note = (date: string, text: string, tag = "mentorship") => addNote(ws.workspace, "Sarah Chen", { tag, date, text });
const caseFor = (cycle: string) => buildCaseData(ws.workspace, "Sarah Chen", cycle);
const bodies = (cycle: string) => caseFor(cycle).sections.flatMap((s) => s.notes.map((n) => n.body));

describe("6. a note belongs to a review period if its date is within it", () => {
  it("even if the period was added after the note, first and last day included", () => {
    for (const date of ["2025-12-31", "2026-01-01", "2026-03-31", "2026-04-01"]) note(date, date);
    addCycle(ws.workspace, "2026-Q1", "2026-01-01", "2026-03-31");
    expect(bodies("2026-Q1")).toEqual(["2026-01-01", "2026-03-31"]);
    expect(caseFor("2026-Q1").warnings).toEqual([]);
  });

  it("and to every period that overlaps that date", () => {
    addCycle(ws.workspace, "2026-Q1", "2026-01-01", "2026-03-31");
    addCycle(ws.workspace, "2026-H1", "2026-01-01", "2026-06-30");
    note("2026-02-10", "both"); // saved with cycle: 2026-Q1
    expect(bodies("2026-Q1")).toEqual(["both"]);
    expect(bodies("2026-H1")).toEqual(["both"]);
  });

  it("a note that names the period but is dated outside it stays in, with a warning", () => {
    addCycle(ws.workspace, "2026-Q1", "2026-01-01", "2026-03-31");
    writeFileSync(
      join(ws.workspace, "sarah-chen", "late.md"),
      "---\ndate: 2026-04-05\ntag: mentorship\ncycle: 2026-Q1\n---\nLogged late.\n"
    );
    const data = caseFor("2026-Q1");
    expect(bodies("2026-Q1")).toEqual(["Logged late."]);
    expect(data.warnings).toHaveLength(1);
    expect(data.warnings[0].file).toBe("sarah-chen/late.md");
    expect(data.warnings[0].message).toMatch(/2026-04-05.*outside 2026-Q1.*included/);
  });

  it("the same rule is used by export --cycle, the notes list and the insights", () => {
    for (const tag of ["technical-execution", "technical-direction", "mentorship", "reliability"]) note("2026-02-10", tag, tag);
    addCycle(ws.workspace, "2026-Q1", "2026-01-01", "2026-03-31");
    expect(listAllNotes(ws.workspace, { cycle: "2026-Q1" })).toHaveLength(4);
    expect(buildInsights(ws.workspace).cycleReadiness).toEqual([{ cycleName: "2026-Q1", readyCount: 1, totalPeople: 1 }]);
    const names = buildExportZip(ws.workspace, { cycle: "2026-Q1" }).getEntries().map((e) => e.entryName);
    expect(names.filter((n) => n.endsWith(".md"))).toHaveLength(4);
  });
});

describe("7. untagged notes a case leaves out", () => {
  it("are counted for that period only, and aren't mentioned in the case itself", () => {
    addCycle(ws.workspace, "2026-Q1", "2026-01-01", "2026-03-31");
    note("2026-02-10", "tagged");
    addNote(ws.workspace, "Sarah Chen", { notag: true, date: "2026-02-11", text: "left out" });
    addNote(ws.workspace, "Sarah Chen", { notag: true, date: "2026-05-11", text: "another period" });
    const data = caseFor("2026-Q1");
    expect(data.untagged.files).toEqual(["sarah-chen/2026-02-11-notag.md"]);
    expect(data.untagged.tags).toContain("mentorship");
    expect(formatCaseAsMarkdown(data)).not.toMatch(/untagged|notag|left out/i);
  });

  it("are carried by the error when they're the only notes", () => {
    addCycle(ws.workspace, "2026-Q1", "2026-01-01", "2026-03-31");
    addNote(ws.workspace, "Sarah Chen", { notag: true, date: "2026-02-11", text: "x" });
    try {
      caseFor("2026-Q1");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EmptyCaseError);
      expect((err as EmptyCaseError).message).toMatch(/No tagged notes/);
      expect((err as EmptyCaseError).untagged?.files).toHaveLength(1);
    }
  });
});
