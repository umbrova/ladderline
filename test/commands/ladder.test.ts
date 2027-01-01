import { describe, it, expect, afterEach } from "vitest";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runLadderAdd, runLadderList, runLadderRemove } from "../../src/commands/ladder.js";
import { trackPerson } from "../../src/core/people.js";
import { setUpCommand, type CommandSetup } from "../helpers/command.js";
import { LADDER } from "../helpers/workspaces.js";

let ws: CommandSetup;
afterEach(() => ws.cleanup());

const REAL_LADDER = 'ladder: "Ours"\ncompetencies:\n  - id: a\n    name: "A"\n';

describe("ladder add", () => {
  it("says so when the file doesn't exist", () => {
    ws = setUpCommand("new");
    runLadderAdd("missing.yaml");
    expect(ws.output.text()).toContain(`There's no file at "missing.yaml"`);
    expect(ws.output.text()).not.toMatch(/ENOENT/);
    expect(process.exitCode).toBe(1);
  });

  it("says so when it's a folder", () => {
    ws = setUpCommand("new");
    mkdirSync(join(ws.dir, "folder.yaml"));
    runLadderAdd("folder.yaml");
    expect(ws.output.text()).toContain(`"folder.yaml" is a folder`);
    expect(ws.output.text()).not.toMatch(/EISDIR|EPERM|EACCES/);
    expect(process.exitCode).toBe(1);
  });
});

describe("ladder list", () => {
  it("leaves out a person.yaml that 0.1.x left in ladders/", () => {
    ws = setUpCommand("0.1.x");
    expect(existsSync(join(ws.workspace, "ladders", "person.yaml"))).toBe(true);
    runLadderList();
    expect(ws.output.text()).toContain(`  - ${LADDER}`);
    expect(ws.output.text()).not.toContain("person.yaml");
  });

  it("doesn't count that file as a ladder anywhere else, or remove it", () => {
    ws = setUpCommand("0.1.x");
    const path = join(ws.workspace, "ladders", "person.yaml");
    const before = readFileSync(path, "utf8");
    runLadderRemove("person.yaml", { force: true });
    expect(process.exitCode).toBe(1);
    expect(readFileSync(path, "utf8")).toBe(before);
    expect(() => trackPerson(ws.workspace, "New Person", { ladder: "person.yaml", as: "report" })).toThrow(/isn't a ladder/);
  });

  it("keeps a real ladder that happens to be called person.yaml", () => {
    ws = setUpCommand("new");
    writeFileSync(join(ws.workspace, "ladders", "person.yaml"), REAL_LADDER);
    runLadderList();
    expect(ws.output.text()).toContain("  - person.yaml");
  });

  it("shows a broken ladder as a warning, not as a ladder", () => {
    ws = setUpCommand("new");
    writeFileSync(join(ws.workspace, "ladders", "ours.yaml"), 'ladder: "Ours"\n');
    runLadderList();
    expect(ws.output.text()).not.toContain("  - ours.yaml");
    expect(ws.output.text()).toMatch(/ladders\/ours\.yaml .*competencies/);
  });

  it("says there are none when only unusable files are left", () => {
    ws = setUpCommand("new");
    rmSync(join(ws.workspace, "ladders"), { recursive: true });
    mkdirSync(join(ws.workspace, "ladders"));
    writeFileSync(join(ws.workspace, "ladders", "person.yaml"), "name: Someone\n");
    runLadderList();
    expect(ws.output.text()).toContain("No ladders registered yet");
  });
});
