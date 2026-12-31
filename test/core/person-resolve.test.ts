import { describe, it, expect, afterEach } from "vitest";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { trackPerson, resolvePerson, archivePerson } from "../../src/core/people.js";
import { addNote, deleteNote, listNotagNotes, listNotes } from "../../src/core/notes.js";
import { buildCaseData } from "../../src/core/case.js";
import { buildExportZip } from "../../src/core/export.js";
import { buildPersonOverview } from "../../src/core/overview.js";
import { PersonNotTrackedError, AmbiguousPersonError } from "../../src/core/errors.js";
import { copyFixture, freshWorkspace, LADDER, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

let ws: TempWorkspace;
afterEach(() => ws?.cleanup());

const id = (ref: string) => resolvePerson(ws.workspace, ref).id;

describe("4. every command takes a name or id:<id>", () => {
  it("keeps today's loose matching: case, spaces and dashes", () => {
    ws = copyFixture();
    for (const ref of ["Sarah Chen", "sarah chen", "  SARAH   CHEN ", "sarah-chen", "Sarah--Chen"]) {
      expect(id(ref)).toBe("sarah-chen");
    }
  });

  it("keeps ignoring punctuation, with the new Unicode rule", () => {
    ws = freshWorkspace();
    trackPerson(ws.workspace, "Dr. Smith", { ladder: NEW_LADDER, as: "report" });
    trackPerson(ws.workspace, "Siobhán O'Brien", { ladder: NEW_LADDER, as: "report" });
    trackPerson(ws.workspace, "प्रिया", { ladder: NEW_LADDER, as: "report" });
    expect(id("Dr Smith")).toBe("dr-smith");
    expect(id("dr. smith")).toBe("dr-smith");
    expect(id("Siobhán O’Brien")).toBe("siobhán-o-brien");
    expect(id("siobhán o brien")).toBe("siobhán-o-brien");
    expect(id(" प्रिया ")).toBe("प्रिया");
  });

  it("finds 0.1.x John O'Neil with either apostrophe", () => {
    ws = copyFixture();
    expect(id("John O’Neil")).toBe("john-o-neil");
    expect(id("john o'neil")).toBe("john-o-neil");
  });

  it("accepts id:<id>, compared in NFC and ignoring case", () => {
    ws = copyFixture();
    trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile" });
    expect(id("id:priya-mobile")).toBe("priya-mobile");
    expect(id("id:PRIYA-Mobile")).toBe("priya-mobile");
    expect(id("id:jos")).toBe("jos");
    trackPerson(ws.workspace, "José Luis", { ladder: LADDER, as: "report" });
    expect(id("id:josé-luis")).toBe("josé-luis");
  });

  it("lets an exact name win over a loose one", () => {
    ws = freshWorkspace();
    trackPerson(ws.workspace, "Dr. Smith", { ladder: NEW_LADDER, as: "report" });
    trackPerson(ws.workspace, "Dr Smith", { ladder: NEW_LADDER, as: "report" });
    expect(id("Dr Smith")).toBe("dr-smith-2");
    expect(id("dr. smith")).toBe("dr-smith");
    // Neither name is an exact match for this one, and both match loosely.
    expect(() => resolvePerson(ws.workspace, "Dr.Smith")).toThrow(AmbiguousPersonError);
  });

  it("is ambiguous when two people have exactly the same name, and lists name, ID and ladder", () => {
    ws = copyFixture();
    trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile" });
    let error: unknown;
    try {
      resolvePerson(ws.workspace, "Priya");
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(AmbiguousPersonError);
    const text = `${(error as Error).message}\n${(error as AmbiguousPersonError).suggestion}`;
    expect(text).toContain(`Priya — ID: priya — ladder: ${LADDER}`);
    expect(text).toContain(`Priya — ID: priya-mobile — ladder: ${LADDER}`);
    expect(text).toContain("id:priya-mobile");
  });

  it("changes nothing when the person is ambiguous", () => {
    ws = copyFixture();
    trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile" });
    const before = [readdirSync(join(ws.workspace, "priya")), readdirSync(join(ws.workspace, "priya-mobile"))];
    expect(() => addNote(ws.workspace, "Priya", { tag: "mentorship", date: "2026-02-20", text: "x" })).toThrow(AmbiguousPersonError);
    expect(() => deleteNote(ws.workspace, "Priya", { date: "2026-02-14", tag: "mentorship" })).toThrow(AmbiguousPersonError);
    expect(() => archivePerson(ws.workspace, "Priya")).toThrow(AmbiguousPersonError);
    expect([readdirSync(join(ws.workspace, "priya")), readdirSync(join(ws.workspace, "priya-mobile"))]).toEqual(before);
    // With an ID it works.
    addNote(ws.workspace, "id:priya-mobile", { tag: "mentorship", date: "2026-02-20", text: "x" });
    expect(listNotes(ws.workspace, "id:priya-mobile")).toHaveLength(1);
  });

  it("treats an unknown person as an error everywhere, with a suggestion", () => {
    ws = copyFixture();
    const calls: Array<() => unknown> = [
      () => addNote(ws.workspace, "Sara Chen", { tag: "reliability", date: "2026-02-20", text: "x" }),
      () => deleteNote(ws.workspace, "Sara Chen", { date: "2026-02-10", tag: "reliability" }),
      () => buildCaseData(ws.workspace, "Sara Chen", "2026-Q1"),
      () => buildPersonOverview(ws.workspace, "Sara Chen"),
      () => listNotes(ws.workspace, "Sara Chen"),
      () => listNotagNotes(ws.workspace, "Sara Chen"),
      () => buildExportZip(ws.workspace, { person: "Sara Chen" }),
      () => archivePerson(ws.workspace, "Sara Chen"),
      () => resolvePerson(ws.workspace, "id:sara-chen"),
    ];
    for (const call of calls) {
      expect(call).toThrow(PersonNotTrackedError);
      expect(call).toThrow(/Sara Chen|sara-chen/);
    }
    try {
      resolvePerson(ws.workspace, "Sara Chen");
    } catch (err) {
      expect((err as PersonNotTrackedError).suggestion).toMatch(/Did you mean: Sarah Chen/);
    }
  });
});

describe("change 3: only purge looks at archived people", () => {
  it("doesn't find an archived person for any other command", () => {
    ws = copyFixture();
    // archived/raj-patel is in the fixture.
    expect(() => resolvePerson(ws.workspace, "Raj Patel")).toThrow(PersonNotTrackedError);
    expect(() => resolvePerson(ws.workspace, "id:raj-patel")).toThrow(PersonNotTrackedError);
    expect(() => addNote(ws.workspace, "Raj Patel", { tag: "mentorship", date: "2026-02-20", text: "x" })).toThrow(PersonNotTrackedError);
    expect(resolvePerson(ws.workspace, "Raj Patel", { includeArchived: true }).id).toBe("raj-patel");
    expect(resolvePerson(ws.workspace, "id:archived/raj-patel", { includeArchived: true }).archived).toBe(true);
  });
});
