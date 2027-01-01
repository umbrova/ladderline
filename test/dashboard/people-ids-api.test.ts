import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Server } from "node:http";
import { editPerson, trackPerson } from "../../src/core/people.js";
import { addNote, listNoteProblems } from "../../src/core/notes.js";
import { createDashboardServer } from "../../src/dashboard/server.js";
import { copyFixture, LADDER, type TempWorkspace } from "../helpers/workspaces.js";

describe("7. the dashboard API uses IDs (0.1.x fixture, two Priyas, a Hindi name)", () => {
  let ws: TempWorkspace;
  let server: Server;
  let base: string;
  const get = async (path: string) => {
    const res = await fetch(`${base}${path}`);
    return { status: res.status, body: await res.json() };
  };

  beforeAll(async () => {
    ws = copyFixture();
    trackPerson(ws.workspace, "Priya", { ladder: LADDER, as: "report", id: "priya-mobile", about: "Designer, Pune", email: "hidden@example.com" });
    editPerson(ws.workspace, "José", { email: "jose@example.com" });
    addNote(ws.workspace, "id:priya-mobile", { tag: "reliability", date: "2026-02-18", text: "Mobile Priya's note." });
    trackPerson(ws.workspace, "प्रिया", { ladder: LADDER, as: "mentee" });
    addNote(ws.workspace, "प्रिया", { tag: "mentorship", date: "2026-02-19", text: "Hindi-named Priya's note." });
    writeFileSync(
      join(ws.workspace, "priya", "2026-02-20-typo.md"),
      "---\nperson: priya\ndate: '2026-02-20'\ntag: mentorshp\n---\nTypo note.\n"
    );
    const app = createDashboardServer(ws.workspace);
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  });

  afterAll(() => {
    server.close();
    ws.cleanup();
  });

  it("GET /api/people lists IDs, and labels people who share a name with their About line, or the ID if they have neither", async () => {
    const { status, body } = await get("/api/people");
    expect(status).toBe(200);
    expect(body.people.map((p: any) => [p.id, p.name, p.label])).toEqual([
      ["john-o-neil", "John O'Neil", "John O'Neil"],
      ["jos", "José", "José"],
      ["priya", "Priya", "Priya (priya)"],
      ["priya-mobile", "Priya", "Priya (Designer, Pune)"],
      ["sarah-chen", "Sarah Chen", "Sarah Chen"],
      ["प्रिया", "प्रिया", "प्रिया"],
    ]);
    expect(body.people.map((p: any) => p.detail)).toEqual([undefined, undefined, "priya", "Designer, Pune", undefined, undefined]);
    expect(body.people[0]).not.toHaveProperty("slug");
    // Emails are only sent when they're needed to tell two people apart.
    expect(JSON.stringify(body)).not.toContain("@example.com");
  });

  it("GET /api/people also returns the workspace warnings: the bad note and the 0.1.x leftovers", async () => {
    const { body } = await get("/api/people");
    const text = JSON.stringify(body.warnings);
    expect(text).toContain("priya/2026-02-20-typo.md");
    expect(text).toContain("Did you mean: mentorship?");
    expect(text).toContain("ladderline repair");
  });

  it("problems with notes use the dashboard's words, and name the real field to fix", async () => {
    const fix = "Fix the tag: line in the file.";
    const write = (name: string, tag: string) => writeFileSync(join(ws.workspace, "sarah-chen", name), `---\ndate: '2026-02-20'\ntag: ${tag}\n---\nx\n`);
    write("far.md", "zzzzzzzzzzzz");
    write("number.md", "5");
    try {
      const { warnings } = (await get("/api/people")).body;
      const of = (file: string) => warnings.find((w: any) => w.file.endsWith(file));
      expect(of("2026-02-20-typo.md")).toMatchObject({ message: 'has an unknown skill "mentorshp"', suggestion: `Did you mean: mentorship? ${fix}` });
      expect(of("far.md").message).toBe('has an unknown skill "zzzzzzzzzzzz"');
      expect(of("far.md").suggestion).toMatch(/^Skills on this person's ladder: .*mentorship.*\. Fix the tag: line in the file\.$/);
      expect(of("number.md")).toMatchObject({ message: "has a skill that isn't text: 5", suggestion: fix });

      // The same words in the Notes tab and on the person's page.
      const problems = [
        ...warnings,
        ...(await get("/api/notes")).body.filter((n: any) => n.problem).map((n: any) => n.problem),
        ...(await get("/api/people/sarah-chen/overview")).body.problems,
      ];
      expect(problems.length).toBeGreaterThan(6);
      for (const p of problems) expect(`${p.message} ${p.suggestion ?? ""}`).not.toMatch(/\b(tags?|cycles?)\b(?!:)/i);
    } finally {
      for (const name of ["far.md", "number.md"]) rmSync(join(ws.workspace, "sarah-chen", name));
    }
    // The command line and the files keep their own words.
    expect(listNoteProblems(ws.workspace).map((p) => p.message)).toContain('has an unknown tag "mentorshp"');
  });

  it("GET /api/people/:id/overview finds each Priya by ID, including the Hindi one", async () => {
    const mobile = await get("/api/people/priya-mobile/overview");
    expect(mobile.status).toBe(200);
    expect(mobile.body).toMatchObject({ id: "priya-mobile", personName: "Priya", label: "Priya (Designer, Pune)", totalNotes: 1 });
    const hindi = await get(`/api/people/${encodeURIComponent("प्रिया")}/overview`);
    expect(hindi.body).toMatchObject({ id: "प्रिया", personName: "प्रिया", totalNotes: 1 });
    const old = await get("/api/people/priya/overview");
    expect(old.body.problems.map((p: any) => p.file)).toEqual(["priya/2026-02-20-typo.md"]);
    expect((await get("/api/people/nobody/overview")).status).toBe(404);
  });

  it("GET /api/notes?person=<id> filters by ID, and lists bad notes with their problem", async () => {
    const mobile = await get("/api/notes?person=priya-mobile");
    expect(mobile.body.map((n: any) => [n.personId, n.body])).toEqual([["priya-mobile", "Mobile Priya's note."]]);
    expect(mobile.body[0]).toMatchObject({ tag: "reliability", tagName: "Reliability & Ownership" });
    const old = await get("/api/notes?person=priya");
    const typo = old.body.find((n: any) => n.filename === "2026-02-20-typo.md");
    expect(typo).toMatchObject({ personId: "priya", file: "priya/2026-02-20-typo.md", body: "Typo note." });
    expect(typo.problem.message).toMatch(/mentorshp/);
    expect((await get("/api/notes?person=nobody")).status).toBe(404);
  });

  it("GET /api/team-grid and /api/insights carry IDs and labels", async () => {
    const grid = await get("/api/team-grid");
    expect(grid.body.rows.map((r: any) => r.id)).toContain("priya-mobile");
    expect(grid.body.rows.find((r: any) => r.id === "priya-mobile").label).toBe("Priya (Designer, Pune)");
    const insights = await get("/api/insights");
    const stale = insights.body.goingStale.find((s: any) => s.personId === "priya-mobile");
    expect(stale.personLabel).toBe("Priya (Designer, Pune)");
  });
});
