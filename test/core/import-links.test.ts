import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { importZip } from "../../src/core/import.js";
import { LadderlineError } from "../../src/core/errors.js";
import { freshWorkspace, type TempWorkspace } from "../helpers/workspaces.js";

/** Windows only lets some accounts make links to files. Links to folders (junctions) always work. */
const canLinkFiles = (() => {
  const dir = mkdtempSync(join(tmpdir(), "ladderline-test-"));
  try {
    symlinkSync(join(dir, "a"), join(dir, "b"), "file");
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
})();

let ws: TempWorkspace;
let outside: string;
let zipPath: string;
beforeEach(() => {
  ws = freshWorkspace();
  outside = mkdtempSync(join(tmpdir(), "ladderline-outside-"));
  zipPath = join(ws.dir, "in.zip");
});
afterEach(() => {
  ws.cleanup();
  rmSync(outside, { recursive: true, force: true });
});

function writeZip(files: Record<string, string>): void {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(files)) zip.addFile(`ladderline/${name}`, Buffer.from(content));
  zip.writeZip(zipPath);
}

/** Refused with and without --force, naming the link, with nothing written on either side. */
function refused(link: string, target = ws.dir): void {
  const before = readdirSync(ws.dir, { recursive: true }).sort();
  const outsideBefore = readdirSync(outside, { recursive: true }).sort();
  for (const force of [false, true]) {
    let error: unknown;
    try {
      importZip(target, zipPath, { force });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(LadderlineError);
    expect((error as Error).message).toContain(`"${link}"`);
    expect((error as Error).message).toMatch(/link/);
  }
  expect(readdirSync(ws.dir, { recursive: true }).sort()).toEqual(before);
  expect(readdirSync(outside, { recursive: true }).sort()).toEqual(outsideBefore);
}

const linkFolder = (path: string, target = outside) => symlinkSync(target, join(ws.workspace, path), "junction");

describe("import never writes through a link in the workspace", () => {
  it("a person's folder that is a link", () => {
    linkFolder("priya");
    writeZip({ "aaa/first.md": "x", "priya/note.md": "from the zip" });
    refused("ladderline/priya");
  });

  it("a link further down", () => {
    mkdirSync(join(ws.workspace, "priya"));
    linkFolder("priya/files");
    writeZip({ "aaa/first.md": "x", "priya/files/deep/note.md": "from the zip" });
    refused("ladderline/priya/files");
  });

  it("archived/ that is a link", () => {
    linkFolder("archived");
    writeZip({ "archived/priya/note.md": "from the zip" });
    refused("ladderline/archived");
  });

  it("ladders/ that is a link, even if the zip has no ladders", () => {
    renameSync(join(ws.workspace, "ladders"), join(ws.dir, "moved"));
    linkFolder("ladders");
    writeZip({ "aaa/first.md": "x" });
    refused("ladderline/ladders");
  });

  it("a link whose target is gone", () => {
    linkFolder("priya", join(outside, "gone"));
    writeZip({ "priya/note.md": "from the zip" });
    refused("ladderline/priya");
  });

  it("a link where the zip has a file", () => {
    mkdirSync(join(ws.workspace, "priya"));
    linkFolder("priya/note.md");
    writeZip({ "priya/note.md": "from the zip" });
    refused("ladderline/priya/note.md");
  });

  it("a ladderline/ link to a folder that isn't a workspace", () => {
    const target = join(ws.dir, "new");
    mkdirSync(target);
    symlinkSync(outside, join(target, "ladderline"), "junction");
    writeZip({ "config.yaml": "version: 1\n" });
    refused("ladderline", target);
  });

  it.skipIf(!canLinkFiles)("a file that is a link, whether or not its target exists", () => {
    writeFileSync(join(outside, "secret.txt"), "mine");
    mkdirSync(join(ws.workspace, "priya"));
    symlinkSync(join(outside, "secret.txt"), join(ws.workspace, "priya", "a.md"), "file");
    writeZip({ "priya/a.md": "from the zip" });
    refused("ladderline/priya/a.md");
    expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("mine");

    symlinkSync(join(outside, "gone.txt"), join(ws.workspace, "priya", "b.md"), "file");
    writeZip({ "priya/b.md": "from the zip" });
    refused("ladderline/priya/b.md");
  });

  it("a file that is a hard link isn't overwritten with --force", () => {
    writeFileSync(join(outside, "mine.txt"), "mine");
    mkdirSync(join(ws.workspace, "priya"));
    linkSync(join(outside, "mine.txt"), join(ws.workspace, "priya", "a.md"));
    writeZip({ "aaa/first.md": "x", "priya/a.md": "from the zip" });
    expect(() => importZip(ws.dir, zipPath, { force: true })).toThrow(/"ladderline\/priya\/a\.md".*link/);
    expect(readFileSync(join(outside, "mine.txt"), "utf8")).toBe("mine");
    expect(existsSync(join(ws.workspace, "aaa"))).toBe(false);
    // Without --force the file is only skipped, like any other that differs.
    expect(importZip(ws.dir, zipPath, {}).skippedConflicts).toEqual(["ladderline/priya/a.md"]);
  });
});

describe("import still works", () => {
  it("when the zip doesn't touch the link", () => {
    linkFolder("priya");
    writeZip({ "sarah/note.md": "from the zip" });
    importZip(ws.dir, zipPath, {});
    expect(existsSync(join(ws.workspace, "sarah", "note.md"))).toBe(true);
    expect(readdirSync(outside)).toEqual([]);
  });

  it("when ladderline/ itself is a link to a workspace kept somewhere else", () => {
    const target = join(ws.dir, "elsewhere");
    mkdirSync(target);
    symlinkSync(ws.workspace, join(target, "ladderline"), "junction");
    writeZip({ "sarah/note.md": "from the zip" });
    importZip(target, zipPath, {});
    expect(existsSync(join(ws.workspace, "sarah", "note.md"))).toBe(true);
  });
});
