import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findLegacyLeftovers, applyRepair, legacyLeftoverHint } from "../../src/core/repair.js";
import { listTrackedPeople, resolvePerson } from "../../src/core/people.js";
import { listNotes } from "../../src/core/notes.js";
import { PersonNotTrackedError } from "../../src/core/errors.js";
import { copyFixture, freshWorkspace, type TempWorkspace } from "../helpers/workspaces.js";

const prompts = vi.hoisted(() => ({ answers: [] as string[], questions: [] as string[] }));
vi.mock("../../src/commands/prompt.js", () => ({
  ask: async (q: string) => {
    prompts.questions.push(q);
    return prompts.answers.shift() ?? "";
  },
  confirm: async (q: string) => {
    prompts.questions.push(q);
    return /^y/i.test(prompts.answers.shift() ?? "");
  },
  confirmByTyping: async () => false,
}));
const { runRepair } = await import("../../src/commands/repair.js");

let ws: TempWorkspace;
let originalCwd: string;
let output: string[];

beforeEach(() => {
  originalCwd = process.cwd();
  prompts.answers = [];
  prompts.questions = [];
  output = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void output.push(args.join(" ")));
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  process.exitCode = undefined;
  ws?.cleanup();
});

const read = (...p: string[]) => readFileSync(join(ws.workspace, ...p), "utf8");

describe("6. ladderline repair", () => {
  it("finds the 0.1.x leftovers in the root, ladders/ and archived/, with each note's date and first line", () => {
    ws = copyFixture();
    const leftovers = findLegacyLeftovers(ws.workspace);
    expect(leftovers.map((l) => [l.location, l.person?.name, l.proposedId])).toEqual([
      ["", "அருண்", "அருண்"],
      ["ladders", "Ladders", "ladders-2"],
      ["archived", "Archived", "archived-2"],
    ]);
    expect(leftovers[0].notes).toEqual([
      { filename: "2026-02-05-reliability.md", date: "2026-02-05", firstLine: "Arun rebuilt the alerting dashboards." },
      { filename: "2026-02-06-notag.md", date: "2026-02-06", firstLine: "1:1 with Priya (प्रिया): wants to lead the next migration." },
    ]);
    expect(leftovers[0].otherFiles).toEqual(["README.md"]);
    expect(leftovers[1].otherFiles).toEqual([]);
  });

  it("moves person.yaml and only the chosen notes, changing only the person: field", () => {
    ws = copyFixture();
    const before = read("2026-02-05-reliability.md");
    const result = applyRepair(ws.workspace, "", { notes: ["2026-02-05-reliability.md"] });

    expect(result.id).toBe("அருண்");
    expect(read("அருண்", "person.yaml")).toContain("name: அருண்");
    expect(read("அருண்", "2026-02-05-reliability.md")).toBe(before.replace("person: ''", "person: அருண்"));
    // Not chosen: stays exactly where it was.
    expect(existsSync(join(ws.workspace, "2026-02-06-notag.md"))).toBe(true);
    expect(existsSync(join(ws.workspace, "README.md"))).toBe(true);
    expect(existsSync(join(ws.workspace, "person.yaml"))).toBe(false);
    expect(existsSync(join(ws.workspace, "2026-02-05-reliability.md"))).toBe(false);

    expect(resolvePerson(ws.workspace, "அருண்").id).toBe("அருண்");
    expect(listNotes(ws.workspace, "அருண்")).toHaveLength(1);
  });

  it("keeps Windows line endings and a BOM in a moved note", () => {
    ws = copyFixture();
    const crlf = "﻿---\r\nperson: ''\r\ndate: '2026-02-07'\r\ncycle: 2026-Q1\r\n---\r\nWritten on Windows.\r\n";
    writeFileSync(join(ws.workspace, "2026-02-07-notag.md"), crlf);
    applyRepair(ws.workspace, "", { notes: ["2026-02-07-notag.md"] });
    expect(read("அருண்", "2026-02-07-notag.md")).toBe(crlf.replace("person: ''", "person: அருண்"));
  });

  it("repairs ladders/ and archived/ leftovers without touching ladders or archived people", () => {
    ws = copyFixture();
    applyRepair(ws.workspace, "ladders", { notes: ["2026-02-03-mentorship.md"] });
    applyRepair(ws.workspace, "archived", { notes: ["2026-01-20-reliability.md"] });
    expect(listTrackedPeople(ws.workspace).map((p) => p.id)).toEqual(
      expect.arrayContaining(["ladders-2", "archived-2"])
    );
    expect(existsSync(join(ws.workspace, "ladders", "generic-ic-ladder.yaml"))).toBe(true);
    expect(readdirSync(join(ws.workspace, "archived"))).toEqual(["raj-patel"]);
    expect(findLegacyLeftovers(ws.workspace).map((l) => l.location)).toEqual([""]);
  });

  it("never overwrites: a file already at the target is skipped and left in place", () => {
    ws = copyFixture();
    const leftover = findLegacyLeftovers(ws.workspace)[0];
    // Same ID as the proposal, created after the plan was shown.
    mkdirSync(join(ws.workspace, leftover.proposedId));
    writeFileSync(join(ws.workspace, leftover.proposedId, "keep.txt"), "mine");
    const result = applyRepair(ws.workspace, "", { notes: ["2026-02-05-reliability.md"] });
    expect(result.id).not.toBe(leftover.proposedId);
    expect(read(leftover.proposedId, "keep.txt")).toBe("mine");
  });

  it("is the only thing that changes files: other commands just point to it", () => {
    ws = copyFixture();
    expect(legacyLeftoverHint(ws.workspace)).toMatch(/ladderline repair/);
    try {
      resolvePerson(ws.workspace, "Nobody Here");
    } catch (err) {
      expect(err).toBeInstanceOf(PersonNotTrackedError);
      expect((err as PersonNotTrackedError).suggestion).toMatch(/ladderline repair/);
    }
    ws.cleanup();
    ws = freshWorkspace();
    expect(legacyLeftoverHint(ws.workspace)).toBeUndefined();
  });

  it("the CLI prints the pointer before other commands and changes nothing", () => {
    ws = copyFixture();
    const cli = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
    // Absolute, because the CLI runs in the temp folder, where "tsx" can't be found by name.
    const tsx = new URL("../../node_modules/tsx/dist/loader.mjs", import.meta.url).href;
    const before = readdirSync(ws.workspace).sort();
    // Warnings go to stderr, so read both streams.
    const run = spawnSync(process.execPath, ["--import", tsx, cli, "cycle", "list"], { cwd: ws.dir, encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stderr).toMatch(/ladderline repair/);
    expect(run.stdout).toMatch(/2026-Q1/);
    expect(readdirSync(ws.workspace).sort()).toEqual(before);
  }, 30_000); // starts the real CLI, which can be slow on a busy machine
});

describe("6. the repair command", () => {
  it("shows the plan, warns that notes may be about different people, and moves only what you choose", async () => {
    ws = copyFixture();
    process.chdir(ws.dir);
    // root: move note 1 only; ladders/: none; archived/: all — then confirm each.
    prompts.answers = ["1", "y", "none", "y", "all", "y"];
    await runRepair();

    const shown = output.join("\n");
    expect(shown).toMatch(/may be about different people/);
    expect(shown).toContain("2026-02-05  Arun rebuilt the alerting dashboards.");
    expect(shown).toContain("2026-02-06  1:1 with Priya (प्रिया): wants to lead the next migration.");
    expect(shown).toMatch(/README\.md.*stays/);

    expect(existsSync(join(ws.workspace, "அருண்", "2026-02-05-reliability.md"))).toBe(true);
    expect(existsSync(join(ws.workspace, "2026-02-06-notag.md"))).toBe(true);
    expect(existsSync(join(ws.workspace, "ladders-2", "person.yaml"))).toBe(true);
    expect(existsSync(join(ws.workspace, "ladders", "2026-02-03-mentorship.md"))).toBe(true);
    expect(existsSync(join(ws.workspace, "archived-2", "2026-01-20-reliability.md"))).toBe(true);
  });

  it("changes nothing when you say no", async () => {
    ws = copyFixture();
    process.chdir(ws.dir);
    const before = readdirSync(ws.workspace).sort();
    prompts.answers = ["all", "n", "all", "n", "all", "n"];
    await runRepair();
    expect(readdirSync(ws.workspace).sort()).toEqual(before);
    expect(output.join("\n")).toMatch(/nothing changed/i);
  });

  it("says there is nothing to repair in a clean workspace", async () => {
    ws = freshWorkspace();
    process.chdir(ws.dir);
    await runRepair();
    expect(output.join("\n")).toMatch(/Nothing to repair/);
    expect(prompts.questions).toEqual([]);
  });
});
