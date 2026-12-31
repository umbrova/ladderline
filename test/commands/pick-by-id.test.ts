import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readdirSync } from "node:fs";
import { trackPerson } from "../../src/core/people.js";
import { copyFixture, LADDER, type TempWorkspace } from "../helpers/workspaces.js";

vi.mock("../../src/commands/prompt.js", () => ({ ask: async () => "", confirm: async () => true, confirmByTyping: async () => false }));
const { runCase } = await import("../../src/commands/case.js");
const { runNotagList } = await import("../../src/commands/notag.js");
const { runExport } = await import("../../src/commands/export.js");
const { runNote } = await import("../../src/commands/note.js");
const { runNoteDelete } = await import("../../src/commands/note-delete.js");
const { runUntrack } = await import("../../src/commands/untrack.js");

let ws: TempWorkspace;
let originalCwd: string;
let output: string[];

beforeEach(() => {
  originalCwd = process.cwd();
  ws = copyFixture();
  process.chdir(ws.dir);
  trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile" });
  output = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void output.push(args.join(" ")));
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  process.exitCode = undefined;
  ws.cleanup();
});

describe('"Pick one by ID" shows the form for the command being run', () => {
  const cases: Array<[string, () => unknown, string]> = [
    ["untrack", () => runUntrack("Priya", {}), 'ladderline untrack "id:priya-mobile"'],
    ["untrack --purge", () => runUntrack("Priya", { purge: true }), 'ladderline untrack "id:priya-mobile" --purge'],
    ["case", () => runCase("Priya", { cycle: "2026-Q1", format: "docx" }), 'ladderline case "id:priya-mobile" --cycle "2026-Q1"'],
    ["case with options", () => runCase("Priya", { cycle: "2026-Q1", format: "md", prompt: true }), 'ladderline case "id:priya-mobile" --cycle "2026-Q1" --format md --prompt'],
    ["note", () => runNote("Priya", "x", { notag: true }), '--person "id:priya-mobile"'],
    ["note-delete", () => runNoteDelete("Priya", { date: "2026-02-14" }), '--person "id:priya-mobile"'],
    ["notag list", () => runNotagList({ person: "Priya" }), '--person "id:priya-mobile"'],
    ["export", () => runExport({ person: "Priya" }), '--person "id:priya-mobile"'],
  ];
  it.each(cases)("%s", async (_label, run, form) => {
    const before = readdirSync(ws.workspace);
    await run();
    expect(process.exitCode).toBe(1);
    const hint = output.join("\n").split("\n").find((l) => l.includes("Pick one by ID"));
    expect(hint?.trim()).toBe(`Pick one by ID, for example: ${form}`);
    expect(readdirSync(ws.workspace)).toEqual(before);
  });
});
