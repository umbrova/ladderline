import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkspace } from "../../src/core/workspace.js";
import { trackPerson, archivePerson, purgePerson, slugify } from "../../src/core/people.js";
import { LadderlineError } from "../../src/core/errors.js";

describe("person IDs that would point at the wrong folder", () => {
  let testDir: string;
  let workspace: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "ladderline-test-"));
    workspace = createWorkspace(testDir);
    trackPerson(workspace, "Sarah Chen", { ladder: "engineering-ladder.yaml", as: "report" });
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  // 0.2.0: "प्रिया" now has a real ID (letters from any script), so this uses
  // a name made only of punctuation, which still gives an empty ID.
  it("refuses to track a name whose ID would be empty, and writes nothing to the workspace root", () => {
    expect(() => trackPerson(workspace, "!!!", { ladder: "engineering-ladder.yaml", as: "report" })).toThrow(
      LadderlineError
    );
    expect(() => trackPerson(workspace, "!!!", { ladder: "engineering-ladder.yaml", as: "report" })).toThrow(
      /folder name/
    );
    expect(existsSync(join(workspace, "person.yaml"))).toBe(false);
  });

  it.each(["Ladders", "ARCHIVED", "  archived  "])("refuses to track %j, whose ID is a reserved folder", (name) => {
    expect(() => trackPerson(workspace, name, { ladder: "engineering-ladder.yaml", as: "report" })).toThrow(
      /reserved/
    );
    expect(existsSync(join(workspace, "ladders", "person.yaml"))).toBe(false);
    expect(existsSync(join(workspace, "archived", "person.yaml"))).toBe(false);
  });

  it("keeps existing IDs unchanged", () => {
    expect(slugify("Sarah Chen")).toBe("sarah-chen");
    expect(slugify("  John O'Neil  ")).toBe("john-o-neil");
    expect(slugify("Zoë Smith")).toBe("zo-smith");
    expect(slugify("प्रिया (Priya)")).toBe("priya");
  });

  // The cases below simulate a bad ID that got through anyway, for example
  // a workspace created by an older version with person.yaml at its root.
  it("purge refuses an empty ID and leaves the workspace intact", () => {
    writeFileSync(join(workspace, "person.yaml"), "name: प्रिया\nladder: engineering-ladder.yaml\nas: report\n");
    expect(() => purgePerson(workspace, "प्रिया")).toThrow(LadderlineError);
    expect(existsSync(join(workspace, "config.yaml"))).toBe(true);
    expect(existsSync(join(workspace, "sarah-chen", "person.yaml"))).toBe(true);
  });

  it("purge refuses an empty ID under archived/ and leaves archived/ intact", () => {
    mkdirSync(join(workspace, "archived", "old-person"), { recursive: true });
    writeFileSync(join(workspace, "archived", "old-person", "person.yaml"), "name: Old\n");
    writeFileSync(join(workspace, "archived", "person.yaml"), "name: प्रिया\n");
    expect(() => purgePerson(workspace, "प्रिया")).toThrow(LadderlineError);
    expect(existsSync(join(workspace, "archived", "old-person", "person.yaml"))).toBe(true);
  });

  it("purge refuses the reserved ladders/ folder even if it contains a person.yaml", () => {
    writeFileSync(join(workspace, "ladders", "person.yaml"), "name: Ladders\n");
    expect(() => purgePerson(workspace, "Ladders")).toThrow(LadderlineError);
    expect(existsSync(join(workspace, "ladders", "engineering-ladder.yaml"))).toBe(true);
  });

  it("archive refuses an empty ID and leaves the workspace in place", () => {
    writeFileSync(join(workspace, "person.yaml"), "name: प्रिया\nladder: engineering-ladder.yaml\nas: report\n");
    expect(() => archivePerson(workspace, "प्रिया")).toThrow(LadderlineError);
    expect(existsSync(join(workspace, "config.yaml"))).toBe(true);
    expect(existsSync(join(workspace, "sarah-chen", "person.yaml"))).toBe(true);
  });

  it("still archives and purges a normal person", () => {
    archivePerson(workspace, "Sarah Chen");
    expect(existsSync(join(workspace, "archived", "sarah-chen", "person.yaml"))).toBe(true);
    purgePerson(workspace, "Sarah Chen");
    expect(existsSync(join(workspace, "archived", "sarah-chen"))).toBe(false);
    expect(existsSync(join(workspace, "config.yaml"))).toBe(true);
  });
});
