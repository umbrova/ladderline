import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolvePerson, trackPerson, isTracked } from "../../src/core/people.js";
import { AmbiguousPersonError, BrokenPersonFileError, PersonNotTrackedError } from "../../src/core/errors.js";
import { runCase } from "../../src/commands/case.js";
import { runNotagList } from "../../src/commands/notag.js";
import { runExport } from "../../src/commands/export.js";
import { runNote } from "../../src/commands/note.js";
import { runTrack } from "../../src/commands/track.js";
import { runUntrack } from "../../src/commands/untrack.js";
import { copyFixture, LADDER, type TempWorkspace } from "../helpers/workspaces.js";

let ws: TempWorkspace;
let originalCwd: string;
let output: string[];

const breakFile = (folder: string, content: string) => writeFileSync(join(ws.workspace, folder, "person.yaml"), content);
const BAD_YAML = `name: Sarah Chen\nladder: "${LADDER}\nas: report\n`;

beforeEach(() => {
  originalCwd = process.cwd();
  ws = copyFixture();
  process.chdir(ws.dir);
  output = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void output.push(args.join(" ")));
  }
  breakFile("sarah-chen", BAD_YAML);
});

afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  process.exitCode = undefined;
  ws.cleanup();
});

const printed = () => output.join("\n");
const REPORTED = /⚠.*sarah-chen\/person\.yaml isn't valid YAML \(.+\)/;

describe("a broken person.yaml is reported", () => {
  it("by case --all, and everyone else still generates", async () => {
    await runCase("", { cycle: "2026-Q1", format: "md", all: true });
    expect(printed()).toMatch(REPORTED);
    expect(existsSync(join(ws.dir, "cases", "2026-Q1", "priya.md"))).toBe(true);
  });

  it("by notag list", async () => {
    await runNotagList({});
    expect(printed()).toMatch(REPORTED);
  });

  it("by export, which still writes the zip", async () => {
    await runExport({});
    expect(printed()).toMatch(REPORTED);
    expect(readdirSync(ws.dir)).toContain("ladderline-export.zip");
  });

  it("naming the missing fields when the YAML is fine", async () => {
    breakFile("sarah-chen", "name: Sarah Chen\nas: report\n");
    await runExport({});
    expect(printed()).toMatch(/⚠.*sarah-chen\/person\.yaml is missing "ladder"/);
  });

  it("but not when the command is about someone else", async () => {
    await runNotagList({ person: "Priya" });
    await runExport({ person: "Priya" });
    expect(printed()).not.toMatch(/sarah-chen/);
  });
});

describe("naming a person whose file is broken says so", () => {
  const commands: Array<[string, (ref: string) => unknown]> = [
    ["note", (ref) => runNote(ref, "x", { notag: true })],
    ["case", (ref) => runCase(ref, { cycle: "2026-Q1", format: "md" })],
    ["notag list", (ref) => runNotagList({ person: ref })],
    ["export", (ref) => runExport({ person: ref })],
    ["untrack", (ref) => runUntrack(ref, {})],
    ["untrack --purge", (ref) => runUntrack(ref, { purge: true })],
  ];
  for (const [label, run] of commands) {
    it.each(["Sarah Chen", "id:sarah-chen"])(`${label} %s`, async (ref) => {
      const before = readdirSync(join(ws.workspace, "sarah-chen"));
      await run(ref);
      expect(process.exitCode).toBe(1);
      expect(printed()).toMatch(/sarah-chen\/person\.yaml isn't valid YAML/);
      expect(printed()).not.toMatch(/isn't tracked/);
      expect(readdirSync(join(ws.workspace, "sarah-chen"))).toEqual(before);
    });
  }

  it("finds the name in the file even when the folder name is different", () => {
    breakFile("jos", 'name: José\nladder: "oops\n');
    expect(() => resolvePerson(ws.workspace, "José")).toThrow(BrokenPersonFileError);
  });

  it("falls back to the folder name when the file has no readable name", () => {
    breakFile("sarah-chen", ": : [\n");
    expect(() => resolvePerson(ws.workspace, "Sarah Chen")).toThrow(BrokenPersonFileError);
    expect(isTracked(ws.workspace, "Sarah Chen")).toBe(true);
  });

  it("covers archived people for purge only", () => {
    breakFile("archived/raj-patel", 'name: "Raj Patel\n');
    expect(() => resolvePerson(ws.workspace, "Raj Patel")).toThrow(PersonNotTrackedError);
    expect(() => resolvePerson(ws.workspace, "Raj Patel", { includeArchived: true })).toThrow(/archived\/raj-patel\/person\.yaml/);
    expect(() => resolvePerson(ws.workspace, "id:archived/raj-patel", { includeArchived: true })).toThrow(BrokenPersonFileError);
  });

  it("never silently picks the other person who shares the name", () => {
    trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile" });
    breakFile("priya-mobile", "name: Priya\nas: report\n");
    expect(() => resolvePerson(ws.workspace, "Priya")).toThrow(AmbiguousPersonError);
    expect(() => resolvePerson(ws.workspace, "Priya")).toThrow(/ID: priya-mobile — person\.yaml is broken/);
    expect(resolvePerson(ws.workspace, "id:priya").id).toBe("priya");
  });

  it("track doesn't create a second Sarah Chen, unless given an --id", async () => {
    await runTrack("Sarah Chen", { ladder: LADDER, as: "report" });
    expect(process.exitCode).toBe(1);
    expect(printed()).toMatch(/sarah-chen\/person\.yaml isn't valid YAML/);
    expect(existsSync(join(ws.workspace, "sarah-chen-2"))).toBe(false);
    expect(() => trackPerson(ws.workspace, "Someone", { ladder: LADDER, as: "report", id: "sarah-chen" })).toThrow(BrokenPersonFileError);
    expect(trackPerson(ws.workspace, "Sarah Chen", { ladder: LADDER, as: "report", id: "sarah-other" })).toBe("sarah-other");
    expect(readFileSync(join(ws.workspace, "sarah-chen", "person.yaml"), "utf8")).toBe(BAD_YAML);
  });

  it("a folder without a person.yaml is still just not tracked", () => {
    mkdirSync(join(ws.workspace, "misc"));
    expect(() => resolvePerson(ws.workspace, "misc")).toThrow(PersonNotTrackedError);
  });
});
