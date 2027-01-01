import express, { type Response } from "express";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { listPeople, listTrackedPeople, namesakeDetails, personLabels, resolvePerson } from "../core/people.js";
import { buildOverviewFor } from "../core/overview.js";
import { buildTeamGrid } from "../core/team-grid.js";
import { listAllNotes, type ProblemText } from "../core/notes.js";
import { LadderlineError, PersonNotTrackedError } from "../core/errors.js";
import { buildInsights } from "../core/insights.js";
import { ladderHint, loadLadder } from "../core/ladder.js";
import { listWorkspaceWarnings } from "../core/warnings.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

/** The name of each skill on each ladder, by its tag. Empty for a ladder that can't be used. */
function skillNames(workspacePath: string): (ladder: string, tag: string) => string | undefined {
  const ladders = new Map<string, Map<string, string>>();
  return (ladder, tag) => {
    if (!ladders.has(ladder)) {
      let names = new Map<string, string>();
      try {
        names = new Map(loadLadder(workspacePath, ladder).competencies.map((c) => [c.id, c.name]));
      } catch (err) {
        if (!(err instanceof LadderlineError)) throw err;
      }
      ladders.set(ladder, names);
    }
    return ladders.get(ladder)!.get(tag);
  };
}

/** A problem as the dashboard says it: "skill", where the command line and the files say "tag". */
function inDashboardWords<T extends ProblemText & { onDashboard?: ProblemText }>({ onDashboard, ...problem }: T) {
  return { ...problem, ...onDashboard };
}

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

  // Everything the dashboard uses comes from this package. This makes the browser refuse anything from elsewhere.
  app.use((req, res, next) => {
    res.setHeader("Content-Security-Policy", "default-src 'self'");
    next();
  });

  // Everyone active, by ID, and every warning in the workspace for the banner.
  app.get("/api/people", (req, res) => {
    const people = listTrackedPeople(workspacePath);
    const labels = personLabels(people);
    const details = namesakeDetails(people);
    const ladderProblems = new Map(
      listPeople(workspacePath, { checkLadders: true }).warnings.filter((w) => w.personId).map((w) => [w.personId!, w.message])
    );
    const { arg, tip } = ladderHint(workspacePath);
    res.json({
      people: people.map((p) => ({
        id: p.id,
        name: p.record.name,
        label: labels.get(p.id),
        // Only for people who share a name, so an email isn't sent without a reason.
        ...(details.has(p.id) ? { detail: details.get(p.id) } : {}),
        ladder: p.record.ladder,
        as: p.record.as,
        ...(ladderProblems.has(p.id) ? { problem: ladderProblems.get(p.id) } : {}),
      })),
      warnings: listWorkspaceWarnings(workspacePath).map(inDashboardWords),
      // For the "no one tracked yet" message: a ladder that exists here, ready to type.
      ladderHint: { value: arg, tip },
    });
  });

  // :id is the person's folder name (Express decodes it, so प्रिया works).
  app.get("/api/people/:id/overview", (req, res) => {
    try {
      const person = resolvePerson(workspacePath, `id:${req.params.id}`);
      const labels = personLabels(listTrackedPeople(workspacePath));
      const overview = buildOverviewFor(workspacePath, person);
      res.json({ ...overview, problems: overview.problems.map(inDashboardWords), label: labels.get(person.id) });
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
      const ladderOf = new Map(listTrackedPeople(workspacePath).map((p) => [p.id, p.record.ladder]));
      const skillName = skillNames(workspacePath);
      res.json(
        notes.map((n) => ({
          personId: n.personId,
          personName: n.personName,
          personLabel: n.personLabel,
          filename: n.filename,
          file: n.file,
          tag: n.frontmatter.tag,
          tagName: n.frontmatter.tag && skillName(ladderOf.get(n.personId) ?? "", n.frontmatter.tag),
          date: n.frontmatter.date || undefined,
          cycle: n.frontmatter.cycle,
          body: n.body,
          ...(n.problem ? { problem: inDashboardWords(n.problem) } : {}),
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
