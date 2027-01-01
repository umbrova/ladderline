import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { load as parseYaml } from "js-yaml";
import { addCycle } from "../../src/core/cycles.js";
import { addNote } from "../../src/core/notes.js";
import { trackPerson } from "../../src/core/people.js";
import { setUpCommand, type CommandSetup } from "../helpers/command.js";
import { NEW_LADDER } from "../helpers/workspaces.js";

const fake = vi.hoisted(() => ({ terminal: true, answers: [] as string[], questions: [] as string[] }));
const ask = async (q: string) => {
  fake.questions.push(q);
  return fake.answers.shift() ?? "";
};
vi.mock("../../src/commands/terminal.js", () => ({ isInteractive: () => fake.terminal }));
vi.mock("../../src/commands/prompt.js", () => ({
  ask,
  confirm: async (q: string) => /^y/i.test(await ask(q)),
  confirmByTyping: async (q: string, text: string) => (await ask(q)) === text,
}));
const { runTrack } = await import("../../src/commands/track.js");
const { runEdit } = await import("../../src/commands/edit.js");
const { runNote } = await import("../../src/commands/note.js");
const { runNoteDelete } = await import("../../src/commands/note-delete.js");
const { runNotagList } = await import("../../src/commands/notag.js");
const { runCase } = await import("../../src/commands/case.js");
const { runExport } = await import("../../src/commands/export.js");
const { runUntrack } = await import("../../src/commands/untrack.js");

let ws: CommandSetup;
const options = { ladder: NEW_LADDER, as: "report" };
const track = (name: string, extra = {}) => trackPerson(ws.workspace, name, { ...options, ...extra });
const person = (id: string) => parseYaml(readFileSync(join(ws.workspace, id, "person.yaml"), "utf8"));
const snapshot = () => readdirSync(ws.dir, { recursive: true }).sort();

beforeEach(() => {
  ws = setUpCommand("new");
  Object.assign(fake, { terminal: true, answers: [], questions: [] });
});
afterEach(() => ws.cleanup());

describe("2. track with a name that's already taken", () => {
  const FIRST = "If they have exactly the same name, press Enter:";
  const DETAIL = "How will you tell them apart? Type a team, job or city, or their email (Enter to cancel):";
  const ADD = (name: string) => `Add a new person called "${name}"?`;
  const people = () => readdirSync(ws.workspace).filter((f) => existsSync(join(ws.workspace, f, "person.yaml"))).sort();

  it("in a terminal, asks for the full name first, without showing an ID", async () => {
    track("Demo Person");
    fake.answers = ["Demo Person Rao"];
    await runTrack("Demo Person", options);
    expect(ws.output.text()).toContain('"Demo Person" is already on your list.\nIf this is someone else with a longer name, type their full name.\n');
    expect(fake.questions).toEqual([FIRST]);
    expect(ws.output.text()).toContain("Added Demo Person Rao.");
    expect(ws.output.text()).not.toMatch(/\bID\b|demo-person/);
    expect(person("demo-person-rao")).toEqual({ name: "Demo Person Rao", ...options });
  });

  it("asks before adding a name that shares no word with the original, and on no goes back to the first question", async () => {
    track("Demo Person");
    fake.answers = ["Mobile team", "", "", "Mobile team"];
    await runTrack("Demo Person", options);
    expect(fake.questions).toEqual([FIRST, ADD("Mobile team"), FIRST, DETAIL]);
    expect(people()).toEqual(["demo-person", "demo-person-2"]);
    expect(person("demo-person-2")).toEqual({ name: "Demo Person", about: "Mobile team", ...options });
    expect(ws.output.text()).toContain("Added Demo Person (Mobile team).");
  });

  it("adds that name on yes", async () => {
    track("Demo Person");
    fake.answers = ["Asha Rao", "y"];
    await runTrack("Demo Person", options);
    expect(people()).toEqual(["asha-rao", "demo-person"]);
    expect(ws.output.text()).toContain("Added Asha Rao.");
  });

  it.each([
    ["dEMO-Rao", 1],
    ["Demography Team", 2],
    ["demo@example.com", 2],
  ])("whole words count, in any case, and an email is never taken for a name: %s", async (answer, questions) => {
    track("Demo Person");
    fake.answers = [answer, "y"];
    await runTrack("Demo Person", options);
    expect(fake.questions).toHaveLength(questions);
  });

  it("typing the same name again is the same as pressing Enter", async () => {
    track("Demo Person");
    fake.answers = ["demo  person", "Pune"];
    await runTrack("Demo Person", options);
    expect(fake.questions).toEqual([FIRST, DETAIL]);
    expect(person("demo-person-2")).toEqual({ name: "Demo Person", about: "Pune", ...options });
  });

  it("a full name that is taken too starts again with that name", async () => {
    track("Demo Person");
    track("Demo Rao");
    fake.answers = ["Demo Rao", "", "Pune"];
    await runTrack("Demo Person", options);
    expect(ws.output.text()).toContain('"Demo Rao" is already on your list.');
    expect(person("demo-rao-2")).toEqual({ name: "Demo Rao", about: "Pune", ...options });
  });

  it("saves the answer as an email if it looks like one", async () => {
    track("Priya");
    fake.answers = ["", "p2@example.com"];
    await runTrack("Priya", options);
    expect(person("priya-2")).toEqual({ name: "Priya", email: "p2@example.com", ...options });
    expect(ws.output.text()).toContain("Added Priya (p2@example.com).");
  });

  it("asks only the last question again when its answer can't be used", async () => {
    track("Priya", { email: "p1@example.com", about: "Pune" });
    fake.answers = ["", "P1@example.com", "p2@", "x".repeat(81), "pune", "Delhi"];
    await runTrack("Priya", options);
    expect(fake.questions).toEqual([FIRST, DETAIL, DETAIL, DETAIL, DETAIL, DETAIL]);
    expect(ws.output.text()).toMatch(/already used by[\s\S]*isn't a valid email[\s\S]*at most 80[\s\S]*Another Priya already has "pune"/);
    expect(person("priya-2")).toMatchObject({ about: "Delhi" });
  });

  it("keeps an About line from the command when the full name is typed", async () => {
    track("Priya", { about: "Pune" });
    fake.answers = ["Priya Sharma"];
    await runTrack("Priya", { ...options, about: "Pune" });
    expect(person("priya-sharma")).toEqual({ name: "Priya Sharma", about: "Pune", ...options });
    expect(ws.output.text()).toContain("Added Priya Sharma (Pune).");
  });

  it("shows the answer that tells them apart, not an About line they share", async () => {
    track("Priya", { about: "Pune" });
    fake.answers = ["", "p2@example.com"];
    await runTrack("Priya", { ...options, about: "Pune" });
    expect(ws.output.text()).toContain("Added Priya (p2@example.com).");
  });

  it("Enter twice cancels, and nothing changes", async () => {
    track("Priya");
    const before = snapshot();
    await runTrack("Priya", options);
    expect(fake.questions).toHaveLength(2);
    expect(ws.output.text()).toContain("Nothing changed");
    expect(snapshot()).toEqual(before);
  });

  it("doesn't ask anything when the ladder or --as is wrong, or when details were given", async () => {
    track("Priya");
    await runTrack("Priya", { ...options, ladder: "nope.yaml" });
    await runTrack("Priya", { ...options, as: "nope" });
    expect(ws.output.text()).toMatch(/nope\.yaml[\s\S]*--as/);
    await runTrack("Priya", { ...options, about: "Designer, Pune" });
    expect(fake.questions).toEqual([]);
    expect(existsSync(join(ws.workspace, "priya-2"))).toBe(true);
  });

  it("in a script, shows an error with an example", async () => {
    fake.terminal = false;
    track("Priya");
    await runTrack("Priya", options);
    expect(process.exitCode).toBe(1);
    expect(fake.questions).toEqual([]);
    expect(ws.output.text()).toMatch(/ladderline track "Priya" --about "/);
  });
});

describe("3. edit", () => {
  it("says what changed", async () => {
    track("Meera Joshi");
    await runEdit("Meera", { email: "m@example.com", about: "Designer, Pune" });
    expect(ws.output.text()).toMatch(/"Meera" matched Meera Joshi\n.*Updated "Meera Joshi": email is now "m@example\.com", About line is now "Designer, Pune"/);
    expect(person("meera-joshi")).toEqual({ name: "Meera Joshi", email: "m@example.com", about: "Designer, Pune", ...options });
    await runEdit("Meera", { email: "" });
    expect(person("meera-joshi")).toEqual({ name: "Meera Joshi", about: "Designer, Pune", ...options });
  });

  it("needs something to change", async () => {
    track("Meera");
    await runEdit("Meera", {});
    expect(process.exitCode).toBe(1);
    expect(ws.output.text()).toMatch(/--name, --email or --about/);
  });
});

/** Every command that takes a person, and a check that it really acted on Meera Rao. */
const commands: Array<[string, (ref: string) => unknown, () => boolean]> = [
  ["note", (ref) => runNote(ref, "picked", { notag: true, date: "2026-02-20" }), () => existsSync(join(ws.workspace, "meera-rao", "2026-02-20-notag.md"))],
  ["note-delete", (ref) => runNoteDelete(ref, { date: "2026-02-10", tag: "reliability" }), () => !existsSync(join(ws.workspace, "meera-rao", "2026-02-10-reliability.md"))],
  ["notag list", (ref) => runNotagList({ person: ref }), () => ws.output.text().includes("rao untagged")],
  ["case", (ref) => runCase(ref, { cycle: "2026-Q1", format: "md" }), () => existsSync(join(ws.dir, "cases", "2026-Q1", "meera-rao.md"))],
  ["export", (ref) => runExport({ person: ref }), () => existsSync(join(ws.dir, "ladderline-export-meera-rao.zip"))],
  ["edit", (ref) => runEdit(ref, { about: "Picked" }), () => (person("meera-rao") as { about: string }).about === "Picked"],
  ["untrack", (ref) => runUntrack(ref, {}), () => existsSync(join(ws.workspace, "archived", "meera-rao"))],
];

function twoMeeras(): void {
  addCycle(ws.workspace, "2026-Q1", "2026-01-01", "2026-03-31");
  track("Meera Joshi", { about: "Designer, Pune", email: "mj@example.com" });
  track("Meera Rao", { email: "rao@example.com" });
  addNote(ws.workspace, "Meera Rao", { tag: "reliability", date: "2026-02-10", text: "x" });
  addNote(ws.workspace, "Meera Rao", { notag: true, date: "2026-02-11", text: "rao untagged" });
}

describe.each(commands)("4 and 5. %s", (name, run, worked) => {
  it("finds someone by email, and says who", async () => {
    twoMeeras();
    fake.answers = ["y"];
    await run("rao@example.com");
    expect(ws.output.text()).toMatch(/"rao@example\.com".*Meera Rao/);
    expect(worked()).toBe(true);
  });

  it("in a terminal, lets you pick from a numbered list", async () => {
    twoMeeras();
    fake.answers = ["7", "2", "y"];
    await run("Meera");
    expect(ws.output.text()).toContain("1. Meera Joshi — Designer, Pune\n");
    expect(ws.output.text()).toContain("2. Meera Rao — rao@example.com");
    expect(ws.output.text()).not.toMatch(/ID: meera-joshi/);
    expect(worked()).toBe(true);
  });

  it("Enter cancels", async () => {
    twoMeeras();
    const before = snapshot();
    await run("Meera");
    expect(fake.questions).toHaveLength(1);
    expect(ws.output.text()).toContain("Nothing changed");
    expect(snapshot()).toEqual(before);
  });

  it("in a script, lists them, changes nothing and fails", async () => {
    twoMeeras();
    fake.terminal = false;
    const before = snapshot();
    await run("Meera");
    expect(process.exitCode).toBe(1);
    expect(fake.questions).toEqual([]);
    expect(ws.output.text()).toMatch(/Meera Joshi — Designer, Pune[\s\S]*Meera Rao — rao@example\.com/);
    expect(snapshot()).toEqual(before);
  });
});

describe("untrack --purge", () => {
  it("never accepts a partial name, in a terminal too", async () => {
    track("Meera Joshi");
    fake.answers = ["Meera Joshi"];
    await runUntrack("Meera", { purge: true });
    expect(process.exitCode).toBe(1);
    expect(fake.questions).toEqual([]);
    expect(existsSync(join(ws.workspace, "meera-joshi"))).toBe(true);
  });

  it("lets you pick, and still asks you to type the confirmation", async () => {
    track("Priya", { about: "Designer, Pune" });
    track("Priya", { about: "Accountant, Delhi" });
    fake.answers = ["2", "yes"];
    await runUntrack("Priya", { purge: true });
    expect(existsSync(join(ws.workspace, "priya-2"))).toBe(true);
    fake.answers = ["2", "priya-2"];
    await runUntrack("Priya", { purge: true });
    expect(existsSync(join(ws.workspace, "priya-2"))).toBe(false);
    expect(existsSync(join(ws.workspace, "priya"))).toBe(true);
  });
});
