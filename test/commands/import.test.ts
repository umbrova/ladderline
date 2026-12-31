import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runImport } from "../../src/commands/import.js";
import { setUpCommand, type CommandSetup } from "../helpers/command.js";

const OLD_ZIP = fileURLToPath(new URL("../fixtures/export-0.1.2.zip", import.meta.url));

let ws: CommandSetup;
let empty: string;
beforeEach(() => {
  ws = setUpCommand("new");
  empty = mkdtempSync(join(tmpdir(), "ladderline-target-"));
});
afterEach(() => {
  ws.cleanup();
  rmSync(empty, { recursive: true, force: true });
});

describe("2. import uses the workspace above, like every other command", () => {
  it.each(["sub/folder", "ladderline", "ladderline/ladders"])("when run from %s", (sub) => {
    const cwd = join(ws.dir, sub);
    mkdirSync(cwd, { recursive: true });
    process.chdir(cwd);
    copyFileSync(OLD_ZIP, join(cwd, "backup.zip"));
    runImport("backup.zip", {}); // the zip's path is still relative to the current folder
    expect(existsSync(join(ws.workspace, "jos", "person.yaml"))).toBe(true);
    expect(existsSync(join(cwd, "ladderline"))).toBe(false);
    expect(ws.output.text()).toContain("Merged");
    expect(ws.output.text()).toMatch(/existing workspace: .*ladderline$/m);
  });

  it("creates a new one in the current folder only when there is none above", () => {
    process.chdir(empty);
    runImport(OLD_ZIP, {});
    expect(readdirSync(empty)).toEqual(["ladderline"]);
    expect(ws.output.text()).toContain("Created a new workspace");
  });
});
