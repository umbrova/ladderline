import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runCase } from "../../src/commands/case.js";
import { runExport } from "../../src/commands/export.js";
import { addCycle } from "../../src/core/cycles.js";
import { setUpCommand, type CommandSetup } from "../helpers/command.js";

let ws: CommandSetup;
beforeEach(() => void (ws = setUpCommand("0.1.x")));
afterEach(() => ws.cleanup());

const zips = () => readdirSync(ws.dir).filter((f) => f.endsWith(".zip"));
const refused = (pattern: RegExp) => {
  expect(process.exitCode).toBe(1);
  expect(ws.output.text()).toMatch(pattern);
  expect(zips()).toEqual([]);
  expect(existsSync(join(ws.dir, "cases"))).toBe(false);
};

describe("3. a review period that doesn't exist is an error", () => {
  it.each<[string, () => unknown]>([
    ["export", () => runExport({ cycle: "2026-Q11" })],
    ["export --person", () => runExport({ person: "Sarah Chen", cycle: "2026-Q11" })],
    ["case", () => runCase("Sarah Chen", { cycle: "2026-Q11", format: "md" })],
    ["case --all", () => runCase("", { cycle: "2026-Q11", format: "md", all: true })],
  ])("%s", async (_label, run) => {
    await run();
    refused(/"2026-Q11" isn't a defined cycle/);
    expect(ws.output.text()).toContain("Did you mean: 2026-Q1?");
  });

  it("even if old notes still name it after it was removed", async () => {
    writeFileSync(join(ws.workspace, "cycles.yaml"), "cycles: []\n");
    await runExport({ cycle: "2026-Q1" });
    refused(/"2026-Q1" isn't a defined cycle/);
  });
});

describe("3. an --as value that doesn't exist is an error", () => {
  it.each([true, false])("case (--all: %s)", async (all) => {
    await runCase(all ? "" : "Sarah Chen", { cycle: "2026-Q1", format: "md", all, as: "reprot" });
    refused(/"reprot" isn't a valid --as value/);
    expect(ws.output.text()).toContain("Did you mean: report?");
  });
});

describe("3. valid filters that match nothing say so, and write nothing", () => {
  beforeEach(() => addCycle(ws.workspace, "2027-Q1", "2027-01-01", "2027-03-31"));

  it.each<[string, Parameters<typeof runExport>[0]]>([
    ["--cycle", { cycle: "2027-Q1" }],
    ["--since", { since: "2030-01-01" }],
    ["--person and --cycle", { person: "Sarah Chen", cycle: "2027-Q1" }],
  ])("export %s", async (_label, filters) => {
    await runExport(filters);
    refused(/No notes match .*no zip was written/);
  });

  it("export still names someone left out because their person.yaml is broken", async () => {
    writeFileSync(join(ws.workspace, "sarah-chen", "person.yaml"), "name: Sarah Chen\n");
    await runExport({ cycle: "2027-Q1" });
    refused(/sarah-chen\/person\.yaml is missing/);
  });

  it("case --all --as with nobody in that relationship", async () => {
    await runCase("", { cycle: "2026-Q1", format: "md", all: true, as: "mentee" });
    refused(/No one is tracked as mentee/);
  });

  it("case --all when nobody has notes in the period", async () => {
    await runCase("", { cycle: "2027-Q1", format: "md", all: true });
    refused(/No cases were written/);
  });

  it("but one person with no notes is still a match for --person alone", async () => {
    writeFileSync(join(ws.workspace, "cycles.yaml"), "cycles: []\n");
    await runExport({ person: "Sarah Chen" });
    expect(zips()).toHaveLength(1);
  });
});

describe("4. case --format accepts only docx and md", () => {
  it.each(["pdf", "PDF", "html", "Docx", ""])("refuses %j", async (format) => {
    await runCase("Sarah Chen", { cycle: "2026-Q1", format });
    await runCase("", { cycle: "2026-Q1", format, all: true });
    refused(/isn't a format case can write/);
    expect(ws.output.text()).toMatch(/docx.*md/);
  });
});
