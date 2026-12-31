import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { buildCaseData, buildPromptText, formatCaseAsMarkdown } from "../../src/core/case.js";
import { renderCaseAsDocx } from "../../src/core/case-docx.js";
import { addCycle } from "../../src/core/cycles.js";
import { trackPerson } from "../../src/core/people.js";
import { freshWorkspace, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

let ws: TempWorkspace;
beforeEach(() => {
  ws = freshWorkspace();
  trackPerson(ws.workspace, "Sarah Chen", { ladder: NEW_LADDER, as: "report" });
  addCycle(ws.workspace, "2026-Q1", "2026-01-01", "2026-03-31");
});
afterEach(() => ws.cleanup());

const note = (date: string) =>
  writeFileSync(join(ws.workspace, "sarah-chen", `${date}.md`), `---\ndate: ${date}\ntag: mentorship\ncycle: 2026-Q1\n---\nText.\n`);

async function lastLines(): Promise<string[]> {
  const data = buildCaseData(ws.workspace, "Sarah Chen", "2026-Q1");
  const xml = new AdmZip(await renderCaseAsDocx(data)).readAsText("word/document.xml");
  const paragraphs = xml.split("</w:p>").map((p) => p.replace(/<[^>]+>/g, "")).filter((p) => p.trim() !== "");
  return [formatCaseAsMarkdown(data).split("\n").at(-1)!, paragraphs.at(-1)!, buildPromptText(data).trim().split("\n").at(-1)!];
}

describe("5. the last line of a case is true", () => {
  it.each([
    [["2026-02-10"], "Generated from 1 note dated 2026-01-01 to 2026-03-31."],
    [["2026-02-10", "2026-02-11"], "Generated from 2 notes dated 2026-01-01 to 2026-03-31."],
    [["2026-02-10", "2026-02-11", "2026-04-05"], "Generated from 3 notes: 2 dated 2026-01-01 to 2026-03-31, and 1 dated outside that period but marked 2026-Q1."],
    [["2025-12-30", "2026-04-05"], "Generated from 2 notes dated outside 2026-01-01 to 2026-03-31 but marked 2026-Q1."],
  ])("for notes dated %j", async (dates, expected) => {
    dates.forEach(note);
    expect(await lastLines()).toEqual([expected, expected, expected]);
  });
});
