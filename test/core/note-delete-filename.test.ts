import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkspace } from "../../src/core/workspace.js";
import { trackPerson } from "../../src/core/people.js";
import { addNote, deleteNote } from "../../src/core/notes.js";
import { LadderlineError } from "../../src/core/errors.js";

describe("deleteNote --filename only accepts a note directly inside the person's folder", () => {
  let testDir: string;
  let workspace: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "ladderline-test-"));
    workspace = createWorkspace(testDir);
    trackPerson(workspace, "Sarah Chen", { ladder: "engineering-ladder.yaml", as: "report" });
    trackPerson(workspace, "John Doe", { ladder: "engineering-ladder.yaml", as: "report" });
    addNote(workspace, "Sarah Chen", { tag: "reliability", date: "2026-02-10", text: "keep me" });
    addNote(workspace, "John Doe", { tag: "reliability", date: "2026-02-10", text: "keep me too" });
    // Files outside Sarah's folder that the unfixed code could reach.
    writeFileSync(join(workspace, "victim.md"), "outside the person folder");
    writeFileSync(join(testDir, "victim.md"), "outside the workspace");
    mkdirSync(join(workspace, "sarah-chen", "sub"));
    writeFileSync(join(workspace, "sarah-chen", "sub", "nested.md"), "nested");
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it.each([
    ["../victim.md", ["victim.md"]],
    ["../../victim.md", ["..", "victim.md"]],
    ["../john-doe/2026-02-10-reliability.md", ["john-doe", "2026-02-10-reliability.md"]],
    ["..\\victim.md", ["victim.md"]],
    ["sub/nested.md", ["sarah-chen", "sub", "nested.md"]],
    ["person.yaml", ["sarah-chen", "person.yaml"]],
  ])("refuses --filename %j and deletes nothing", (filename, targetFromWorkspace) => {
    const target = join(workspace, ...targetFromWorkspace);
    expect(() => deleteNote(workspace, "Sarah Chen", { date: "2026-02-10", filename })).toThrow(LadderlineError);
    expect(existsSync(target)).toBe(true);
    expect(existsSync(join(workspace, "sarah-chen", "2026-02-10-reliability.md"))).toBe(true);
  });

  it("still deletes a real note by exact filename", () => {
    const path = deleteNote(workspace, "Sarah Chen", { date: "2026-02-10", filename: "2026-02-10-reliability.md" });
    expect(existsSync(path)).toBe(false);
    expect(existsSync(join(workspace, "john-doe", "2026-02-10-reliability.md"))).toBe(true);
  });
});
