import { describe, it, expect, afterEach } from "vitest";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { trackPerson, listTrackedPeople, listPeople } from "../../src/core/people.js";
import { addNote, listNotes, listNotesWithProblems, listNoteProblems, listAllNotes } from "../../src/core/notes.js";
import { listCycles, findCycleForDate } from "../../src/core/cycles.js";
import { buildCaseData } from "../../src/core/case.js";
import { buildPersonOverview } from "../../src/core/overview.js";
import { buildTeamGrid } from "../../src/core/team-grid.js";
import { buildInsights } from "../../src/core/insights.js";
import { copyFixture, freshWorkspace, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

let ws: TempWorkspace;
afterEach(() => ws?.cleanup());

const BOM = "﻿";
const crlf = (s: string) => s.replace(/\n/g, "\r\n");

function withSarah() {
  ws = freshWorkspace();
  trackPerson(ws.workspace, "Sarah Chen", { ladder: NEW_LADDER, as: "report" });
  writeFileSync(join(ws.workspace, "cycles.yaml"), "cycles:\n  - name: 2026-Q1\n    start: '2026-01-01'\n    end: '2026-03-31'\n");
  addNote(ws.workspace, "Sarah Chen", { tag: "reliability", date: "2026-02-10", text: "A good note." });
  return join(ws.workspace, "sarah-chen");
}

describe("8. notes with Windows line endings or a BOM", () => {
  it.each([
    ["CRLF", (s: string) => crlf(s)],
    ["BOM", (s: string) => BOM + s],
    ["BOM + CRLF", (s: string) => BOM + crlf(s)],
  ])("reads a %s note like any other", (_label, encode) => {
    const dir = withSarah();
    writeFileSync(
      join(dir, "2026-02-11-mentorship.md"),
      encode("---\nperson: sarah-chen\ndate: '2026-02-11'\ntag: mentorship\ncycle: 2026-Q1\n---\nWritten in Notepad.\nSecond line.\n")
    );
    const note = listNotes(ws.workspace, "Sarah Chen").find((n) => n.filename === "2026-02-11-mentorship.md");
    expect(note?.frontmatter).toEqual({ person: "sarah-chen", date: "2026-02-11", tag: "mentorship", cycle: "2026-Q1" });
    expect(note?.body).toBe("Written in Notepad.\nSecond line.");
    expect(listNoteProblems(ws.workspace)).toEqual([]);
  });

  it("reads person.yaml and cycles.yaml with a BOM and CRLF", () => {
    ws = freshWorkspace();
    mkdirSync(join(ws.workspace, "sarah-chen"));
    writeFileSync(join(ws.workspace, "sarah-chen", "person.yaml"), BOM + crlf(`name: Sarah Chen\nladder: ${NEW_LADDER}\nas: report\n`));
    writeFileSync(join(ws.workspace, "cycles.yaml"), BOM + crlf("cycles:\n  - name: 2026-Q1\n    start: '2026-01-01'\n    end: '2026-03-31'\n"));
    expect(listTrackedPeople(ws.workspace).map((p) => p.record)).toEqual([{ name: "Sarah Chen", ladder: NEW_LADDER, as: "report" }]);
    expect(listCycles(ws.workspace)).toEqual([{ name: "2026-Q1", start: "2026-01-01", end: "2026-03-31" }]);
    expect(findCycleForDate(ws.workspace, "2026-02-01")).toBe("2026-Q1");
  });

  it("reads the 0.1.x fixture's notes whatever the platform's line endings", () => {
    ws = copyFixture();
    expect(listAllNotes(ws.workspace, {}).length).toBe(5);
  });
});

describe("9. a bad note shows a warning with its file name and never breaks the others", () => {
  const BAD = {
    "2026-02-12-no-frontmatter.md": "Just some text, no frontmatter at all.\n",
    "2026-02-13-unclosed.md": "---\nperson: sarah-chen\ndate: '2026-02-13'\ntag: reliability\nNo closing line.\n",
    "2026-02-14-broken-yaml.md": "---\nperson: sarah-chen\ndate: [2026-02-14\n---\nBroken YAML.\n",
    "2026-02-15-no-date.md": "---\nperson: sarah-chen\ntag: reliability\n---\nNo date.\n",
    "2026-02-30-bad-date.md": "---\nperson: sarah-chen\ndate: '2026-02-30'\ntag: reliability\n---\nImpossible date.\n",
    "2026-02-16-typo.md": "---\nperson: sarah-chen\ndate: '2026-02-16'\ntag: technica-direction\ncycle: 2026-Q1\n---\nTypo in the tag.\n",
    "2026-02-17-list.md": "---\n- just\n- a list\n---\nFrontmatter isn't a mapping.\n",
  };

  function withBadNotes() {
    const dir = withSarah();
    for (const [name, content] of Object.entries(BAD)) writeFileSync(join(dir, name), content);
    return dir;
  }

  it("reports every bad file by name, with Did you mean for a tag", () => {
    withBadNotes();
    const { notes, problems } = listNotesWithProblems(ws.workspace, "Sarah Chen");
    expect(notes.map((n) => n.filename)).toEqual(["2026-02-10-reliability.md"]);
    expect(problems.map((p) => p.file).sort()).toEqual(Object.keys(BAD).map((f) => `sarah-chen/${f}`).sort());
    const typo = problems.find((p) => p.filename === "2026-02-16-typo.md")!;
    expect(typo.message).toMatch(/technica-direction/);
    expect(typo.suggestion).toMatch(/Did you mean: technical-direction\?/);
    expect(problems.find((p) => p.filename === "2026-02-30-bad-date.md")!.message).toMatch(/2026-02-30/);
  });

  it("keeps bad notes out of cases and counts, and lists them as case warnings", () => {
    withBadNotes();
    const data = buildCaseData(ws.workspace, "Sarah Chen", "2026-Q1");
    expect(data.totalNotes).toBe(1);
    expect(data.warnings.map((w) => w.filename).sort()).toEqual(Object.keys(BAD).sort());
    const overview = buildPersonOverview(ws.workspace, "Sarah Chen");
    expect(overview.totalNotes).toBe(1);
    expect(overview.sections.reduce((sum, s) => sum + s.noteCount, 0)).toBe(1);
    expect(buildTeamGrid(ws.workspace).rows[0].cells.reliability).toMatchObject({ noteCount: 1 });
    expect(buildInsights(ws.workspace, new Date("2026-02-20T12:00:00")).coverage.withEvidence).toBe(1);
  });

  it("still lists each bad note, marked with its problem, for the dashboard's Notes tab", () => {
    withBadNotes();
    const all = listAllNotes(ws.workspace, { includeProblems: true });
    const bad = all.filter((n) => n.problem);
    expect(bad.map((n) => n.filename).sort()).toEqual(Object.keys(BAD).sort());
    expect(bad.every((n) => n.file.startsWith("sarah-chen/") && n.problem!.message)).toBe(true);
    expect(bad.find((n) => n.filename === "2026-02-16-typo.md")!.body).toBe("Typo in the tag.");
    // Good notes are unchanged, and the default (for counts) has no bad ones.
    expect(listAllNotes(ws.workspace, {}).map((n) => n.filename)).toEqual(["2026-02-10-reliability.md"]);
  });

  it("one bad file in one person never hides another person's notes", () => {
    withBadNotes();
    trackPerson(ws.workspace, "Raj Patel", { ladder: NEW_LADDER, as: "report" });
    addNote(ws.workspace, "Raj Patel", { tag: "mentorship", date: "2026-02-11", text: "Raj's note." });
    expect(listAllNotes(ws.workspace, {}).map((n) => n.personName).sort()).toEqual(["Raj Patel", "Sarah Chen"]);
  });
});

describe("change 7: a broken person.yaml or ladder affects only that person", () => {
  it("warns about a broken person.yaml and keeps everyone else", () => {
    withSarah();
    mkdirSync(join(ws.workspace, "broken-person"));
    writeFileSync(join(ws.workspace, "broken-person", "person.yaml"), "name: [unclosed\n");
    mkdirSync(join(ws.workspace, "no-name"));
    writeFileSync(join(ws.workspace, "no-name", "person.yaml"), `ladder: ${NEW_LADDER}\nas: report\n`);

    const { people, warnings } = listPeople(ws.workspace);
    expect(people.map((p) => p.id)).toEqual(["sarah-chen"]);
    expect(warnings.map((w) => w.file).sort()).toEqual(["broken-person/person.yaml", "no-name/person.yaml"]);
    expect(buildTeamGrid(ws.workspace).rows.map((r) => r.id)).toEqual(["sarah-chen"]);
    expect(() => buildInsights(ws.workspace)).not.toThrow();
  });

  it.each([
    ["missing", null],
    ["broken", "ladder: [unclosed\n"],
    ["invalid", "ladder: Odd\ncompetencies: []\n"],
  ])("warns about a %s ladder for that person only", (_label, ladderContent) => {
    withSarah();
    trackPerson(ws.workspace, "Raj Patel", { ladder: NEW_LADDER, as: "report" });
    writeFileSync(join(ws.workspace, "ladders", "odd.yaml"), "ladder: Odd\ncompetencies:\n  - id: x\n    name: X\n");
    trackPerson(ws.workspace, "Odd One", { ladder: "odd.yaml", as: "report" });
    if (ladderContent === null) rmSync(join(ws.workspace, "ladders", "odd.yaml"));
    else writeFileSync(join(ws.workspace, "ladders", "odd.yaml"), ladderContent);

    const grid = buildTeamGrid(ws.workspace);
    expect(grid.rows.map((r) => r.id).sort()).toEqual(["odd-one", "raj-patel", "sarah-chen"]);
    expect(grid.rows.find((r) => r.id === "odd-one")!.problem).toMatch(/odd\.yaml/);
    expect(grid.rows.find((r) => r.id === "sarah-chen")!.problem).toBeUndefined();
    expect(() => buildInsights(ws.workspace)).not.toThrow();
    expect(buildPersonOverview(ws.workspace, "Sarah Chen").totalNotes).toBe(1);
    expect(listPeople(ws.workspace, { checkLadders: true }).warnings.map((w) => w.personId)).toEqual(["odd-one"]);
  });
});
