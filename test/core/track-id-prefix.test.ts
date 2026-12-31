import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readdirSync } from "node:fs";
import { trackPerson } from "../../src/core/people.js";
import { LadderlineError } from "../../src/core/errors.js";
import { freshWorkspace, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

let ws: TempWorkspace;
beforeEach(() => void (ws = freshWorkspace()));
afterEach(() => ws.cleanup());

describe('track refuses a name starting with "id:"', () => {
  it.each(["id:priya", "id: Priya", " id:priya", "ID:priya"])("%s", (name) => {
    const before = readdirSync(ws.workspace);
    for (const id of [undefined, "priya"]) {
      const track = () => trackPerson(ws.workspace, name, { ladder: NEW_LADDER, as: "report", id });
      expect(track).toThrow(LadderlineError);
      expect(track).toThrow(/can't start with "id:"/);
    }
    expect(readdirSync(ws.workspace)).toEqual(before);
  });

  it("still allows names that only contain id", () => {
    expect(trackPerson(ws.workspace, "Idris Khan", { ladder: NEW_LADDER, as: "report" })).toBe("idris-khan");
  });
});
