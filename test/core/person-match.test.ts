import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { archivePerson, matchPerson, planPurge, purgePerson, resolvePerson, trackPerson } from "../../src/core/people.js";
import { AmbiguousPersonError, BrokenPersonFileError, PersonNotTrackedError } from "../../src/core/errors.js";
import { freshWorkspace, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

let ws: TempWorkspace;
const track = (name: string, extra = {}) => trackPerson(ws.workspace, name, { ladder: NEW_LADDER, as: "report", ...extra });
const id = (ref: string) => resolvePerson(ws.workspace, ref).id;
beforeEach(() => void (ws = freshWorkspace()));
afterEach(() => ws.cleanup());

describe("4. finding someone by part of their name, or by email", () => {
  it.each(["Meera", "meera", " MEERA ", "Meera Anne", "meera-anne"])("%j finds Meera Anne Joshi", (ref) => {
    track("Meera Anne Joshi");
    expect(matchPerson(ws.workspace, ref)).toMatchObject({ person: { id: "meera-anne-joshi" }, by: "partial" });
  });

  it.each(["Mee", "Joshi", "Anne", "Meera Joshi", "Meera A"])("%j doesn't: only whole words from the start count", (ref) => {
    track("Meera Anne Joshi");
    expect(() => id(ref)).toThrow(PersonNotTrackedError);
  });

  it("works for names in any script, and a name joined by a dash is one word", () => {
    track("प्रिया शर्मा");
    track("Anne-Marie Roy");
    expect(id("प्रिया")).toBe("प्रिया-शर्मा");
    expect(id("anne-marie")).toBe("anne-marie-roy");
    expect(() => id("Anne")).toThrow(PersonNotTrackedError);
  });

  it("a full match wins", () => {
    track("Meera Joshi");
    track("Meera");
    expect(matchPerson(ws.workspace, "meera")).toMatchObject({ person: { id: "meera" }, by: "name" });
  });

  it("is ambiguous when several match, even if one of them is broken", () => {
    track("Meera Joshi");
    track("Meera Rao");
    expect(() => id("Meera")).toThrow(AmbiguousPersonError);
    writeFileSync(join(ws.workspace, "meera-rao", "person.yaml"), "name: Meera Rao\n");
    expect(() => id("Meera")).toThrow(AmbiguousPersonError);
    archivePerson(ws.workspace, "Meera Joshi");
    expect(() => id("Meera")).toThrow(BrokenPersonFileError);
  });

  it("finds a person by email, whatever the letter case", () => {
    track("Meera Joshi", { email: "mj@example.com" });
    expect(matchPerson(ws.workspace, "MJ@Example.com")).toMatchObject({ person: { id: "meera-joshi" }, by: "email" });
    expect(() => id("mj@example")).toThrow(PersonNotTrackedError);
  });

  it("purge takes a full name, an ID or an email, but never a partial name", () => {
    track("Meera Joshi", { email: "mj@example.com" });
    for (const run of [() => planPurge(ws.workspace, "Meera"), () => purgePerson(ws.workspace, "Meera")]) {
      expect(run).toThrow(PersonNotTrackedError);
    }
    try {
      planPurge(ws.workspace, "Meera");
    } catch (err) {
      expect((err as PersonNotTrackedError).suggestion).toMatch(/full name.*Meera Joshi/);
    }
    expect(existsSync(join(ws.workspace, "meera-joshi"))).toBe(true);
    for (const ref of ["meera joshi", "id:meera-joshi", "mj@example.com"]) expect(planPurge(ws.workspace, ref).id).toBe("meera-joshi");
  });
});

describe("5. the list of people that match", () => {
  it("shows About, or else email, with each ID", () => {
    track("Meera Joshi", { about: "Designer, Pune", email: "mj@example.com" });
    track("Meera Rao", { email: "rao@example.com" });
    track("Meera Sen");
    try {
      id("Meera");
      expect.unreachable();
    } catch (err) {
      const { message } = err as AmbiguousPersonError;
      expect(message).toContain("Meera Joshi — Designer, Pune — ID: meera-joshi");
      expect(message).toContain("Meera Rao — rao@example.com — ID: meera-rao");
      expect(message).toContain("Meera Sen — ID: meera-sen");
    }
  });
});
