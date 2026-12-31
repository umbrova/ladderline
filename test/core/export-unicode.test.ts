import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trackPerson, listTrackedPeople, resolvePerson } from "../../src/core/people.js";
import { addNote, listNotes } from "../../src/core/notes.js";
import { buildExportZip } from "../../src/core/export.js";
import { importZip } from "../../src/core/import.js";
import { createWorkspace } from "../../src/core/workspace.js";
import { freshWorkspace, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

let source: TempWorkspace;
const targets: string[] = [];
afterEach(() => {
  source?.cleanup();
  for (const t of targets.splice(0)) rmSync(t, { recursive: true, force: true });
});

function exportHindiPriya(filters = {}) {
  source = freshWorkspace();
  trackPerson(source.workspace, "प्रिया शर्मा", { ladder: NEW_LADDER, as: "report" });
  addNote(source.workspace, "प्रिया शर्मा", { tag: "mentorship", date: "2026-02-10", text: "प्रिया ने नए साथियों को सिखाया।" });
  trackPerson(source.workspace, "அருண்", { ladder: NEW_LADDER, as: "peer" });
  addNote(source.workspace, "அருண்", { tag: "reliability", date: "2026-02-11", text: "அருண் fixed the pager." });
  const zipPath = join(source.dir, "export.zip");
  buildExportZip(source.workspace, filters).writeZip(zipPath);
  return zipPath;
}

describe("change 8: Hindi and Tamil names survive export and import", () => {
  it("into a fresh folder, with the same IDs, names and notes", () => {
    const zipPath = exportHindiPriya();
    const target = mkdtempSync(join(tmpdir(), "ladderline-target-"));
    targets.push(target);
    importZip(target, zipPath, {});
    const workspace = join(target, "ladderline");

    expect(listTrackedPeople(workspace).map((p) => [p.id, p.record.name])).toEqual([
      ["प्रिया-शर्मा", "प्रिया शर्मा"],
      ["அருண்", "அருண்"],
    ]);
    const [note] = listNotes(workspace, "प्रिया शर्मा");
    expect(note.body).toBe("प्रिया ने नए साथियों को सिखाया।");
    expect(note.frontmatter.person).toBe("प्रिया-शर्मा");
  });

  it("merged into an existing workspace, for a one-person export", () => {
    const zipPath = exportHindiPriya({ person: "प्रिया शर्मा" });
    const target = mkdtempSync(join(tmpdir(), "ladderline-target-"));
    targets.push(target);
    const workspace = createWorkspace(target);
    importZip(target, zipPath, {});
    expect(resolvePerson(workspace, "id:प्रिया-शर्मा").record.name).toBe("प्रिया शर्मा");
    expect(listNotes(workspace, "प्रिया शर्मा")).toHaveLength(1);
    expect(() => resolvePerson(workspace, "அருண்")).toThrow();
  });
});
