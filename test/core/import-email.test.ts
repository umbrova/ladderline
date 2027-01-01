import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { load as parseYaml } from "js-yaml";
import { importZip } from "../../src/core/import.js";
import { buildExportZip } from "../../src/core/export.js";
import { addNote } from "../../src/core/notes.js";
import { editPerson, trackPerson } from "../../src/core/people.js";
import { freshWorkspace, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

const EMAIL = "meera@example.com";

let ws: TempWorkspace;
beforeEach(() => {
  ws = freshWorkspace();
  trackPerson(ws.workspace, "Meera", { ladder: NEW_LADDER, as: "report", about: "Designer, Pune", email: EMAIL });
  addNote(ws.workspace, "Meera", { tag: "reliability", date: "2026-02-10", text: "x" });
});
afterEach(() => ws.cleanup());

const yamlPath = () => join(ws.workspace, "meera", "person.yaml");
const saved = () => readFileSync(yamlPath(), "utf8");
const fields = () => parseYaml(saved());

function filteredExport(): string {
  const path = join(ws.dir, "filtered.zip");
  buildExportZip(ws.workspace, { person: "Meera" }).writeZip(path);
  return path;
}

function zipWith(personYaml: string): string {
  const zip = new AdmZip();
  zip.addFile("ladderline/config.yaml", readFileSync(join(ws.workspace, "config.yaml")));
  zip.addFile("ladderline/meera/person.yaml", Buffer.from(personYaml));
  const path = join(ws.dir, "in.zip");
  zip.writeZip(path);
  return path;
}

describe("importing a person.yaml that has no email keeps the saved one", () => {
  it.each([{}, { force: true }])("a filtered export of the same person changes nothing, not even a comment (%j)", (options) => {
    writeFileSync(yamlPath(), `# met at the offsite\r\n${saved().replaceAll("\n", "\r\n")}`);
    const before = saved();
    const result = importZip(ws.dir, filteredExport(), options);
    expect(saved()).toBe(before);
    expect(result).toMatchObject({ imported: [], skippedConflicts: [] });
  });

  it("with --force, everything else comes from the zip", () => {
    const zip = filteredExport();
    editPerson(ws.workspace, "Meera", { about: "Head of design" });
    const result = importZip(ws.dir, zip, { force: true });
    expect(fields()).toEqual({ name: "Meera", email: EMAIL, about: "Designer, Pune", ladder: NEW_LADDER, as: "report" });
    expect(result.imported).toEqual(["ladderline/meera/person.yaml"]);
  });

  it("without --force, a file that differs in more than the email is skipped as before", () => {
    const zip = filteredExport();
    editPerson(ws.workspace, "Meera", { about: "Head of design" });
    const before = saved();
    expect(importZip(ws.dir, zip, {}).skippedConflicts).toEqual(["ladderline/meera/person.yaml"]);
    expect(saved()).toBe(before);
  });

  it.each([
    ["an empty email", `name: Meera\nemail: ""\nladder: ${NEW_LADDER}\nas: peer\n`],
    ["fields on one line", `{name: Meera, ladder: ${NEW_LADDER}, as: peer}\n`],
  ])("also for %s", (_what, incoming) => {
    importZip(ws.dir, zipWith(incoming), { force: true });
    expect(fields()).toEqual({ name: "Meera", email: EMAIL, ladder: NEW_LADDER, as: "peer" });
  });

  it("an email in the zip replaces the saved one", () => {
    const incoming = `name: Meera\nemail: new@example.com\nladder: ${NEW_LADDER}\nas: report\n`;
    importZip(ws.dir, zipWith(incoming), { force: true });
    expect(saved()).toBe(incoming);
  });

  it("keeps the email of a saved file that is broken somewhere else", () => {
    writeFileSync(yamlPath(), `name: Meera\nemail: ${EMAIL}\nladder: [\n`);
    importZip(ws.dir, zipWith(`name: Meera\nladder: ${NEW_LADDER}\nas: report\n`), { force: true });
    expect(fields()).toEqual({ name: "Meera", email: EMAIL, ladder: NEW_LADDER, as: "report" });
  });

  it("a broken file in the zip that the email can't be added to stops the import before anything is written", () => {
    const before = saved();
    expect(() => importZip(ws.dir, zipWith("name: Meera\nladder: [\n"), { force: true })).toThrow(/meera\/person\.yaml".*email/);
    expect(saved()).toBe(before);
  });
});
