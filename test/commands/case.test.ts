import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runCase } from "../../src/commands/case.js";
import { addNote } from "../../src/core/notes.js";
import { captureOutput } from "../helpers/console.js";
import { copyFixture, type TempWorkspace } from "../helpers/workspaces.js";

// These write many files, which can be slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

let ws: TempWorkspace;
let originalCwd: string;
let output: ReturnType<typeof captureOutput>;

beforeEach(() => {
  originalCwd = process.cwd();
  ws = copyFixture();
  process.chdir(ws.dir);
  output = captureOutput();
});

afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  process.exitCode = undefined;
  ws.cleanup();
});

describe("5. cases are saved beside the ladderline/ folder", () => {
  it.each(["some/sub/folder", "ladderline", "ladderline/sarah-chen"])("when run from %s", async (sub) => {
    const cwd = join(ws.dir, sub);
    mkdirSync(cwd, { recursive: true });
    process.chdir(cwd);
    await runCase("Sarah Chen", { cycle: "2026-Q1", format: "md" });
    await runCase("", { cycle: "2026-Q1", format: "md", all: true });
    expect(existsSync(join(ws.dir, "cases", "2026-Q1", "sarah-chen.md"))).toBe(true);
    expect(existsSync(join(ws.dir, "cases", "2026-Q1", "priya.md"))).toBe(true);
    expect(existsSync(join(cwd, "cases"))).toBe(false);
  });
});

describe("7. the terminal says how many untagged notes were left out", () => {
  it("with how to tag them, and the case file doesn't mention it", async () => {
    await runCase("Sarah Chen", { cycle: "2026-Q1", format: "md", prompt: true });
    expect(output.text()).toMatch(/1 untagged note from 2026-Q1 isn't in Sarah Chen's case/);
    expect(output.text()).toContain("sarah-chen/2026-02-12-notag.md");
    expect(output.text()).toMatch(/tag: technical-execution/);
    for (const file of ["sarah-chen.md", "sarah-chen.prompt.txt"]) {
      expect(readFileSync(join(ws.dir, "cases", "2026-Q1", file), "utf8")).not.toMatch(/untagged|notag/i);
    }
  });

  it("for --all, and when someone has only untagged notes", async () => {
    addNote(ws.workspace, "Priya", { notag: true, date: "2026-02-20", text: "x" });
    await runCase("", { cycle: "2026-Q1", format: "md", all: true });
    expect(output.text()).toMatch(/from 2026-Q1 isn't in Sarah Chen's case/);
    expect(output.text()).toMatch(/from 2026-Q1 isn't in Priya's case/);
  });

  it("names at most 5 files", async () => {
    for (let i = 0; i < 6; i++) addNote(ws.workspace, "Sarah Chen", { notag: true, date: `2026-03-0${i + 1}`, text: "x" });
    await runCase("Sarah Chen", { cycle: "2026-Q1", format: "md" });
    expect(output.text()).toMatch(/7 untagged notes from 2026-Q1 aren't in Sarah Chen's case/);
    expect(output.text()).toMatch(/and 2 more/);
  });

  it("says nothing when there are none", async () => {
    await runCase("José", { cycle: "2026-Q1", format: "md" });
    expect(output.text()).not.toMatch(/untagged/);
  });
});
