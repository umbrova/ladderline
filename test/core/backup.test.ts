import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildExportZip, listWorkspaceFiles, type ExportFilters } from "../../src/core/export.js";
import { importZip } from "../../src/core/import.js";
import { archivePerson, trackPerson } from "../../src/core/people.js";
import { addNote } from "../../src/core/notes.js";
import { copyFixture, freshWorkspace, LADDER, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

// These write many files, which can be slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

let ws: TempWorkspace;
const folders: string[] = [];
afterEach(() => {
  ws?.cleanup();
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true });
});

/** Every file under a folder, as path → bytes (hex, so a difference is readable). */
function allFiles(root: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
      .sort()
      .map((path) => [path.slice(root.length + 1).replaceAll("\\", "/"), readFileSync(path).toString("hex")])
  );
}

function names(filters: ExportFilters): string[] {
  return buildExportZip(ws.workspace, filters).getEntries().map((e) => e.entryName);
}

/** A 0.1.x workspace with everything a filtered export would leave out. */
function messyWorkspace(): void {
  ws = copyFixture();
  const at = (...p: string[]) => join(ws.workspace, ...p);
  trackPerson(ws.workspace, "No Notes", { ladder: LADDER, as: "peer" });
  trackPerson(ws.workspace, "प्रिया", { ladder: LADDER, as: "report" });
  writeFileSync(at("ladders", "unused-ladder.yaml"), "ladder: Unused\r\ncompetencies: [\r\n"); // broken too
  mkdirSync(at("broken-person"));
  writeFileSync(at("broken-person", "person.yaml"), 'name: "Broken\n');
  writeFileSync(at("broken-person", "2026-02-01-x.md"), "no frontmatter\r\n");
  writeFileSync(at("sarah-chen", "attachment.bin"), Buffer.from([0, 255, 254, 13, 10, 0, 128]));
  writeFileSync(at("sarah-chen", "2026-02-20-bom.md"), "\uFEFF---\r\ndate: 2026-02-20\r\n---\r\nBOM.\r\n");
  mkdirSync(at("sarah-chen", "extra", "deep"), { recursive: true });
  writeFileSync(at("sarah-chen", "extra", "deep", "empty.txt"), "");
  writeFileSync(at(".hidden"), "hidden");
}

describe("1. an export with no filters is a complete backup", () => {
  it("restores every file byte for byte into an empty folder", () => {
    messyWorkspace();
    const target = mkdtempSync(join(tmpdir(), "ladderline-target-"));
    folders.push(target);
    const zipPath = join(ws.dir, "backup.zip");
    buildExportZip(ws.workspace, {}).writeZip(zipPath);

    const original = allFiles(ws.workspace);
    expect(Object.keys(original)).toContain("archived/raj-patel/person.yaml");
    expect(Object.keys(original)).toContain("sarah-chen/extra/deep/empty.txt");

    const result = importZip(target, zipPath, {});
    expect(result.createdFreshWorkspace).toBe(true);
    expect(allFiles(join(target, "ladderline"))).toEqual(original);
  });

  it("doesn't follow a link out of the workspace, and reports it", () => {
    ws = copyFixture();
    mkdirSync(join(ws.dir, "private"));
    writeFileSync(join(ws.dir, "private", "secret.md"), "secret");
    symlinkSync(join(ws.dir, "private"), join(ws.workspace, "linked"), "junction");
    expect(listWorkspaceFiles(ws.workspace).leftOut).toEqual(["linked"]);
    expect(names({}).filter((n) => n.includes("linked") || n.includes("secret"))).toEqual([]);
  });

  it("importing a backup back into its own workspace changes nothing", () => {
    messyWorkspace();
    const zipPath = join(ws.dir, "backup.zip");
    buildExportZip(ws.workspace, {}).writeZip(zipPath);
    const original = allFiles(ws.workspace);
    const result = importZip(ws.dir, zipPath, {});
    expect([result.imported, result.skippedConflicts]).toEqual([[], []]);
    expect(allFiles(ws.workspace)).toEqual(original);
  });
});

describe("1. filtered exports never include archived people", () => {
  it.each<[string, ExportFilters]>([
    ["--person", { person: "Sarah Chen" }],
    ["--cycle", { cycle: "2026-Q1" }],
    ["--since", { since: "2026-01-01" }],
  ])("%s", (_label, filters) => {
    ws = copyFixture();
    const entries = names(filters);
    expect(entries).toContain("ladderline/sarah-chen/person.yaml");
    expect(entries.filter((n) => n.includes("archived"))).toEqual([]);
  });

  it("an archived person can't be picked, and an empty filter is not a full export", () => {
    ws = copyFixture();
    expect(() => names({ person: "id:archived/raj-patel" })).toThrow(/isn't tracked/);
    expect(() => names({ person: "" })).toThrow();
    expect(() => names({ since: "" })).toThrow();
    expect(() => names({ cycle: "" })).toThrow();
  });

  it("someone archived after their notes were logged is left out too", () => {
    ws = freshWorkspace();
    trackPerson(ws.workspace, "Sam Lee", { ladder: NEW_LADDER, as: "report" });
    addNote(ws.workspace, "Sam Lee", { tag: "mentorship", date: "2026-02-10", text: "x" });
    trackPerson(ws.workspace, "Ana Ruiz", { ladder: NEW_LADDER, as: "report" });
    addNote(ws.workspace, "Ana Ruiz", { tag: "mentorship", date: "2026-02-10", text: "y" });
    archivePerson(ws.workspace, "Sam Lee");
    const sliced = names({ since: "2026-01-01" });
    expect(sliced).toContain("ladderline/ana-ruiz/person.yaml");
    expect(sliced.filter((n) => n.includes("sam-lee"))).toEqual([]);
    expect(names({})).toContain("ladderline/archived/sam-lee/person.yaml");
  });
});

describe("8. an export never reads a ladder from outside ladders/", () => {
  it("leaves out a ladder that person.yaml points to elsewhere", () => {
    ws = copyFixture();
    writeFileSync(join(ws.dir, "private.yaml"), "ladder: Private\ncompetencies:\n  - id: a\n    name: A\n");
    writeFileSync(join(ws.workspace, "sarah-chen", "person.yaml"), "name: Sarah Chen\nladder: ../../private.yaml\nas: report\n");
    expect(names({ person: "Sarah Chen" }).filter((n) => n.includes("private"))).toEqual([]);
  });
});
