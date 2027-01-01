import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { trackPerson } from "../../src/core/people.js";
import { addNote } from "../../src/core/notes.js";
import { runCase } from "../../src/commands/case.js";
import { runNotagList } from "../../src/commands/notag.js";
import { runExport } from "../../src/commands/export.js";
import { copyFixture, LADDER, type TempWorkspace } from "../helpers/workspaces.js";

let ws: TempWorkspace;
let originalCwd: string;
let output: string[];

beforeEach(() => {
  originalCwd = process.cwd();
  ws = copyFixture();
  process.chdir(ws.dir);
  output = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void output.push(args.join(" ")));
  }
  writeFileSync(
    join(ws.workspace, "sarah-chen", "2026-02-16-typo.md"),
    "---\nperson: sarah-chen\ndate: '2026-02-16'\ntag: technica-direction\ncycle: 2026-Q1\n---\nTypo.\n"
  );
  writeFileSync(join(ws.workspace, "sarah-chen", "2026-02-17-plain.md"), "No frontmatter.\n");
});

afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  process.exitCode = undefined;
  ws.cleanup();
});

const printed = () => output.join("\n");

describe("9. bad notes are reported by case and notag list", () => {
  it("case prints a warning for each bad file and still writes the case", async () => {
    await runCase("Sarah Chen", { cycle: "2026-Q1", format: "md" });
    expect(printed()).toMatch(/⚠.*sarah-chen\/2026-02-16-typo\.md.*technica-direction/);
    expect(printed()).toMatch(/Did you mean: technical-direction\?/);
    expect(printed()).toMatch(/⚠.*sarah-chen\/2026-02-17-plain\.md/);
    expect(existsSync(join(ws.dir, "cases", "2026-Q1", "sarah-chen.md"))).toBe(true);
  });

  it("case --all prints the warnings too, and the case file uses the folder ID", async () => {
    await runCase("", { cycle: "2026-Q1", format: "md", all: true });
    expect(printed()).toMatch(/sarah-chen\/2026-02-16-typo\.md/);
    expect(readdirSync(join(ws.dir, "cases", "2026-Q1")).sort()).toEqual([
      "john-o-neil.md",
      "jos.md",
      "priya.md",
      "sarah-chen.md",
    ]);
  });

  it("notag list prints the warnings next to the notag entries", async () => {
    await runNotagList({});
    expect(printed()).toMatch(/Ran the incident review/);
    expect(printed()).toMatch(/sarah-chen\/2026-02-17-plain\.md/);
    await runNotagList({ person: "José" });
    expect(process.exitCode).toBeUndefined();
  });
});

describe("4. an unknown person is an error in notag list and export too", () => {
  it("notag list --person with an unknown name fails with a suggestion", async () => {
    await runNotagList({ person: "Sara Chen" });
    expect(process.exitCode).toBe(1);
    expect(printed()).toMatch(/"Sara Chen" isn't tracked/);
    expect(printed()).toMatch(/Did you mean: Sarah Chen/);
  });

  it("export --person with an unknown name fails and writes no zip", async () => {
    await runExport({ person: "Nobody" });
    expect(process.exitCode).toBe(1);
    expect(readdirSync(ws.dir).filter((f) => f.endsWith(".zip"))).toEqual([]);
  });

  it("export and case name files after the folder ID, not the typed name", async () => {
    trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile" });
    addNote(ws.workspace, "id:priya-mobile", { tag: "mentorship", date: "2026-02-18", text: "Mobile Priya." });
    await runExport({ person: "id:priya-mobile" });
    expect(readdirSync(ws.dir).filter((f) => f.endsWith(".zip"))).toEqual(["ladderline-export-priya-mobile.zip"]);
    await runCase("id:priya-mobile", { cycle: "2026-Q1", format: "md" });
    expect(existsSync(join(ws.dir, "cases", "2026-Q1", "priya-mobile.md"))).toBe(true);
  });

  it("an ambiguous person changes nothing and lists both", async () => {
    trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile" });
    await runExport({ person: "Priya" });
    expect(process.exitCode).toBe(1);
    expect(printed()).toMatch(/ID: priya\b/);
    expect(printed()).toMatch(/ID: priya-mobile/);
    expect(readdirSync(ws.dir).filter((f) => f.endsWith(".zip"))).toEqual([]);
  });
});
