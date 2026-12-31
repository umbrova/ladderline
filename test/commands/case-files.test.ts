import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { createWorkspace } from "../../src/core/workspace.js";
import { trackPerson } from "../../src/core/people.js";
import { addNote } from "../../src/core/notes.js";
import { addCycle } from "../../src/core/cycles.js";
import { runCase } from "../../src/commands/case.js";

// Loaded on demand by the command. Loading it here keeps a slow first load out of the test's own time limit.
beforeAll(async () => void (await import("../../src/core/case-docx.js")), 60_000);

describe("ladderline case output files", () => {
  let testDir: string;
  let workspace: string;
  let originalCwd: string;
  let output: string[];

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "ladderline-test-"));
    workspace = createWorkspace(testDir);
    trackPerson(workspace, "Sarah Chen", { ladder: "engineering-ladder.yaml", as: "report" });
    addCycle(workspace, "2026-Q1", "2026-01-01", "2026-03-31");
    addNote(workspace, "Sarah Chen", { tag: "reliability", date: "2026-02-10", text: "Owns the notifications service" });
    process.chdir(testDir);
    output = [];
    vi.spyOn(console, "log").mockImplementation((...args) => void output.push(args.join(" ")));
    vi.spyOn(console, "error").mockImplementation((...args) => void output.push(args.join(" ")));
    vi.spyOn(console, "warn").mockImplementation((...args) => void output.push(args.join(" ")));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.chdir(originalCwd);
    process.exitCode = undefined;
    rmSync(testDir, { recursive: true, force: true });
  });

  const casesDir = () => join(testDir, "cases", "2026-Q1");

  it("never overwrites an existing case or prompt file, and prints every path it writes", async () => {
    await runCase("Sarah Chen", { cycle: "2026-Q1", format: "md", prompt: true });
    const first = join(casesDir(), "sarah-chen.md");
    const firstPrompt = join(casesDir(), "sarah-chen.prompt.txt");
    writeFileSync(first, "my hand edits");
    writeFileSync(firstPrompt, "my prompt edits");

    await runCase("Sarah Chen", { cycle: "2026-Q1", format: "md", prompt: true });
    await runCase("Sarah Chen", { cycle: "2026-Q1", format: "md", prompt: true });

    expect(readFileSync(first, "utf8")).toBe("my hand edits");
    expect(readFileSync(firstPrompt, "utf8")).toBe("my prompt edits");
    expect(readdirSync(casesDir()).sort()).toEqual([
      "sarah-chen-2.md",
      "sarah-chen-2.prompt.txt",
      "sarah-chen-3.md",
      "sarah-chen-3.prompt.txt",
      "sarah-chen.md",
      "sarah-chen.prompt.txt",
    ]);
    const printed = output.join("\n");
    expect(printed).toContain(join(casesDir(), "sarah-chen-2.md"));
    expect(printed).toContain(join(casesDir(), "sarah-chen-2.prompt.txt"));
    expect(printed).toContain(join(casesDir(), "sarah-chen-3.prompt.txt"));
  });

  it("does the same for docx and for --all", async () => {
    await runCase("Sarah Chen", { cycle: "2026-Q1", format: "docx" });
    writeFileSync(join(casesDir(), "sarah-chen.docx"), "edited");
    await runCase("", { cycle: "2026-Q1", format: "docx", all: true });

    expect(readFileSync(join(casesDir(), "sarah-chen.docx"), "utf8")).toBe("edited");
    expect(existsSync(join(casesDir(), "sarah-chen-2.docx"))).toBe(true);
    expect(output.join("\n")).toContain(join(casesDir(), "sarah-chen-2.docx"));
  });

  it("keeps a case and its prompt paired on the same number", async () => {
    await runCase("Sarah Chen", { cycle: "2026-Q1", format: "md" });
    // sarah-chen.md exists but no prompt yet: the next pair must both be -2.
    await runCase("Sarah Chen", { cycle: "2026-Q1", format: "md", prompt: true });
    expect(existsSync(join(casesDir(), "sarah-chen-2.md"))).toBe(true);
    expect(existsSync(join(casesDir(), "sarah-chen-2.prompt.txt"))).toBe(true);
    expect(existsSync(join(casesDir(), "sarah-chen.prompt.txt"))).toBe(false);
  });

  it("refuses a cycle name that would put the case folder outside cases/", async () => {
    // A hand-edited or imported cycles.yaml can contain any name.
    const marker = `ladderline-escape-${randomUUID()}`;
    writeFileSync(
      join(workspace, "cycles.yaml"),
      `cycles:\n  - name: ../../${marker}\n    start: "2026-01-01"\n    end: "2026-03-31"\n`
    );
    addNote(workspace, "Sarah Chen", { tag: "reliability", date: "2026-02-11", text: "in the odd cycle" });
    // Where the unfixed code would write: two levels above cases/.
    const escapedDir = join(dirname(testDir), marker);
    try {
      await runCase("Sarah Chen", { cycle: `../../${marker}`, format: "md" });
      await runCase("", { cycle: `../../${marker}`, format: "md", all: true });
      expect(existsSync(escapedDir)).toBe(false);
      expect(process.exitCode).toBe(1);
      expect(output.join("\n")).toMatch(/can't be used as a folder name/);
    } finally {
      rmSync(escapedDir, { recursive: true, force: true });
    }
  });
});
