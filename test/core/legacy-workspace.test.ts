import { describe, it, expect, afterEach } from "vitest";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { archivePerson, purgePerson, listTrackedPeople } from "../../src/core/people.js";
import { buildCaseData, formatCaseAsMarkdown } from "../../src/core/case.js";
import { buildPersonOverview } from "../../src/core/overview.js";
import { buildTeamGrid } from "../../src/core/team-grid.js";
import { buildInsights } from "../../src/core/insights.js";
import { buildExportZip } from "../../src/core/export.js";
import { copyFixture, type TempWorkspace } from "../helpers/workspaces.js";

let ws: TempWorkspace;
afterEach(() => ws?.cleanup());

describe("1. a workspace from 0.1.x works unchanged", () => {
  it("builds a case, overview, team grid and insights from the old folders", () => {
    ws = copyFixture();
    const josCase = formatCaseAsMarkdown(buildCaseData(ws.workspace, "José", "2026-Q1"));
    expect(josCase).toContain("Wrote the RFC for the new search index.");
    expect(buildPersonOverview(ws.workspace, "sarah-chen").totalNotes).toBe(1);
    expect(buildTeamGrid(ws.workspace).rows.map((r) => r.id)).toEqual(["john-o-neil", "jos", "priya", "sarah-chen"]);
    expect(() => buildInsights(ws.workspace)).not.toThrow();
  });

  it("archives and purges old folders by name, keeping their folder names", () => {
    ws = copyFixture();
    archivePerson(ws.workspace, "José");
    expect(existsSync(join(ws.workspace, "archived", "jos", "person.yaml"))).toBe(true);
    purgePerson(ws.workspace, "John O'Neil");
    expect(existsSync(join(ws.workspace, "john-o-neil"))).toBe(false);
    expect(listTrackedPeople(ws.workspace).map((p) => p.id)).toEqual(["priya", "sarah-chen"]);
    // Leftovers are never touched by other commands.
    expect(existsSync(join(ws.workspace, "person.yaml"))).toBe(true);
  });

  it("exports every note file of a person, unchanged paths", () => {
    ws = copyFixture();
    const names = buildExportZip(ws.workspace, { person: "Sarah Chen" })
      .getEntries()
      .map((e) => e.entryName)
      .sort();
    expect(names).toEqual(
      [
        "ladderline/config.yaml",
        "ladderline/cycles.yaml",
        "ladderline/ladders/generic-ic-ladder.yaml",
        "ladderline/sarah-chen/2026-02-10-reliability.md",
        "ladderline/sarah-chen/2026-02-12-notag.md",
        "ladderline/sarah-chen/person.yaml",
      ].sort()
    );
    expect(readdirSync(ws.workspace)).toContain("sarah-chen");
  });
});
