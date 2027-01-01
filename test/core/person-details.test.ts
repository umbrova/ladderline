import { describe, it, expect, afterEach } from "vitest";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { load as parseYaml } from "js-yaml";
import { archivePerson, editPerson, listTrackedPeople, personLabels, resolvePerson, trackPerson, trackPersonDetailed } from "../../src/core/people.js";
import { addNote } from "../../src/core/notes.js";
import { addCycle } from "../../src/core/cycles.js";
import { buildCaseData, buildPromptText, formatCaseAsMarkdown } from "../../src/core/case.js";
import { renderCaseAsDocx } from "../../src/core/case-docx.js";
import { buildExportZip } from "../../src/core/export.js";
import { listWorkspaceWarnings } from "../../src/core/warnings.js";
import { EmailTakenError, LadderlineError, PersonAlreadyTrackedError } from "../../src/core/errors.js";
import AdmZip from "adm-zip";
import { copyFixture, freshWorkspace, LADDER, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

let ws: TempWorkspace;
afterEach(() => ws?.cleanup());

const base = { ladder: NEW_LADDER, as: "report" };
const track = (name: string, extra: { email?: string; about?: string; id?: string } = {}) => trackPerson(ws.workspace, name, { ...base, ...extra });
const yamlPath = (id: string) => join(ws.workspace, id, "person.yaml");
const yaml = (id: string) => readFileSync(yamlPath(id), "utf8");
const record = (ref: string) => resolvePerson(ws.workspace, ref).record;

describe("1. person.yaml can have an email and an About line", () => {
  it("track saves them, and leaves them out when they aren't given", () => {
    ws = freshWorkspace();
    track("Meera Joshi", { email: " meera@example.com ", about: " Designer, Pune " });
    expect(parseYaml(yaml("meera-joshi"))).toEqual({ name: "Meera Joshi", email: "meera@example.com", about: "Designer, Pune", ...base });
    track("Ravi", { email: "", about: "" });
    expect(parseYaml(yaml("ravi"))).toEqual({ name: "Ravi", ...base });
  });

  it("existing files work unchanged", () => {
    ws = copyFixture();
    const before = yaml("sarah-chen");
    expect(record("Sarah Chen")).toEqual({ name: "Sarah Chen", ladder: LADDER, as: "report" });
    expect(yaml("sarah-chen")).toBe(before);
  });

  it("a hand-written file with an odd email or about still works", () => {
    ws = freshWorkspace();
    track("Ravi");
    writeFileSync(yamlPath("ravi"), `name: Ravi\nladder: ${NEW_LADDER}\nas: report\nemail: [a, b]\nabout: |\n  Sales\n  Delhi\n`);
    expect(record("Ravi")).toEqual({ name: "Ravi", ...base, about: "Sales Delhi" });
  });

  it.each(["meera", "meera@", "@example.com", "a b@example.com", "a@example.com\nname: x", "id:a@example.com"])("refuses the email %j", (email) => {
    ws = freshWorkspace();
    expect(() => track("Meera", { email })).toThrow(/isn't a valid email/);
    expect(existsSync(join(ws.workspace, "meera"))).toBe(false);
  });

  it.each([["two lines", "a\nb"], ["too long", "x".repeat(81)], ["an email address", "Pune, meera@example.com"]])("refuses an About line with %s", (_label, about) => {
    ws = freshWorkspace();
    expect(() => track("Meera", { about })).toThrow(LadderlineError);
    expect(existsSync(join(ws.workspace, "meera"))).toBe(false);
  });

  it("two active people can't have the same email, whatever the letter case", () => {
    ws = freshWorkspace();
    track("Meera Joshi", { email: "meera@example.com" });
    expect(() => track("Someone Else", { email: "MEERA@example.com" })).toThrow(EmailTakenError);
    expect(() => track("Someone Else", { email: "MEERA@example.com", id: "other" })).toThrow(/Meera Joshi/);
    expect(readdirSync(ws.workspace)).not.toContain("someone-else");
    archivePerson(ws.workspace, "Meera Joshi");
    track("Someone Else", { email: "meera@example.com" });
  });

  it("warns when files edited by hand share an email", () => {
    ws = freshWorkspace();
    track("Meera", { email: "m@example.com" });
    track("Ravi");
    expect(listWorkspaceWarnings(ws.workspace)).toEqual([]);
    writeFileSync(yamlPath("ravi"), `name: Ravi\nemail: M@example.com\nladder: ${NEW_LADDER}\nas: report\n`);
    const [warning] = listWorkspaceWarnings(ws.workspace);
    expect(warning).toMatchObject({ file: "ravi/person.yaml", message: expect.stringMatching(/same email as "Meera"/) });
  });
});

describe("2. a name that's already taken", () => {
  it("needs an email or an About line, and the ID is made automatically", () => {
    ws = freshWorkspace();
    track("Priya", { about: "Designer, Pune" });
    const result = trackPersonDetailed(ws.workspace, "priya", { ...base, about: "Accountant, Delhi" });
    expect(result).toEqual({ id: "priya-2", notices: [] });
    expect(track("Priya", { email: "p3@example.com" })).toBe("priya-3");
  });

  it("is refused with an example that works, and --id isn't the first thing it says", () => {
    ws = freshWorkspace();
    track("Priya", { about: "Designer, Pune" });
    let error: PersonAlreadyTrackedError | undefined;
    try {
      track("Priya");
    } catch (err) {
      error = err as PersonAlreadyTrackedError;
    }
    expect(error).toBeInstanceOf(PersonAlreadyTrackedError);
    expect(error!.message).toContain('"Priya" is already tracked (Designer, Pune)');
    expect(error!.suggestion).toMatch(/full name.*--email or --about/s);
    expect(error!.suggestion).toMatch(/ladderline track "Priya" --about ".+" --ladder/);
    expect(`${error!.message}${error!.suggestion}`).not.toContain("--id");
    expect(readdirSync(ws.workspace)).not.toContain("priya-2");
  });

  it("isn't solved by an About line the other person already has", () => {
    ws = freshWorkspace();
    track("Priya", { about: "Designer, Pune" });
    expect(() => track("Priya", { about: "designer,  pune" })).toThrow(PersonAlreadyTrackedError);
  });

  it("--id still works without details", () => {
    ws = freshWorkspace();
    track("Priya");
    expect(track("Priya", { id: "priya-mobile" })).toBe("priya-mobile");
  });
});

describe("3. editPerson", () => {
  it("changes only what was asked, and never the folder, the notes or other lines", () => {
    ws = freshWorkspace();
    track("Meera");
    addNote(ws.workspace, "Meera", { tag: "reliability", date: "2026-02-10", text: "x" });
    writeFileSync(yamlPath("meera"), `\uFEFF# my notes on this file\r\nname: Meera # short\r\nladder: ${NEW_LADDER}\r\nas: report\r\nteam: [a, b] # kept\r\n`);
    const note = readFileSync(join(ws.workspace, "meera", "2026-02-10-reliability.md"), "utf8");

    const result = editPerson(ws.workspace, "Meera", { name: "Meera Joshi", email: "m@example.com", about: "Designer, Pune" });
    expect(result.person).toMatchObject({ id: "meera", record: { name: "Meera Joshi", email: "m@example.com", about: "Designer, Pune" } });
    expect(result.changed).toEqual(["name", "email", "about"]);
    expect(yaml("meera")).toBe(
      `\uFEFF# my notes on this file\r\nname: Meera Joshi\r\nemail: m@example.com\r\nabout: Designer, Pune\r\nladder: ${NEW_LADDER}\r\nas: report\r\nteam: [a, b] # kept\r\n`
    );
    expect(readdirSync(ws.workspace)).toContain("meera");
    expect(readFileSync(join(ws.workspace, "meera", "2026-02-10-reliability.md"), "utf8")).toBe(note);
  });

  it("an empty value clears email or about", () => {
    ws = freshWorkspace();
    track("Meera", { email: "m@example.com", about: "Designer, Pune" });
    expect(editPerson(ws.workspace, "Meera", { email: "" }).changed).toEqual(["email"]);
    expect(parseYaml(yaml("meera"))).toEqual({ name: "Meera", about: "Designer, Pune", ...base });
    editPerson(ws.workspace, "Meera", { about: " " });
    expect(parseYaml(yaml("meera"))).toEqual({ name: "Meera", ...base });
    expect(editPerson(ws.workspace, "Meera", { about: "" }).changed).toEqual([]);
  });

  it("replaces a value written over several lines", () => {
    ws = freshWorkspace();
    track("Meera");
    writeFileSync(yamlPath("meera"), `name: Meera\nabout: >\n  Designer,\n\n  Pune\nladder: ${NEW_LADDER}\nas: report\n`);
    editPerson(ws.workspace, "Meera", { about: "Team lead: Pune" });
    expect(parseYaml(yaml("meera"))).toEqual({ name: "Meera", about: "Team lead: Pune", ...base });
  });

  it("refuses a file it can't change safely, and leaves it alone", () => {
    ws = freshWorkspace();
    track("Meera");
    const flow = `{name: Meera, ladder: ${NEW_LADDER}, as: report}\n`;
    writeFileSync(yamlPath("meera"), flow);
    expect(() => editPerson(ws.workspace, "Meera", { about: "Designer" })).toThrow(/by hand/);
    expect(yaml("meera")).toBe(flow);
  });

  it.each([
    [{ name: " " }, /name/],
    [{ name: "!!!" }, /name/],
    [{ name: "id:x" }, /id:/],
    [{ name: "a\nb" }, /one line/],
    [{ email: "nope" }, /valid email/],
    [{ email: "ravi@example.com" }, /Ravi/],
    [{ about: "a\nb" }, /one/],
  ])("refuses %j", (changes, message) => {
    ws = freshWorkspace();
    track("Meera");
    track("Ravi", { email: "ravi@example.com" });
    const before = yaml("meera");
    expect(() => editPerson(ws.workspace, "Meera", changes)).toThrow(message);
    expect(yaml("meera")).toBe(before);
  });

  it("can keep someone's own email, in another letter case", () => {
    ws = freshWorkspace();
    track("Meera", { email: "m@example.com" });
    expect(editPerson(ws.workspace, "Meera", { email: "M@example.com" }).changed).toEqual(["email"]);
  });

  it("a name someone else has needs something to tell them apart", () => {
    ws = freshWorkspace();
    track("Priya");
    track("Meera");
    expect(() => editPerson(ws.workspace, "Meera", { name: "Priya" })).toThrow(/"Priya" is already tracked/);
    expect(editPerson(ws.workspace, "Meera", { name: "Priya", about: "Designer, Pune" }).person.id).toBe("meera");
    expect(() => editPerson(ws.workspace, "id:priya", { about: "Designer, Pune" })).toThrow(LadderlineError);
  });
});

describe("6. the email stays out of everything that gets shared", () => {
  const EMAIL = "meera.private@example.com";
  const unzip = (zip: AdmZip) => Object.fromEntries(new AdmZip(zip.toBuffer()).getEntries().map((e) => [e.entryName, e.getData().toString("utf8")]));

  function setUp(): void {
    ws = freshWorkspace();
    addCycle(ws.workspace, "2026-Q1", "2026-01-01", "2026-03-31");
    track("Meera", { email: EMAIL, about: "Designer, Pune" });
    track("Meera", { email: "meera.two@example.com" });
    addNote(ws.workspace, "id:meera", { tag: "reliability", date: "2026-02-10", text: "x" });
  }

  it("cases and prompt files", async () => {
    setUp();
    const data = buildCaseData(ws.workspace, EMAIL, "2026-Q1");
    expect(JSON.stringify(data)).not.toContain("@example.com");
    expect(formatCaseAsMarkdown(data) + buildPromptText(data)).not.toContain("@");
    const docx = unzip(new AdmZip(await renderCaseAsDocx(data)));
    expect(Object.values(docx).join()).not.toContain("@example.com");
  });

  it.each([{ person: EMAIL }, { cycle: "2026-Q1" }, { since: "2026-01-01" }])("a filtered export: %j", (filters) => {
    setUp();
    const files = unzip(buildExportZip(ws.workspace, filters));
    expect(JSON.stringify(files)).not.toContain("@example.com");
    expect(parseYaml(files["ladderline/meera/person.yaml"])).toEqual({ name: "Meera", about: "Designer, Pune", ...base });
  });

  it("even when it's also in a comment, or under another spelling", () => {
    setUp();
    writeFileSync(yamlPath("meera"), `{name: Meera, Email: ${EMAIL}, ladder: ${NEW_LADDER}, as: report} # was ${EMAIL}\n`);
    expect(JSON.stringify(unzip(buildExportZip(ws.workspace, { person: "id:meera" })))).not.toContain("@example.com");
  });

  it("a file with no email is copied exactly, and a full backup keeps the email", () => {
    setUp();
    track("Ravi");
    const odd = `# a comment\r\nname: Ravi\r\nladder: ${NEW_LADDER}\r\nas: report\r\n`;
    writeFileSync(yamlPath("ravi"), odd);
    expect(unzip(buildExportZip(ws.workspace, { person: "Ravi" }))["ladderline/ravi/person.yaml"]).toBe(odd);
    expect(unzip(buildExportZip(ws.workspace, {}))["ladderline/meera/person.yaml"]).toBe(yaml("meera"));
    expect(yaml("meera")).toContain(EMAIL);
  });
});

describe("8. people who share a name are told apart by About, or else email, or else ID", () => {
  it("labels", () => {
    ws = freshWorkspace();
    track("Priya", { about: "Designer, Pune", email: "p1@example.com" });
    track("Priya", { email: "p2@example.com" });
    track("Priya", { id: "priya-mobile" });
    track("Ravi", { about: "Sales" });
    expect(Object.fromEntries(personLabels(listTrackedPeople(ws.workspace)))).toEqual({
      priya: "Priya (Designer, Pune)",
      "priya-2": "Priya (p2@example.com)",
      "priya-mobile": "Priya (priya-mobile)",
      ravi: "Ravi",
    });
  });
});
