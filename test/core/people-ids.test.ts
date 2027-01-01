import { describe, it, expect, afterEach } from "vitest";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  trackPerson,
  trackPersonDetailed,
  listTrackedPeople,
  makePersonId,
  archivePerson,
  PERSON_ID_MAX_LENGTH,
} from "../../src/core/people.js";
import { addNote, listNotes } from "../../src/core/notes.js";
import { LadderlineError } from "../../src/core/errors.js";
import { copyFixture, freshWorkspace, LADDER, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

const graphemes = (s: string) => [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)].map((g) => g.segment);

let ws: TempWorkspace;
afterEach(() => ws?.cleanup());

describe("1. a person's ID is their folder name on disk", () => {
  it("lists 0.1.x people from their folders, unchanged, and nothing else", () => {
    ws = copyFixture();
    const people = listTrackedPeople(ws.workspace);
    expect(people.map((p) => [p.id, p.record.name])).toEqual([
      ["john-o-neil", "John O'Neil"],
      ["jos", "José"],
      ["priya", "Priya"],
      ["sarah-chen", "Sarah Chen"],
    ]);
  });

  it("finds José in jos/ by name and never renames the folder", () => {
    ws = copyFixture();
    const { path } = addNote(ws.workspace, "José", { tag: "mentorship", date: "2026-02-20", text: "x" });
    expect(path).toBe(join(ws.workspace, "jos", "2026-02-20-mentorship.md"));
    expect(listNotes(ws.workspace, "José")).toHaveLength(2);
    expect(existsSync(join(ws.workspace, "josé"))).toBe(false);
  });

  it("finds a person whose folder name doesn't match their name", () => {
    ws = freshWorkspace();
    mkdirSync(join(ws.workspace, "my-own-folder"));
    writeFileSync(join(ws.workspace, "my-own-folder", "person.yaml"), `name: Sarah Chen\nladder: ${NEW_LADDER}\nas: report\n`);
    expect(listTrackedPeople(ws.workspace).map((p) => p.id)).toEqual(["my-own-folder"]);
    const { path } = addNote(ws.workspace, "Sarah Chen", { tag: "reliability", date: "2026-02-10", text: "x" });
    expect(path).toBe(join(ws.workspace, "my-own-folder", "2026-02-10-reliability.md"));
  });

  it("writes the folder ID into the person: field of new notes", () => {
    ws = copyFixture();
    const { path } = addNote(ws.workspace, "José", { tag: "mentorship", date: "2026-02-20", text: "x" });
    expect(readFileSync(path, "utf8")).toMatch(/^---\nperson: jos\n/);
  });
});

describe("2. new IDs keep letters, marks and digits from any script", () => {
  it.each([
    ["प्रिया", "प्रिया"],
    ["அருண்", "அருண்"],
    ["Sarah Chen", "sarah-chen"],
    ["  John O'Neil  ", "john-o-neil"],
    ["Zoë Smith", "zoë-smith"],
    ["ÉMILE Zola", "émile-zola"],
    ["Ana María 2", "ana-maría-2"],
  ])("makes the ID for %j: %j", (name, id) => {
    expect(makePersonId(name)).toBe(id);
  });

  it("uses NFC, so a decomposed é gives the same ID as a composed one", () => {
    expect(makePersonId("José")).toBe("josé");
  });

  it("tracks Hindi and Tamil names into folders named after them", () => {
    ws = freshWorkspace();
    expect(trackPerson(ws.workspace, "प्रिया", { ladder: NEW_LADDER, as: "report" })).toBe("प्रिया");
    expect(trackPerson(ws.workspace, "அருண்", { ladder: NEW_LADDER, as: "peer" })).toBe("அருண்");
    expect(existsSync(join(ws.workspace, "प्रिया", "person.yaml"))).toBe(true);
    expect(existsSync(join(ws.workspace, "அருண்", "person.yaml"))).toBe(true);
    expect(existsSync(join(ws.workspace, "person.yaml"))).toBe(false);
  });

  it.each(["!!!", "—", "   ", "ladders", "Archived", "CON", "nul", "Prn", "aux", "com1", "COM9", "lpt1", "Lpt9"])(
    "refuses the name %j, whose ID is empty or reserved",
    (name) => {
      ws = freshWorkspace();
      expect(() => trackPerson(ws.workspace, name, { ladder: NEW_LADDER, as: "report" })).toThrow(LadderlineError);
      expect(readdirSync(ws.workspace).sort()).toEqual(["config.yaml", "cycles.yaml", "ladders"]);
    }
  );

  it(`limits new IDs to ${PERSON_ID_MAX_LENGTH} characters without splitting a letter from its marks`, () => {
    const longHindi = "प्रियदर्शिनी ".repeat(10).trim();
    const id = makePersonId(longHindi);
    expect([...id].length).toBeLessThanOrEqual(PERSON_ID_MAX_LENGTH);
    expect(id.endsWith("-")).toBe(false);
    // Every grapheme of the ID is a whole grapheme of the full ID, never half of one.
    const full = graphemes(longHindi.normalize("NFC").toLowerCase().replace(/\s+/g, "-"));
    expect(graphemes(id)).toEqual(full.slice(0, graphemes(id).length));
    expect(makePersonId("a".repeat(100))).toBe("a".repeat(PERSON_ID_MAX_LENGTH));
  });
});

describe("3. two people can share a name", () => {
  it("refuses an existing name, unless something tells the two apart", () => {
    ws = copyFixture();
    expect(() => trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report" })).toThrow(/already tracked/);
    expect(() => trackPerson(ws.workspace, "  priya ", { ladder: LADDER, as: "report" })).toThrow(/already tracked/);
  });

  it("tracks a second Priya with --id, in her own folder", () => {
    ws = copyFixture();
    expect(trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile" })).toBe("priya-mobile");
    const priyas = listTrackedPeople(ws.workspace).filter((p) => p.record.name === "Priya");
    expect(priyas.map((p) => p.id)).toEqual(["priya", "priya-mobile"]);
  });

  it.each([
    ["Priya Mobile", /isn't a valid ID/],
    ["PRIYA-MOBILE", /isn't a valid ID/],
    ["priya", /already/],
    ["con", /reserved/],
    ["../x", /isn't a valid ID/],
  ])("refuses --id %j", (id, message) => {
    ws = copyFixture();
    expect(() => trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id })).toThrow(message);
  });

  it("adds -2 when a different name gives the same ID", () => {
    ws = freshWorkspace();
    expect(trackPerson(ws.workspace, "Dr. Smith", { ladder: NEW_LADDER, as: "report" })).toBe("dr-smith");
    expect(trackPerson(ws.workspace, "Dr Smith", { ladder: NEW_LADDER, as: "report" })).toBe("dr-smith-2");
    expect(trackPerson(ws.workspace, "dr-smith!", { ladder: NEW_LADDER, as: "report" })).toBe("dr-smith-3");
  });

  it("gives a 0.1.x-style name a new ID next to an existing old folder", () => {
    ws = copyFixture();
    // "Jos" makes the ID "jos", which José's 0.1.x folder already uses.
    expect(trackPerson(ws.workspace, "Jos", { ladder: LADDER, as: "report" })).toBe("jos-2");
  });
});

describe("change 4: new IDs never reuse an archived person's ID", () => {
  it("uses the next free number and says an archived person has that ID", () => {
    ws = copyFixture();
    // archived/raj-patel is in the fixture.
    const result = trackPersonDetailed(ws.workspace, "Raj Patel", { ladder: LADDER, as: "report" });
    expect(result.id).toBe("raj-patel-2");
    expect(result.notices.join("\n")).toMatch(/archived person already has the ID "raj-patel"/);
  });

  it("also skips an ID that is only taken in archived/ after archiving", () => {
    ws = freshWorkspace();
    trackPerson(ws.workspace, "Sam Lee", { ladder: NEW_LADDER, as: "report" });
    archivePerson(ws.workspace, "Sam Lee");
    expect(trackPerson(ws.workspace, "Sam Lee", { ladder: NEW_LADDER, as: "report" })).toBe("sam-lee-2");
  });

  it("refuses --id that an archived person already has", () => {
    ws = copyFixture();
    expect(() => trackPerson(ws.workspace, "Raj", { ladder: LADDER, as: "report", id: "raj-patel" })).toThrow(/archived/);
  });
});

describe("change 5: IDs are compared in NFC and ignoring case", () => {
  it("treats a folder that differs only in case as taken", () => {
    ws = freshWorkspace();
    mkdirSync(join(ws.workspace, "Sam-Lee"));
    writeFileSync(join(ws.workspace, "Sam-Lee", "person.yaml"), `name: Samuel Lee\nladder: ${NEW_LADDER}\nas: report\n`);
    expect(trackPerson(ws.workspace, "Sam Lee", { ladder: NEW_LADDER, as: "report" })).toBe("sam-lee-2");
    expect(() => trackPerson(ws.workspace, "Sam", { ladder: NEW_LADDER, as: "report", id: "sam-lee" })).toThrow(/already/);
  });

  it("treats a decomposed (NFD) folder name as the same ID as its NFC form", () => {
    ws = freshWorkspace();
    const nfd = "josé";
    mkdirSync(join(ws.workspace, nfd));
    writeFileSync(join(ws.workspace, nfd, "person.yaml"), `name: José Old\nladder: ${NEW_LADDER}\nas: report\n`);
    expect(trackPerson(ws.workspace, "José", { ladder: NEW_LADDER, as: "report" })).toBe("josé-2");
  });

  it("keeps the -2 suffix within the length limit", () => {
    ws = freshWorkspace();
    const name = "b".repeat(80);
    expect(trackPerson(ws.workspace, name, { ladder: NEW_LADDER, as: "report" })).toBe("b".repeat(60));
    const second = trackPerson(ws.workspace, `${name}!`, { ladder: NEW_LADDER, as: "report" });
    expect(second).toBe(`${"b".repeat(58)}-2`);
  });
});
