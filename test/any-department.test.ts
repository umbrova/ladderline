import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInit } from "../src/commands/init.js";
import { buildCaseData } from "../src/core/case.js";
import { listLadders, loadLadder } from "../src/core/ladder.js";
import { listTrackedPeople, trackPerson } from "../src/core/people.js";
import { captureOutput } from "./helpers/console.js";
import { copyFixture, freshWorkspace, LADDER, type TempWorkspace } from "./helpers/workspaces.js";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

let ws: TempWorkspace;
const originalCwd = process.cwd();
afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  ws?.cleanup();
});

describe("13. the starting point works for any department", () => {
  it("any-role-ladder.yaml has the five skills, each with a current and next level", () => {
    ws = freshWorkspace();
    const { competencies } = loadLadder(ws.workspace, "any-role-ladder.yaml");
    expect(competencies.map((c) => [c.id, c.name])).toEqual([
      ["delivering-results", "Delivering results"],
      ["good-judgement", "Good judgement"],
      ["working-with-others", "Working with others"],
      ["helping-others-grow", "Helping others grow"],
      ["ownership", "Ownership"],
    ]);
    for (const c of competencies) {
      expect(c.current_level.length).toBeGreaterThan(10);
      expect(c.next_level.length).toBeGreaterThan(10);
    }
  });

  it("engineering-ladder.yaml is the old generic-ic-ladder.yaml, unchanged", () => {
    ws = copyFixture();
    const old = readFileSync(join(ws.workspace, "ladders", LADDER), "utf8").replaceAll("\r\n", "\n");
    const renamed = readFileSync(join(SRC, "templates", "engineering-ladder.yaml"), "utf8").replaceAll("\r\n", "\n");
    expect(renamed).toBe(old);
  });

  it("init adds both starter ladders, and the demo uses any-role-ladder.yaml", () => {
    ws = freshWorkspace();
    const folder = join(ws.dir, "ladderline", "new"); // a folder without a workspace of its own
    mkdirSync(folder);
    process.chdir(folder);
    const output = captureOutput();
    runInit({ demo: true });
    expect(output.text()).toContain("any-role-ladder.yaml");
    expect(output.text()).toContain("engineering-ladder.yaml");
    expect(listTrackedPeople(join(folder, "ladderline")).map((p) => p.record.ladder)).toEqual(["any-role-ladder.yaml"]);
  });

  it("an existing workspace keeps its own ladders and keeps working", () => {
    ws = copyFixture();
    trackPerson(ws.workspace, "New Person", { ladder: LADDER, as: "report" });
    expect(listLadders(ws.workspace)).toContain(LADDER);
    expect(listLadders(ws.workspace)).not.toContain("any-role-ladder.yaml");
    expect(buildCaseData(ws.workspace, "José", "2026-Q1").totalNotes).toBe(1);
  });

  it("no source file outside templates/ uses department-specific words", () => {
    const words = /engineer(?!ing-ladder\.yaml)|technical|software|developer|reliability|mentorship|\bRFC\b|caching|pipeline|codebase|generic-ic/i;
    const found: string[] = [];
    for (const e of readdirSync(SRC, { recursive: true, withFileTypes: true })) {
      // The fonts folder has the font's own licence, word for word.
      if (!e.isFile() || /templates|fonts/.test(e.parentPath)) continue;
      const path = join(e.parentPath, e.name);
      readFileSync(path, "utf8").split("\n").forEach((line, i) => {
        if (words.test(line)) found.push(`${path.slice(SRC.length)}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(found).toEqual([]);
  });
});
