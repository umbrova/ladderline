import express, { type Response } from "express";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { listPeople, listTrackedPeople, personLabels, resolvePerson } from "../core/people.js";
import { buildOverviewFor } from "../core/overview.js";
import { buildTeamGrid } from "../core/team-grid.js";
import { listAllNotes } from "../core/notes.js";
import { LadderlineError, PersonNotTrackedError } from "../core/errors.js";
import { buildInsights } from "../core/insights.js";
import { ladderHint } from "../core/ladder.js";
import { listWorkspaceWarnings } from "../core/warnings.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Ladderline's expected errors as JSON: 404 for an unknown person, 400 for the rest. */
function sendError(res: Response, err: unknown): void {
  if (err instanceof PersonNotTrackedError) {
    res.status(404).json({ error: err.message });
    return;
  }
  if (err instanceof LadderlineError) {
    res.status(400).json({ error: err.message, suggestion: err.suggestion });
    return;
  }
  throw err;
}

export function createDashboardServer(workspacePath: string) {
  const app = express();

  // Everyone active, by ID, and every warning in the workspace for the banner.
  app.get("/api/people", (req, res) => {
    const people = listTrackedPeople(workspacePath);
    const labels = personLabels(people);
    const ladderProblems = new Map(
      listPeople(workspacePath, { checkLadders: true }).warnings.filter((w) => w.personId).map((w) => [w.personId!, w.message])
    );
    const { arg, tip } = ladderHint(workspacePath);
    res.json({
      people: people.map((p) => ({
        id: p.id,
        name: p.record.name,
        label: labels.get(p.id),
        ladder: p.record.ladder,
        as: p.record.as,
        ...(ladderProblems.has(p.id) ? { problem: ladderProblems.get(p.id) } : {}),
      })),
      warnings: listWorkspaceWarnings(workspacePath),
      // For the "no one tracked yet" message: a ladder that exists here, ready to type.
      ladderHint: { value: arg, tip },
    });
  });

  // :id is the person's folder name (Express decodes it, so प्रिया works).
  app.get("/api/people/:id/overview", (req, res) => {
    try {
      const person = resolvePerson(workspacePath, `id:${req.params.id}`);
      const labels = personLabels(listTrackedPeople(workspacePath));
      res.json({ ...buildOverviewFor(workspacePath, person), label: labels.get(person.id) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/team-grid", (req, res) => {
    res.json(buildTeamGrid(workspacePath));
  });

  // Every note, and every note file that can't be used, marked with its problem.
  app.get("/api/notes", (req, res) => {
    const { person, tag, cycle, notagOnly } = req.query;
    try {
      const notes = listAllNotes(workspacePath, {
        person: typeof person === "string" && person !== "" ? `id:${person}` : undefined,
        tag: typeof tag === "string" ? tag : undefined,
        cycle: typeof cycle === "string" ? cycle : undefined,
        notagOnly: notagOnly === "true",
        includeProblems: true,
      });
      res.json(
        notes.map((n) => ({
          personId: n.personId,
          personName: n.personName,
          personLabel: n.personLabel,
          filename: n.filename,
          file: n.file,
          tag: n.frontmatter.tag,
          date: n.frontmatter.date || undefined,
          cycle: n.frontmatter.cycle,
          body: n.body,
          ...(n.problem ? { problem: n.problem } : {}),
        }))
      );
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/insights", (req, res) => {
    res.json(buildInsights(workspacePath));
  });

  app.use(express.static(join(__dirname, "public")));

  return app;
}
