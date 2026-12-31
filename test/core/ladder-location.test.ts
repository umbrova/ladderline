import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listLadders, loadLadder } from "../../src/core/ladder.js";
import { listPeople, trackPerson } from "../../src/core/people.js";
import { LadderlineError } from "../../src/core/errors.js";
import { freshWorkspace, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

const VALID = "ladder: Outside\ncompetencies:\n  - id: a\n    name: A\n";

let ws: TempWorkspace;
beforeEach(() => {
  ws = freshWorkspace();
  writeFileSync(join(ws.dir, "outside.yaml"), VALID);
  mkdirSync(join(ws.workspace, "ladders", "sub"));
  writeFileSync(join(ws.workspace, "ladders", "sub", "nested.yaml"), VALID);
  mkdirSync(join(ws.workspace, "ladders", "folder.yaml"));
});
afterEach(() => ws.cleanup());

describe("8. a person's ladder must be a file directly inside ladders/", () => {
  it.each(["../../outside.yaml", "sub/nested.yaml", "folder.yaml", ".", ".."])("refuses %s", (ladder) => {
    expect(() => loadLadder(ws.workspace, ladder)).toThrow(LadderlineError);
    expect(() => trackPerson(ws.workspace, "Sarah", { ladder, as: "report" })).toThrow(LadderlineError);
  });

  it("refuses an absolute path", () => {
    expect(() => loadLadder(ws.workspace, join(ws.dir, "outside.yaml"))).toThrow(/directly inside ladders\//);
  });

  it("warns about that person only, and leaves everyone else alone", () => {
    trackPerson(ws.workspace, "Sarah Chen", { ladder: NEW_LADDER, as: "report" });
    trackPerson(ws.workspace, "Raj Patel", { ladder: NEW_LADDER, as: "report" });
    writeFileSync(join(ws.workspace, "raj-patel", "person.yaml"), "name: Raj Patel\nladder: ../../outside.yaml\nas: report\n");
    const { warnings } = listPeople(ws.workspace, { checkLadders: true });
    expect(warnings.map((w) => w.personId)).toEqual(["raj-patel"]);
    expect(warnings[0].message).toMatch(/directly inside ladders\//);
  });

  it("doesn't list a folder as a ladder", () => {
    expect(listLadders(ws.workspace)).not.toContain("folder.yaml");
  });
});
