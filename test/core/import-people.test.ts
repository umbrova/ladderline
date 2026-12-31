import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { importZip } from "../../src/core/import.js";
import { listTrackedPeople, trackPerson } from "../../src/core/people.js";
import { buildCaseData } from "../../src/core/case.js";
import { freshWorkspace, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

// These write many files, which can be slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const OLD_ZIP = fileURLToPath(new URL("../fixtures/export-0.1.2.zip", import.meta.url));

let ws: TempWorkspace;
const folders: string[] = [];
beforeEach(() => void (ws = freshWorkspace()));
afterEach(() => {
  ws.cleanup();
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true });
});

const person = (name: string) => `name: ${name}\nladder: ${NEW_LADDER}\nas: report\n`;
const note = (text: string) => `---\ndate: '2026-02-10'\ntag: mentorship\n---\n${text}\n`;

function zipOf(entries: Record<string, string>): string {
  const zip = new AdmZip();
  zip.addFile("ladderline/config.yaml", Buffer.from("version: 1\n"));
  for (const [name, content] of Object.entries(entries)) zip.addFile(`ladderline/${name}`, Buffer.from(content));
  const path = join(ws.dir, "in.zip");
  zip.writeZip(path);
  return path;
}

const snapshot = () => readdirSync(ws.workspace, { recursive: true }).map(String).sort();

describe("3. import never mixes two people", () => {
  it.each([{}, { force: true }])("lists IDs used by different people and writes nothing (%j)", (options) => {
    trackPerson(ws.workspace, "Priya Sharma", { ladder: NEW_LADDER, as: "report", id: "priya" });
    trackPerson(ws.workspace, "Sam Lee", { ladder: NEW_LADDER, as: "report" });
    const before = snapshot();
    const zip = zipOf({
      "aaa-new/person.yaml": person("Aaa New"),
      "priya/person.yaml": person("Priya Nair"),
      "priya/2026-02-10-mentorship.md": note("About Priya Nair"),
      "sam-lee/person.yaml": person("Samantha Lee"),
    });
    let message = "";
    try {
      importZip(ws.dir, zip, options);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/priya.*"Priya Sharma" here.*"Priya Nair" in the zip/);
    expect(message).toMatch(/sam-lee.*"Sam Lee" here.*"Samantha Lee" in the zip/);
    expect(snapshot()).toEqual(before);
    expect(readFileSync(join(ws.workspace, "priya", "person.yaml"), "utf8")).toContain("Priya Sharma");
  });

  it("compares IDs ignoring case, as folders do on Windows and macOS", () => {
    trackPerson(ws.workspace, "Priya Sharma", { ladder: NEW_LADDER, as: "report", id: "priya" });
    expect(() => importZip(ws.dir, zipOf({ "Priya/person.yaml": person("Priya Nair") }), {})).toThrow(/Priya Nair/);
  });

  it("merges the same person, even if their name is spaced or capitalised differently", () => {
    trackPerson(ws.workspace, "Priya Sharma", { ladder: NEW_LADDER, as: "report", id: "priya" });
    const zip = zipOf({ "Priya/person.yaml": person("priya  sharma"), "Priya/2026-02-10-mentorship.md": note("Merged") });
    importZip(ws.dir, zip, {});
    expect(listTrackedPeople(ws.workspace).map((p) => p.id)).toEqual(["priya"]);
    expect(readFileSync(join(ws.workspace, "priya", "2026-02-10-mentorship.md"), "utf8")).toContain("Merged");
  });

  it("compares archived people too, and active against archived", () => {
    mkdirSync(join(ws.workspace, "archived", "raj"), { recursive: true });
    writeFileSync(join(ws.workspace, "archived", "raj", "person.yaml"), person("Raj Patel"));
    expect(() => importZip(ws.dir, zipOf({ "archived/raj/person.yaml": person("Raj Kumar") }), {})).toThrow(/Raj Kumar/);
    expect(() => importZip(ws.dir, zipOf({ "raj/person.yaml": person("Raj Kumar") }), {})).toThrow(/Raj Kumar/);
    expect(() => importZip(ws.dir, zipOf({ "raj/person.yaml": person("Raj Patel") }), {})).not.toThrow();
  });

  it("stops when a name can't be read on one side, so it can't tell who it is", () => {
    trackPerson(ws.workspace, "Priya Sharma", { ladder: NEW_LADDER, as: "report", id: "priya" });
    expect(() => importZip(ws.dir, zipOf({ "priya/person.yaml": ": : [\n" }), {})).toThrow(/priya/);
    expect(() => importZip(ws.dir, zipOf({ "priya/2026-02-10-mentorship.md": note("Whose?") }), {})).toThrow(/priya/);
  });

  it("stops when 0.1.x left different people in the workspace root on each side", () => {
    writeFileSync(join(ws.workspace, "person.yaml"), person("प्रिया"));
    expect(() => importZip(ws.dir, zipOf({ "person.yaml": person("அருண்") }), {})).toThrow(/the workspace root.*प्रिया.*அருண்/);
  });
});

describe("3. a zip made by 0.1.2 still imports", () => {
  it("into an empty folder, with its people, notes and old ladder", () => {
    const target = mkdtempSync(join(tmpdir(), "ladderline-target-"));
    folders.push(target);
    expect(importZip(target, OLD_ZIP, {}).createdFreshWorkspace).toBe(true);
    const workspace = join(target, "ladderline");
    expect(listTrackedPeople(workspace).map((p) => [p.id, p.record.name])).toEqual([["jos", "José"], ["sarah-chen", "Sarah Chen"]]);
    expect(buildCaseData(workspace, "José", "2026-Q1").totalNotes).toBe(1);
  });

  it("into a new 0.2.0 workspace, bringing its old ladder along", () => {
    importZip(ws.dir, OLD_ZIP, {});
    expect(readdirSync(join(ws.workspace, "ladders")).sort()).toEqual(["any-role-ladder.yaml", "engineering-ladder.yaml", "generic-ic-ladder.yaml"]);
    expect(listTrackedPeople(ws.workspace)).toHaveLength(2);
  });
});
