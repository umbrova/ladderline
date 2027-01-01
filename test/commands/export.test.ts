import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runExport } from "../../src/commands/export.js";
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

const zips = () => readdirSync(ws.dir).filter((f) => f.endsWith(".zip")).sort();

describe("2. export never overwrites a zip", () => {
  it("uses -2, then -3, and prints each path", async () => {
    writeFileSync(join(ws.dir, "ladderline-export.zip"), "an older backup");
    await runExport({});
    await runExport({});
    expect(zips()).toEqual(["ladderline-export-2.zip", "ladderline-export-3.zip", "ladderline-export.zip"]);
    expect(readFileSync(join(ws.dir, "ladderline-export.zip"), "utf8")).toBe("an older backup");
    expect(output.text()).toContain(join(process.cwd(), "ladderline-export-2.zip"));
    expect(output.text()).toContain(join(process.cwd(), "ladderline-export-3.zip"));
  });

  it("does the same for a filtered export", async () => {
    await runExport({ person: "Sarah Chen" });
    await runExport({ person: "Sarah Chen" });
    expect(zips()).toEqual(["ladderline-export-sarah-chen-2.zip", "ladderline-export-sarah-chen.zip"]);
  });
});

describe("2. export refuses an invalid --since date", () => {
  it.each(["2026-02-30", "last week", "2026-2-1", "", "../../x"])("%j", async (since) => {
    await runExport({ since });
    expect(process.exitCode).toBe(1);
    expect(output.text()).toMatch(/isn't a valid --since date/);
    expect(zips()).toEqual([]);
  });
});

describe("export says what is and isn't in the zip", () => {
  it("a broken person.yaml is included in a full export, and left out of a filtered one", async () => {
    writeFileSync(join(ws.workspace, "sarah-chen", "person.yaml"), "name: Sarah Chen\n");
    await runExport({});
    expect(output.text()).toMatch(/sarah-chen\/person\.yaml is missing "ladder", "as".*in the zip as it is/);
    expect(output.text()).not.toMatch(/left out/);
    output.clear();
    await runExport({ since: "2026-01-01" });
    expect(output.text()).toMatch(/sarah-chen\/person\.yaml is missing.*left out/);
  });

  it("a cycle name that isn't a folder name can't write the zip somewhere else", async () => {
    mkdirSync(join(ws.dir, "ladderline-export-x"));
    await runExport({ cycle: "x/../../escaped" });
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(ws.dir, "escaped.zip"))).toBe(false);
  });
});
