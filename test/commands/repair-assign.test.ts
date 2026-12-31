import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { legacyLeftoverHint, setPersonField } from "../../src/core/repair.js";
import { trackPerson } from "../../src/core/people.js";
import { copyFixture, LADDER, type TempWorkspace } from "../helpers/workspaces.js";

const prompts = vi.hoisted(() => ({ answers: [] as string[], questions: [] as string[] }));
vi.mock("../../src/commands/prompt.js", () => ({
  ask: async (q: string) => (prompts.questions.push(q), prompts.answers.shift() ?? ""),
  confirm: async (q: string) => (prompts.questions.push(q), /^y/i.test(prompts.answers.shift() ?? "")),
  confirmByTyping: async () => false,
}));
const { runRepair } = await import("../../src/commands/repair.js");

let ws: TempWorkspace;
let originalCwd: string;
let output: string[];

const at = (...p: string[]) => join(ws.workspace, ...p);
const read = (...p: string[]) => readFileSync(at(...p), "utf8");
const printed = () => output.join("\n");
async function repair(...answers: string[]) {
  prompts.answers = answers;
  await runRepair();
}

const ROOT_1 = "2026-02-05-reliability.md";
const ROOT_2 = "2026-02-06-notag.md";
const LADDERS_1 = "2026-02-03-mentorship.md";
const ARCHIVED_1 = "2026-01-20-reliability.md";

beforeEach(() => {
  originalCwd = process.cwd();
  ws = copyFixture();
  process.chdir(ws.dir);
  prompts.answers = [];
  prompts.questions = [];
  output = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void output.push(args.join(" ")));
  }
  // Notes only: nobody's person.yaml is left in any of the three places.
  for (const place of ["", "ladders", "archived"]) unlinkSync(at(place, "person.yaml"));
});

afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  process.exitCode = undefined;
  ws.cleanup();
});

describe("repair assigns notes left without a person.yaml", () => {
  it("lists them, asks for a person and then which notes, until none are left, and the pointer goes away", async () => {
    const before = read(ROOT_1);
    expect(legacyLeftoverHint(ws.workspace)).toMatch(/ladderline repair/);
    await repair("Sarah Chen", "1", "y", "id:priya", "all", "y", "Priya", "all", "y", "José", "all", "y");

    expect(printed()).toContain("2026-02-05  Arun rebuilt the alerting dashboards.");
    expect(read("sarah-chen", ROOT_1)).toBe(before.replace("person: ''", "person: sarah-chen"));
    expect(read("priya", ROOT_2)).toMatch(/^person: priya$/m);
    expect(existsSync(at("priya", LADDERS_1))).toBe(true);
    expect(existsSync(at("jos", ARCHIVED_1))).toBe(true);
    for (const p of [[ROOT_1], [ROOT_2], ["ladders", LADDERS_1], ["archived", ARCHIVED_1]]) expect(existsSync(at(...p))).toBe(false);
    expect(existsSync(at("README.md"))).toBe(true);
    expect(existsSync(at("ladders", LADDER))).toBe(true);
    expect(legacyLeftoverHint(ws.workspace)).toBeUndefined();
  });

  it("never overwrites: uses a free file name", async () => {
    writeFileSync(at("priya", ROOT_1), "mine");
    writeFileSync(at("priya", ROOT_1.replace(".md", "-2.md")), "mine too");
    await repair("Priya", "1", "y");
    expect(read("priya", ROOT_1)).toBe("mine");
    expect(read("priya", ROOT_1.replace(".md", "-2.md"))).toBe("mine too");
    expect(read("priya", ROOT_1.replace(".md", "-3.md"))).toContain("Arun rebuilt");
    expect(printed()).toContain("2026-02-05-reliability-3.md");
  });

  it("changes nothing when I stop, or say no", async () => {
    const before = readdirSync(ws.workspace, { recursive: true }).sort();
    await repair("");
    await repair("Priya", "all", "n", "");
    await repair("Priya", "none", "");
    expect(readdirSync(ws.workspace, { recursive: true }).sort()).toEqual(before);
    expect(legacyLeftoverHint(ws.workspace)).toMatch(/ladderline repair/);
  });

  it("asks again after an unknown or ambiguous person, or an unreadable selection", async () => {
    trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile" });
    await repair("Nobody", "Priya", "id:priya-mobile", "7", "id:priya-mobile", "1", "y");
    expect(printed()).toMatch(/"Nobody" isn't tracked/);
    expect(printed()).not.toMatch(/Run "ladderline repair"/);
    expect(printed()).toMatch(/Pick one by ID, for example: id:priya-mobile/);
    expect(printed()).toMatch(/"7" isn't a list of note numbers/);
    expect(existsSync(at("priya-mobile", ROOT_1))).toBe(true);
    expect(process.exitCode).toBeUndefined();
  });

  it("also offers notes that stay behind when their location's person moves out", async () => {
    writeFileSync(at("person.yaml"), `name: அருண்\nladder: ${LADDER}\nas: report\n`);
    unlinkSync(at("ladders", LADDERS_1));
    unlinkSync(at("archived", ARCHIVED_1));
    await repair("1", "y", "Priya", "all", "y");
    expect(existsSync(at("அருண்", ROOT_1))).toBe(true);
    expect(existsSync(at("priya", ROOT_2))).toBe(true);
    expect(legacyLeftoverHint(ws.workspace)).toBeUndefined();
  });

  it("doesn't assign notes next to a broken person.yaml, and says to fix it", async () => {
    writeFileSync(at("person.yaml"), 'name: "oops\n');
    await repair("", "");
    expect(printed()).toMatch(/person\.yaml isn't valid YAML.*[Ff]ix/s);
    expect(existsSync(at(ROOT_1))).toBe(true);
  });

  it("leaves a note that isn't UTF-8 where it is, rather than damage its text", async () => {
    const latin1 = Buffer.from("---\nperson: ''\ndate: '2026-02-05'\n---\nCaf\xe9.\n", "latin1");
    writeFileSync(at(ROOT_1), latin1);
    await repair("Priya", "1", "y", "");
    expect(readFileSync(at(ROOT_1)).equals(latin1)).toBe(true);
    expect(printed()).toMatch(/2026-02-05-reliability\.md.*UTF-8/);
  });

  it("changes only the person: field when line endings are mixed", () => {
    const raw = "---\nperson: ''\r\ndate: '2026-02-05'\n---\r\nA\rB\n";
    expect(setPersonField(raw, "priya")).toBe(raw.replace("person: ''", "person: priya"));
  });
});
