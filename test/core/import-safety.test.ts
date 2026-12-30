import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import AdmZip from "adm-zip";
import { createWorkspace } from "../../src/core/workspace.js";
import { importZip } from "../../src/core/import.js";
import { addCycle, listCycles } from "../../src/core/cycles.js";
import { LadderlineError } from "../../src/core/errors.js";

/** Builds a zip whose entries have exactly the given names, traversal included. */
function writeZipWithEntries(zipPath: string, entries: Record<string, string>): void {
  const zip = new AdmZip();
  Object.entries(entries).forEach(([name, content], i) => {
    // addFile cleans names up, so set the raw name afterwards, like a hand-made zip
    // would have. Each placeholder is unique: adm-zip's name index ignores renames.
    zip.addFile(`placeholder-${i}`, Buffer.from(content));
    zip.getEntry(`placeholder-${i}`)!.entryName = name;
  });
  zip.writeZip(zipPath);
}

describe("import never writes outside the ladderline/ folder", () => {
  let baseDir: string;
  let targetDir: string;
  let zipPath: string;
  let marker: string;

  beforeEach(() => {
    baseDir = mkdtempSync(join(tmpdir(), "ladderline-test-"));
    targetDir = join(baseDir, "target");
    mkdirSync(targetDir);
    zipPath = join(baseDir, "evil.zip");
    marker = `ladderline-escape-${randomUUID()}`;
  });

  afterEach(() => {
    rmSync(baseDir, { recursive: true, force: true });
    rmSync(join(tmpdir(), `${marker}.txt`), { force: true });
  });

  it("refuses a '..' entry when merging into an existing workspace", () => {
    createWorkspace(targetDir);
    writeZipWithEntries(zipPath, {
      "ladderline/config.yaml": "version: 1\n",
      [`../${marker}.txt`]: "escaped",
      [`ladderline/../../../${marker}.txt`]: "escaped",
    });

    expect(() => importZip(targetDir, zipPath, {})).toThrow(LadderlineError);
    expect(existsSync(join(baseDir, `${marker}.txt`))).toBe(false);
    expect(existsSync(join(tmpdir(), `${marker}.txt`))).toBe(false);
  });

  it("refuses entries outside ladderline/ when creating a fresh workspace, and writes nothing", () => {
    writeFileSync(join(targetDir, "package.json"), "mine");
    writeZipWithEntries(zipPath, {
      "ladderline/config.yaml": "version: 1\n",
      "package.json": "overwritten by the zip",
    });

    expect(() => importZip(targetDir, zipPath, {})).toThrow(/outside the ladderline\/ folder/);
    expect(readFileSync(join(targetDir, "package.json"), "utf8")).toBe("mine");
    expect(existsSync(join(targetDir, "ladderline"))).toBe(false);
  });

  it("refuses an absolute entry name", () => {
    writeZipWithEntries(zipPath, {
      "ladderline/config.yaml": "version: 1\n",
      [`/${marker}.txt`]: "absolute",
    });
    expect(() => importZip(targetDir, zipPath, {})).toThrow(LadderlineError);
    expect(existsSync(join(targetDir, `${marker}.txt`))).toBe(false);
  });

  it("still imports a normal zip", () => {
    writeZipWithEntries(zipPath, {
      "ladderline/config.yaml": "version: 1\n",
      "ladderline/sarah-chen/person.yaml": "name: Sarah Chen\n",
    });
    const result = importZip(targetDir, zipPath, {});
    expect(result.createdFreshWorkspace).toBe(true);
    expect(existsSync(join(targetDir, "ladderline", "sarah-chen", "person.yaml"))).toBe(true);
  });
});

describe("cycle names must be usable as a single folder name", () => {
  let testDir: string;
  let workspace: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "ladderline-test-"));
    workspace = createWorkspace(testDir);
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it.each(["../../outside", "a/b", "a\\b", "..", ".", "", "   ", "Q1:2026", "Q1?"])("refuses the cycle name %j", (name) => {
    expect(() => addCycle(workspace, name, "2026-01-01", "2026-03-31")).toThrow(LadderlineError);
    expect(listCycles(workspace)).toEqual([]);
  });

  it.each(["2026-Q1", "H1 2026", "2026.Q1", "promo_spring"])("accepts the cycle name %j", (name) => {
    addCycle(workspace, name, "2026-01-01", "2026-03-31");
    expect(listCycles(workspace).map((c) => c.name)).toEqual([name]);
  });
});
