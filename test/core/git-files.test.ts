import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { runExport } from "../../src/commands/export.js";
import { runImport } from "../../src/commands/import.js";
import { setUpCommand, type CommandSetup } from "../helpers/command.js";

vi.setConfig({ testTimeout: 30_000 });

let ws: CommandSetup;
let target: string;
beforeEach(() => {
  ws = setUpCommand("0.1.x");
  target = mkdtempSync(join(tmpdir(), "ladderline-target-"));
});
afterEach(() => {
  ws.cleanup();
  rmSync(target, { recursive: true, force: true });
});

const files = (root: string) => readdirSync(root, { recursive: true }).map((f) => String(f).replaceAll("\\", "/"));

/** A zip whose entries have exactly these names (addFile would tidy them up). */
function writeZip(entries: Record<string, string>): string {
  const zip = new AdmZip();
  Object.entries({ "ladderline/config.yaml": "version: 1\n", ...entries }).forEach(([name, content], i) => {
    zip.addFile(`placeholder-${i}`, Buffer.from(content));
    zip.getEntry(`placeholder-${i}`)!.entryName = name;
  });
  const path = join(ws.dir, "in.zip");
  zip.writeZip(path);
  return path;
}

describe("1. a full export skips git's own files", () => {
  it("a .git folder or file, at any depth and in any letter case, and says so", async () => {
    mkdirSync(join(ws.workspace, ".git", "hooks"), { recursive: true });
    writeFileSync(join(ws.workspace, ".git", "hooks", "pre-commit"), "echo hook");
    mkdirSync(join(ws.workspace, "sarah-chen", "deep", ".GIT"), { recursive: true });
    writeFileSync(join(ws.workspace, "sarah-chen", "deep", ".GIT", "config"), "x");
    writeFileSync(join(ws.workspace, "priya", ".Git"), "gitdir: ../elsewhere");
    writeFileSync(join(ws.workspace, ".gitignore"), "keep me");

    await runExport({});
    const names = new AdmZip(join(ws.dir, "ladderline-export.zip")).getEntries().map((e) => e.entryName);
    expect(names.filter((n) => /\.git(\/|$)/i.test(n))).toEqual([]);
    expect(names).toContain("ladderline/.gitignore");
    const line = ws.output.text().split("\n").find((l) => l.includes("Git"));
    for (const path of [".git", "sarah-chen/deep/.GIT", "priya/.Git"]) expect(ws.output.text()).toContain(path);
    expect(line).toBeDefined();
  });

  it("says nothing about git when there is none", async () => {
    await runExport({});
    expect(ws.output.text()).not.toMatch(/git/i);
  });
});

describe("1. import skips git's own files, so a zip can't bring in hooks", () => {
  const HOSTILE = {
    "ladderline/.git/hooks/pre-commit": "evil",
    "ladderline/.GIT/config": "evil",
    "ladderline/sarah/.git": "gitdir: /evil",
    "ladderline/sarah/deep/.Git/hooks/post-checkout": "evil",
    "ladderline/x/../.git/hooks/update": "evil",
    // Other spellings of .git that Windows and macOS file systems treat as the same folder.
    "ladderline/GIT~1/hooks/pre-push": "evil",
    "ladderline/.git./hooks/a": "evil",
    "ladderline/.git /hooks/b": "evil",
    "ladderline/.git::$INDEX_ALLOCATION/hooks/c": "evil",
    "ladderline/.g\u200cit/hooks/d": "evil",
  };

  it("into a new workspace", () => {
    const zip = writeZip({ ...HOSTILE, "ladderline/sarah/person.yaml": "name: Sarah\nladder: a.yaml\nas: report\n", "ladderline/.gitignore": "ok" });
    process.chdir(target);
    runImport(zip, {});
    expect(files(join(target, "ladderline")).filter((f) => !f.includes("ladders")).sort()).toEqual([".gitignore", "config.yaml", "sarah", "sarah/person.yaml"]);
    expect(ws.output.text()).toMatch(/Skipped.*Git/);
    expect(ws.output.text()).toContain("ladderline/.git");
  });

  it("into an existing workspace with its own .git, even with --force", () => {
    mkdirSync(join(ws.workspace, ".git", "hooks"), { recursive: true });
    writeFileSync(join(ws.workspace, ".git", "config"), "mine");
    runImport(writeZip(HOSTILE), { force: true });
    expect(readFileSync(join(ws.workspace, ".git", "config"), "utf8")).toBe("mine");
    expect(readdirSync(join(ws.workspace, ".git", "hooks"))).toEqual([]);
    expect(existsSync(join(ws.workspace, "sarah"))).toBe(false);
    expect(process.exitCode).toBeUndefined();
  });

  it("but still refuses a zip that reaches outside ladderline/", () => {
    process.chdir(target);
    runImport(writeZip({ "ladderline/../.git/hooks/pre-commit": "evil" }), {});
    expect(process.exitCode).toBe(1);
    expect(readdirSync(target)).toEqual([]);
  });
});
