import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { existsSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { trackPerson, archivePerson, purgePerson, planPurge, listTrackedPeople } from "../../src/core/people.js";
import { addNote } from "../../src/core/notes.js";
import { AmbiguousPersonError } from "../../src/core/errors.js";
import { copyFixture, freshWorkspace, LADDER, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

const prompts = vi.hoisted(() => ({ answers: [] as string[], questions: [] as string[] }));
vi.mock("../../src/commands/prompt.js", () => ({
  confirm: async (q: string) => {
    prompts.questions.push(q);
    return /^y/i.test(prompts.answers.shift() ?? "");
  },
  confirmByTyping: async (q: string, required: string) => {
    prompts.questions.push(q);
    return (prompts.answers.shift() ?? "") === required;
  },
}));
const { runUntrack } = await import("../../src/commands/untrack.js");

let ws: TempWorkspace;
let originalCwd: string;
let output: string[];

beforeEach(() => {
  originalCwd = process.cwd();
  prompts.answers = [];
  prompts.questions = [];
  output = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void output.push(args.join(" ")));
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  process.exitCode = undefined;
  ws?.cleanup();
});

describe("5. purge shows what it will delete, and archiving never overwrites", () => {
  it("plans a purge with the ID and number of notes, confirmed by typing the name", () => {
    ws = copyFixture();
    const plan = planPurge(ws.workspace, "Sarah Chen");
    expect(plan).toMatchObject({ id: "sarah-chen", name: "Sarah Chen", noteCount: 2, archived: false, confirmText: "Sarah Chen" });
  });

  it("asks for the ID instead when the name is shared", () => {
    ws = copyFixture();
    trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile" });
    expect(planPurge(ws.workspace, "id:priya-mobile").confirmText).toBe("priya-mobile");
    expect(planPurge(ws.workspace, "id:priya").confirmText).toBe("priya");
  });

  it("asks for the ID when the name is shared with an archived person", () => {
    ws = copyFixture();
    trackPerson(ws.workspace, "Raj Patel", { ladder: LADDER, as: "report" }); // gets raj-patel-2
    expect(() => planPurge(ws.workspace, "Raj Patel")).toThrow(AmbiguousPersonError);
    expect(planPurge(ws.workspace, "id:raj-patel-2").confirmText).toBe("raj-patel-2");
    expect(planPurge(ws.workspace, "id:archived/raj-patel")).toMatchObject({ archived: true, noteCount: 1, confirmText: "archived/raj-patel" });
  });

  it("purges an archived person by name", () => {
    ws = copyFixture();
    purgePerson(ws.workspace, "Raj Patel");
    expect(existsSync(join(ws.workspace, "archived", "raj-patel"))).toBe(false);
    expect(existsSync(join(ws.workspace, "archived", "person.yaml"))).toBe(true); // 0.1.x leftover untouched
  });

  it("archives into <id>-2 when that ID is already archived, keeping both", () => {
    ws = freshWorkspace();
    trackPerson(ws.workspace, "Sam Lee", { ladder: NEW_LADDER, as: "report" });
    addNote(ws.workspace, "Sam Lee", { tag: "reliability", date: "2026-02-10", text: "first Sam" });
    expect(archivePerson(ws.workspace, "Sam Lee")).toBe("sam-lee");

    // A new Sam Lee gets sam-lee-2 (archived IDs are never reused), so make a
    // same-ID clash by hand: an active sam-lee folder while archived/sam-lee exists.
    trackPerson(ws.workspace, "Sam Lee", { ladder: NEW_LADDER, as: "report", id: "sam-lee-active" });
    const renamed = join(ws.workspace, "sam-lee");
    renameSync(join(ws.workspace, "sam-lee-active"), renamed);
    addNote(ws.workspace, "id:sam-lee", { tag: "mentorship", date: "2026-02-11", text: "second Sam" });

    expect(archivePerson(ws.workspace, "id:sam-lee")).toBe("sam-lee-2");
    expect(readdirSync(join(ws.workspace, "archived")).sort()).toEqual(["sam-lee", "sam-lee-2"]);
    expect(readFileSync(join(ws.workspace, "archived", "sam-lee", "2026-02-10-reliability.md"), "utf8")).toContain("first Sam");
    expect(readFileSync(join(ws.workspace, "archived", "sam-lee-2", "2026-02-11-mentorship.md"), "utf8")).toContain("second Sam");
    expect(listTrackedPeople(ws.workspace)).toEqual([]);
  });

  it("untrack --purge shows the ID and note count, then asks for the ID if the name is shared", async () => {
    ws = copyFixture();
    trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile" });
    process.chdir(ws.dir);

    prompts.answers = ["Priya"]; // typing the shared name isn't enough
    await runUntrack("id:priya", { purge: true });
    expect(existsSync(join(ws.workspace, "priya"))).toBe(true);

    prompts.answers = ["priya"];
    await runUntrack("id:priya", { purge: true });
    expect(existsSync(join(ws.workspace, "priya"))).toBe(false);
    expect(existsSync(join(ws.workspace, "priya-mobile"))).toBe(true);

    const shown = output.join("\n") + "\n" + prompts.questions.join("\n");
    expect(shown).toMatch(/ID: priya\b/);
    expect(shown).toMatch(/1 note/);
    expect(prompts.questions[0]).toMatch(/Type the ID "priya"/);
  });

  it("untrack --purge still asks for the name when it isn't shared", async () => {
    ws = copyFixture();
    process.chdir(ws.dir);
    prompts.answers = ["Sarah Chen"];
    await runUntrack("sarah chen", { purge: true });
    expect(existsSync(join(ws.workspace, "sarah-chen"))).toBe(false);
    expect(prompts.questions[0]).toMatch(/Type "Sarah Chen"/);
    expect(output.join("\n")).toMatch(/ID: sarah-chen.*2 notes/s);
  });
});
