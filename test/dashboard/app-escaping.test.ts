import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

// Runs the real dashboard front end (src/dashboard/public/app.js) in a VM
// with a tiny fake DOM. Every innerHTML the script sets is recorded, and
// every API response is filled with hostile workspace text.

const XSS = "<img src=x onerror=alert(1)>";
const ESCAPED_XSS = "&lt;img src=x onerror=alert(1)&gt;";
// Text that would break out of a double-quoted attribute if left unescaped.
const ATTR_BREAK = `x" onmouseover="alert(2)`;
const ESCAPED_ATTR_BREAK = "x&quot; onmouseover=&quot;alert(2)";

const appJs = readFileSync(fileURLToPath(new URL("../../src/dashboard/public/app.js", import.meta.url)), "utf8");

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

function apiResponse(url: string): unknown {
  const path = url.split("?")[0];
  if (path === "/api/people") {
    return [{ slug: ATTR_BREAK, name: `${XSS}${ATTR_BREAK}`, ladder: XSS, as: XSS }];
  }
  if (path.startsWith("/api/people/") && path.endsWith("/overview")) {
    if (path.includes("missing")) return { error: `No tracked person with slug "${XSS}"` };
    return {
      personName: XSS,
      ladderName: XSS,
      totalNotes: 1,
      sections: [
        { tagId: XSS, tagName: XSS, noteCount: 1, lastDate: XSS, latestSnippet: XSS },
        { tagId: "empty", tagName: XSS, noteCount: 0 },
      ],
    };
  }
  if (path === "/api/team-grid") {
    return {
      tags: [{ id: "t1", name: XSS }],
      rows: [{ name: XSS, cells: { t1: { noteCount: 2, lastDate: XSS } } }],
    };
  }
  if (path === "/api/notes") {
    return [{ personName: XSS, filename: XSS, tag: XSS, date: XSS, cycle: XSS, body: `${XSS}\nsecond line` }];
  }
  if (path === "/api/insights") {
    return {
      coverage: { total: 1, withEvidence: 1, percent: 100 },
      goingStale: [{ personName: XSS, tagName: XSS, daysSinceLastNote: null }],
      cadence: [{ week: XSS, count: 1 }],
      cycleReadiness: [{ cycleName: XSS, readyCount: 0, totalPeople: 1 }],
    };
  }
  throw new Error(`unexpected fetch ${url}`);
}

async function runDashboardScript() {
  const written: string[] = [];
  const elements = new Map<string, ReturnType<typeof fakeElement>>();
  const element = (id: string) => {
    if (!elements.has(id)) elements.set(id, fakeElement(id, written));
    return elements.get(id)!;
  };

  const context = vm.createContext({
    console,
    URLSearchParams,
    setTimeout,
    document: {
      querySelectorAll: () => [],
      querySelector: (sel: string) => element(sel),
      getElementById: (id: string) => element(id),
    },
    fetch: async (url: string) => {
      if (url.startsWith("/docs/")) {
        return { ok: false, json: async () => ({}), text: async () => "" };
      }
      const body = apiResponse(url);
      return { ok: true, json: async () => body, text: async () => JSON.stringify(body) };
    },
  });

  vm.runInContext(appJs, context);
  const call = (fn: string, ...args: unknown[]) => (context[fn] as (...a: unknown[]) => Promise<void>)(...args);

  // loadPeople() and loadStaleBanner() run on load; give them a moment.
  await new Promise((r) => setTimeout(r, 20));
  await call("selectPerson", "sarah");
  await call("selectPerson", "missing");
  await call("loadTeamGrid");
  await call("loadNotes", { person: ATTR_BREAK });
  await call("loadInsights");
  await call("selectDoc", XSS);

  return written;
}

describe("dashboard front end escapes workspace text", () => {
  it("never puts raw markup from names, notes, tags or errors into innerHTML", async () => {
    const written = await runDashboardScript();
    const all = written.join("\n");

    // Sanity check: the views really rendered the hostile text (escaped).
    expect(written.length).toBeGreaterThanOrEqual(7);
    expect(all).toContain(ESCAPED_XSS);

    expect(all).not.toContain("<img");
    expect(all).not.toContain("onerror=alert(1)>");
  });

  it("escapes text inside attributes so it can't break out of the quotes", async () => {
    const written = await runDashboardScript();
    const all = written.join("\n");

    expect(all).toContain(`data-slug="${ESCAPED_ATTR_BREAK}"`);
    expect(all).toContain(`value="${ESCAPED_XSS}${ESCAPED_ATTR_BREAK}"`);
    expect(all).not.toContain(`" onmouseover="`);
  });
});
