import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { runNote } from "../../src/commands/note.js";
import { trackPerson } from "../../src/core/people.js";
import { captureOutput } from "../helpers/console.js";
import { freshWorkspace, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const TSX = import.meta.resolve("tsx");

let ws: TempWorkspace;
let originalCwd: string;
beforeEach(() => {
  originalCwd = process.cwd();
  ws = freshWorkspace();
  process.chdir(ws.dir);
});
afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  process.exitCode = undefined;
  ws.cleanup();
});

const track = (...names: string[]) => names.forEach((n) => trackPerson(ws.workspace, n, { ladder: NEW_LADDER, as: "report" }));
const reminder = (text: string) => text.split("\n").filter((l) => l.includes("gaps in their evidence"));

describe('10. the "gaps in their evidence" reminder', () => {
  it("comes after note, on one line, with at most 3 names", async () => {
    track("Ana", "Ben", "Chloe", "Dev", "Eve");
    const output = captureOutput();
    await runNote("Ana", "x", { tag: "mentorship" });
    const lines = output.text().split("\n");
    expect(lines[0]).toContain("Note saved");
    expect(reminder(output.text())).toHaveLength(1);
    expect(reminder(output.text())[0]).toMatch(/5 people have gaps in their evidence.*: Ana, Ben, Chloe and 2 more$/);
  });

  it("names everyone when there are 3 or fewer, and stays on one line whatever the names contain", async () => {
    track("Ana", "Ben\nSmith", "Chloe");
    const output = captureOutput();
    await runNote("Ana", "x", { tag: "mentorship" });
    expect(reminder(output.text())[0]).toMatch(/: Ana, Ben Smith, Chloe$/);
  });

  it("isn't shown when the note wasn't saved", async () => {
    track("Ana");
    const output = captureOutput();
    await runNote("Ana", "x", { tag: "nope" });
    expect(reminder(output.text())).toEqual([]);
  });

  it("isn't shown by other commands", async () => {
    track("Ana");
    const run = (...args: string[]) =>
      promisify(execFile)(process.execPath, ["--import", TSX, CLI, ...args], { cwd: ws.dir, encoding: "utf8" });
    const results = await Promise.all([run("ladder", "list"), run("notag", "list"), run("cycle", "list")]);
    for (const { stdout, stderr } of results) expect(reminder(stdout + stderr)).toEqual([]);
  }, 60_000);
});
