import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

// Runs the real dashboard front end (src/dashboard/public/app.js) in a VM
// with a tiny fake DOM. Every innerHTML the script sets is recorded, and
// every API response comes from the fake API passed in.

const XSS = "<img src=x onerror=alert(1)>";
const ESCAPED_XSS = "&lt;img src=x onerror=alert(1)&gt;";
// Text that would break out of a double-quoted attribute if left unescaped.
const ATTR_BREAK = `x" onmouseover="alert(2)`;
const ESCAPED_ATTR_BREAK = "x&quot; onmouseover=&quot;alert(2)";

const appJs = readFileSync(fileURLToPath(new URL("../../src/dashboard/public/app.js", import.meta.url)), "utf8");

type FakeApi = (path: string) => unknown;

function fakeElement(id: string, written: string[]) {
  let html = "";
  return {
    id,
    dataset: {} as Record<string, string>,
    style: {} as Record<string, string>,
    title: "",
    onclick: null as unknown,
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {},
    querySelectorAll: () => [],
    click() {},
    get innerHTML() {
      return html;
    },
    set innerHTML(value: string) {
      html = value;
      written.push(value);
    },
  };
}

const hostileApi: FakeApi = (path) => {
  if (path === "/api/people") {
    return {
      people: [{ id: ATTR_BREAK, name: `${XSS}${ATTR_BREAK}`, label: `${XSS}${ATTR_BREAK}`, detail: XSS, ladder: XSS, as: XSS }],
      warnings: [{ file: XSS, message: XSS, suggestion: XSS }],
    };
  }
  if (path.startsWith("/api/people/") && path.endsWith("/overview")) {
    if (path.includes("missing")) return { error: `No tracked person with ID "${XSS}"` };
    return {
      id: XSS,
      personName: XSS,
      label: XSS,
      ladderName: XSS,
      totalNotes: 1,
      problems: [{ file: XSS, message: XSS, suggestion: XSS }],
      sections: [
        { tagId: XSS, tagName: XSS, noteCount: 1, lastDate: XSS, latestSnippet: XSS },
        { tagId: "empty", tagName: XSS, noteCount: 0 },
      ],
    };
  }
  if (path === "/api/team-grid") {
    return {
      tags: [{ id: "t1", name: XSS }],
      rows: [
        { id: XSS, name: XSS, label: XSS, cells: { t1: { noteCount: 2, lastDate: XSS } } },
        { id: XSS, name: XSS, label: XSS, cells: {}, problem: XSS },
      ],
    };
  }
  if (path === "/api/notes") {
    return [
      { personId: XSS, personName: XSS, personLabel: XSS, filename: XSS, file: XSS, tag: XSS, tagName: XSS, date: XSS, cycle: XSS, body: `${XSS}\nsecond line` },
      { personId: XSS, personName: XSS, personLabel: XSS, filename: XSS, file: XSS, body: XSS, problem: { message: XSS, suggestion: XSS } },
    ];
  }
  if (path === "/api/insights") {
    return {
      coverage: { total: 1, withEvidence: 1, percent: 100 },
      goingStale: [{ personId: XSS, personName: XSS, personLabel: XSS, tagName: XSS, daysSinceLastNote: null }],
      cadence: [{ week: XSS, count: 1 }],
      cycleReadiness: [{ cycleName: XSS, readyCount: 0, totalPeople: 1 }],
    };
  }
  throw new Error(`unexpected fetch ${path}`);
};

async function runDashboardScript(api: FakeApi, firstPersonId: string) {
  const written: string[] = [];
  const fetched: string[] = [];
  const elements = new Map<string, ReturnType<typeof fakeElement>>();
  const element = (id: string) => {
    if (!elements.has(id)) elements.set(id, fakeElement(id, written));
    return elements.get(id)!;
  };

  const context = vm.createContext({
    console,
    URLSearchParams,
    setTimeout,
    encodeURIComponent,
    document: {
      querySelectorAll: () => [],
      querySelector: (sel: string) => element(sel),
      getElementById: (id: string) => element(id),
    },
    fetch: async (url: string) => {
      fetched.push(url);
      if (url.startsWith("/docs/")) {
        return { ok: false, json: async () => ({}), text: async () => "" };
      }
      const body = api(decodeURIComponent(url.split("?")[0]));
      return { ok: true, json: async () => body, text: async () => JSON.stringify(body) };
    },
  });

  vm.runInContext(appJs, context);
  const call = (fn: string, ...args: unknown[]) => (context[fn] as (...a: unknown[]) => Promise<void>)(...args);

  // loadPeople() and loadStaleBanner() run on load; give them a moment.
  await new Promise((r) => setTimeout(r, 20));
  await call("selectPerson", firstPersonId);
  await call("selectPerson", "missing");
  await call("loadTeamGrid");
  await call("loadNotes", { person: firstPersonId });
  await call("loadInsights");
  await call("loadDocs");
  await call("selectDoc", XSS);

  return { all: written.join("\n"), written, fetched };
}

describe("dashboard front end escapes workspace text", () => {
  it("never puts raw markup from names, notes, tags, warnings or errors into innerHTML", async () => {
    const { all, written } = await runDashboardScript(hostileApi, "sarah");

    // Sanity check: the views really rendered the hostile text (escaped).
    expect(written.length).toBeGreaterThanOrEqual(7);
    expect(all).toContain(ESCAPED_XSS);

    expect(all).not.toContain("<img");
    expect(all).not.toContain("onerror=alert(1)>");
  });

  it("escapes text inside attributes so it can't break out of the quotes", async () => {
    const { all } = await runDashboardScript(hostileApi, "sarah");

    expect(all).toContain(`data-id="${ESCAPED_ATTR_BREAK}"`);
    expect(all).toContain(`value="${ESCAPED_ATTR_BREAK}"`);
    expect(all).not.toContain(`" onmouseover="`);
  });
});

describe("7 and change 6: the dashboard front end uses IDs and shows every note", () => {
  const twoPriyas: FakeApi = (path) => {
    const people = [
      { id: "priya", name: "Priya", label: "Priya (Designer, Pune)", detail: "Designer, Pune", ladder: "l.yaml", as: "report" },
      { id: "priya-mobile", name: "Priya", label: "Priya (priya-mobile)", detail: "priya-mobile", ladder: "l.yaml", as: "report" },
      { id: "प्रिया", name: "प्रिया", label: "प्रिया", ladder: "l.yaml", as: "mentee" },
    ];
    if (path === "/api/people") {
      return { people, warnings: [{ file: "priya/2026-02-20-typo.md", message: `Unknown tag "mentorshp".`, suggestion: "Did you mean: mentorship?" }] };
    }
    if (path.endsWith("/overview")) {
      const id = path.split("/")[3];
      const person = people.find((p) => p.id === id);
      if (!person) return { error: "not found" };
      return { id, personName: person.name, label: person.label, ladderName: "L", totalNotes: 0, sections: [{ tagId: "m", tagName: "Mentorship", noteCount: 0 }], problems: [] };
    }
    if (path === "/api/team-grid") return { tags: [{ id: "m", name: "Mentorship" }], rows: people.map((p) => ({ ...p, cells: { m: { noteCount: 0 } } })) };
    if (path === "/api/notes") {
      return [
        { personId: "priya-mobile", personName: "Priya", personLabel: "Priya (priya-mobile)", filename: "2026-02-18-reliability.md", file: "priya-mobile/2026-02-18-reliability.md", tag: "reliability", tagName: "Reliability", date: "2026-02-18", body: "Good.", cycle: "2026-Q1" },
        { personId: "प्रिया", personName: "प्रिया", personLabel: "प्रिया", filename: "2026-02-17-notag.md", file: "प्रिया/2026-02-17-notag.md", date: "2026-02-17", body: "Later." },
        { personId: "priya", personName: "Priya", personLabel: "Priya (Designer, Pune)", filename: "2026-02-20-typo.md", file: "priya/2026-02-20-typo.md", body: "Typo note.", problem: { message: `Unknown tag "mentorshp".`, suggestion: "Did you mean: mentorship?" } },
      ];
    }
    if (path === "/api/insights") {
      return { coverage: { total: 1, withEvidence: 0, percent: 0 }, goingStale: [{ personId: "priya-mobile", personName: "Priya", personLabel: "Priya (priya-mobile)", tagName: "Mentorship", daysSinceLastNote: null }], cadence: [{ weekStart: "2026-02-16", count: 1 }], cycleReadiness: [{ cycleName: "2026-Q1", readyCount: 0, totalPeople: 3 }] };
    }
    throw new Error(`unexpected fetch ${path}`);
  };

  it("shows About next to people who share a name, or the ID if that's all there is, and asks the API by ID", async () => {
    const { all, fetched } = await runDashboardScript(twoPriyas, "प्रिया");
    expect(all).toContain("Priya (priya-mobile)");
    expect(all).toContain("Priya (Designer, Pune)");
    expect(all).not.toContain("ID: ");
    expect(all).toContain('data-id="priya-mobile"');
    expect(all).toContain('<option value="priya-mobile"');
    expect(fetched).toContain(`/api/people/${encodeURIComponent("प्रिया")}/overview`);
    expect(fetched).toContain("/api/notes?person=" + encodeURIComponent("प्रिया"));
  });

  it("shows it under the name in the sidebar", async () => {
    const { written } = await runDashboardScript(twoPriyas, "priya");
    const sidebar = written.find((html) => html.includes("person-relationship"))!;
    expect(sidebar).toMatch(/person-name">Priya<\/span>\s*<span class="person-detail">Designer, Pune<\/span>\s*<span class="person-relationship">Team member/);
    expect(sidebar.match(/person-detail/g)).toHaveLength(2);
  });

  it("9. uses the dashboard's own words", async () => {
    const { all, written } = await runDashboardScript(twoPriyas, "priya");
    const notesTab = written.find((html) => html.includes('class="filters"'))!;
    expect(notesTab).toContain("2026-02-18</strong> — Priya (priya-mobile) — Reliability");
    expect(notesTab).toContain("2026-02-17</strong> — प्रिया — No skill yet");
    expect(notesTab).toContain("/> No skill yet</label>");
    expect(notesTab).toMatch(/>Skill<[\s\S]*>Review period</);
    expect(written.find((html) => html.includes('class="grid"'))).toMatch(/cell-count zero">None</);
    expect(all).toContain("Review period readiness");
    // The words these replaced, as visible text (not in a command, a class or a file name).
    const text = all.replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]*>/g, "\n");
    expect(text).not.toMatch(/\b(report|notag only|\(notag\)|Tag|tag-slots|Cycle|cycles)\b/);
  });

  it("people, notes and docs pages are real buttons and links, so the keyboard and screen readers can use them", async () => {
    const { written, all } = await runDashboardScript(twoPriyas, "priya");
    expect(written.find((html) => html.includes("person-relationship"))!.match(/<button type="button" class="person-item" data-id="[^"]+">/g)).toHaveLength(3);
    const notesTab = written.find((html) => html.includes('class="filters"'))!;
    expect(notesTab.match(/<button type="button" class="note-row-summary" aria-expanded="false" aria-controls="note-\d+">/g)).toHaveLength(2);
    // A note with a problem starts open.
    expect(notesTab.match(/<button type="button" class="note-row-summary" aria-expanded="true" aria-controls="note-\d+">/g)).toHaveLength(1);
    for (const [, id] of notesTab.matchAll(/aria-controls="([^"]+)"/g)) expect(notesTab).toContain(`id="${id}"`);
    const docs = written.find((html) => html.includes("data-doc="))!;
    expect(docs.match(/<a href="#docs\/[\w-]+" class="person-item" data-doc="[\w-]+">/g)).toHaveLength(4);
    // A button may only contain text-level elements.
    for (const [, inside] of all.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)) expect(inside).not.toMatch(/<(p|div)\b/);
  });

  it("lists a bad note in the Notes tab, marked with its problem and file name", async () => {
    const { written } = await runDashboardScript(twoPriyas, "priya");
    const notesTab = written.find((html) => html.includes('class="filters"'))!;
    expect(notesTab).toContain("priya/2026-02-20-typo.md");
    expect(notesTab).toContain("Unknown tag &quot;mentorshp&quot;.");
    expect(notesTab).toContain("Did you mean: mentorship?");
    expect(notesTab).toContain("Typo note.");
    expect(notesTab).toMatch(/note-row[^"]*problem/);
  });

  it("shows workspace warnings in a banner", async () => {
    const { all } = await runDashboardScript(twoPriyas, "priya");
    expect(all).toMatch(/class="warnings"[\s\S]*priya\/2026-02-20-typo\.md/);
  });
});
