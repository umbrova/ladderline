import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { trackPerson } from "../../src/core/people.js";
import { addNote, listNotes } from "../../src/core/notes.js";
import { buildInsights } from "../../src/core/insights.js";
import { seedDemoData } from "../../src/core/demo.js";
import { listCycles } from "../../src/core/cycles.js";
import { localToday } from "../../src/core/dates.js";
import { freshWorkspace, NEW_LADDER, type TempWorkspace } from "../helpers/workspaces.js";

// 11:00 UTC on 1 March 2026 is already 2 March in Kiritimati (UTC+14) and
// still 28 February at UTC-12. The UTC date is 1 March in both.
const INSTANT = new Date("2026-03-01T11:00:00Z");
const CASES = [
  ["Pacific/Kiritimati", "2026-03-02"],
  ["Etc/GMT+12", "2026-02-28"],
] as const;

let ws: TempWorkspace;
let originalTz: string | undefined;

beforeEach(() => {
  originalTz = process.env.TZ;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(INSTANT);
});

afterEach(() => {
  vi.useRealTimers();
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
  ws?.cleanup();
});

describe.each(CASES)("10. today is the computer's local date (TZ=%s)", (tz, localDate) => {
  beforeEach(() => {
    process.env.TZ = tz;
  });

  it(`localToday() is ${localDate}`, () => {
    expect(localToday()).toBe(localDate);
  });

  it("a note without --date is dated today, local time", () => {
    ws = freshWorkspace();
    trackPerson(ws.workspace, "Sarah Chen", { ladder: NEW_LADDER, as: "report" });
    const { path } = addNote(ws.workspace, "Sarah Chen", { tag: "reliability", text: "x" });
    expect(path).toMatch(new RegExp(`${localDate}-reliability\\.md$`));
    expect(readFileSync(path, "utf8")).toContain(`date: '${localDate}'`);
  });

  it("a note logged today is 0 days old in the insights, not -1 or 1", () => {
    ws = freshWorkspace();
    trackPerson(ws.workspace, "Sarah Chen", { ladder: NEW_LADDER, as: "report" });
    addNote(ws.workspace, "Sarah Chen", { tag: "reliability", date: localDate, text: "x" });
    // 30 days before local today must count as stale, 29 days must not.
    const day = (offset: number) => {
      const d = new Date(`${localDate}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + offset);
      return d.toISOString().slice(0, 10);
    };
    addNote(ws.workspace, "Sarah Chen", { tag: "mentorship", date: day(-29), text: "x" });
    addNote(ws.workspace, "Sarah Chen", { tag: "technical-direction", date: day(-30), text: "x" });
    const stale = buildInsights(ws.workspace).goingStale.filter((s) => s.daysSinceLastNote !== null);
    expect(stale.map((s) => [s.tagName, s.daysSinceLastNote])).toEqual([["Technical Direction", 30]]);
  });

  it("the demo seed counts its days from today, local time", () => {
    ws = freshWorkspace();
    seedDemoData(ws.workspace);
    const latest = listNotes(ws.workspace, "Demo Person").map((n) => n.frontmatter.date).sort().at(-1);
    const expected = new Date(`${localDate}T12:00:00Z`);
    expected.setUTCDate(expected.getUTCDate() - 3);
    expect(latest).toBe(expected.toISOString().slice(0, 10));
    const [cycle] = listCycles(ws.workspace);
    expect(cycle.start < localDate && localDate < cycle.end).toBe(true);
  });
});
