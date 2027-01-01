import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createDashboardServer } from "../../src/dashboard/server.js";
import { freshWorkspace, type TempWorkspace } from "../helpers/workspaces.js";

const read = (file: string) => readFileSync(fileURLToPath(new URL(`../../src/dashboard/public/${file}`, import.meta.url)), "utf8");
const css = read("style.css");
const pages = { "app.js": read("app.js"), "index.html": read("index.html") };

describe.each(Object.entries(pages))("7. %s takes its design from style.css", (_file, source) => {
  it("has no inline styles, font sizes or colours", () => {
    expect(source).not.toMatch(/style\s*=\s*["']|font-size|var\(--|#[0-9a-f]{3}\b(?!;)|#[0-9a-f]{6}\b/i);
  });

  it("uses only classes that style.css has", () => {
    const used = [...source.replace(/\$\{[^}]*\}/g, "").matchAll(/class="([^"]*)"/g)].flatMap(([, value]) => value.split(/\s+/)).filter(Boolean);
    expect(used.length).toBeGreaterThan(3);
    expect([...new Set(used)].filter((name) => !new RegExp(`\\.${name}(?![\\w-])`).test(css))).toEqual([]);
  });
});

describe("weights, spacing and focus", () => {
  // Without comments, as [selector, rules] pairs.
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [selector.trim(), body]);

  it("uses only the font weights that are included, also for what browsers make bold by themselves", () => {
    const included = [...css.matchAll(/@font-face \{[^}]*font-weight: (\d+)/g)].map(([, weight]) => weight);
    expect(included).toEqual(["400", "500"]);
    expect([...css.matchAll(/font-weight:\s*([^;}]+)/g)].map(([, weight]) => weight.trim()).filter((weight) => !included.includes(weight))).toEqual([]);
    const bold = rules.find(([selector, body]) => /\bstrong\b/.test(selector) && !selector.includes(".") && /font-weight: 500/.test(body))?.[0].split(/,\s*/);
    expect(bold).toEqual(expect.arrayContaining(["h1", "h2", "h3", "h4", "h5", "h6", "b", "strong", "th"]));
  });

  it("a note with a problem has the same margin as any other note", () => {
    // Its row has both classes, note-row and problem, so a plain .problem rule would change it.
    const changesIt = rules.filter(([selector, body]) => /margin/.test(body) && selector.split(",").some((s) => /\.problem(?![\w-])/.test(s.trim()) && !s.includes(":not(.note-row)")));
    expect(changesIt).toEqual([]);
  });

  it("shows where the keyboard is, and never hides it on something you can use", () => {
    expect(rules.find(([selector]) => selector === ":focus-visible")?.[1]).toMatch(/outline: 3px solid/);
    expect(rules.filter(([, body]) => /outline:\s*(none|0)/.test(body)).map(([selector]) => selector)).toEqual(["#docs-content:focus"]);
  });
});

describe("7. nothing loads from the internet", () => {
  let ws: TempWorkspace;
  let server: Server;
  let base: string;
  beforeAll(async () => {
    ws = freshWorkspace();
    await new Promise<void>((done) => void (server = createDashboardServer(ws.workspace).listen(0, "127.0.0.1", () => done())));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.close();
    ws.cleanup();
  });

  it("the files only point to the dashboard itself", () => {
    expect(css).not.toMatch(/https?:|@import|url\(["']?(?!["']?\/)|url\(["']?\/\//);
    expect(pages["app.js"]).not.toMatch(/https?:/);
    // The one link out is the GitHub link, which loads nothing until it's clicked.
    expect(pages["index.html"].match(/https?:[^"]*/g)).toEqual(["https://github.com/umbrova/ladderline/wiki"]);
  });

  it("and the browser is told to refuse anything else", async () => {
    const res = await fetch(`${base}/`);
    expect(res.headers.get("content-security-policy")).toBe("default-src 'self'");
  });

  it("serves every font in style.css, and their licence", async () => {
    const fonts = [...css.matchAll(/url\("([^"]+)"\)/g)].map(([, url]) => url);
    expect(fonts.length).toBeGreaterThan(0);
    for (const url of fonts) {
      const res = await fetch(base + url);
      expect([url, res.status, res.headers.get("content-type")]).toEqual([url, 200, "font/woff2"]);
    }
    expect(await (await fetch(`${base}/fonts/OFL.txt`)).text()).toContain("SIL OPEN FONT LICENSE");
  });
});
