import { resolvePerson } from "./people.js";
import { getValidTags, loadLadder } from "./ladder.js";
import { isDateInCycle, listCycles, noteBelongsToCycle } from "./cycles.js";
import { readPersonNotes, type NoteProblem } from "./notes.js";
import { CycleNotFoundError, EmptyCaseError } from "./errors.js";

export interface CaseSection {
  tagId: string;
  tagName: string;
  currentLevel: string;
  nextLevel: string;
  notes: Array<{ date: string; body: string }>;
}

export interface CaseData {
  /** The person's ID (their folder name), used for the case file name. */
  personId: string;
  personName: string;
  ladderName: string;
  cycleName: string;
  cycleStart: string;
  cycleEnd: string;
  sections: CaseSection[];
  totalNotes: number;
  /** How many of them are dated outside the cycle (their cycle: field names it). */
  notesOutsideCycle: number;
  /** Note files that can't be used, and notes dated outside the cycle they name: shown as warnings. */
  warnings: NoteProblem[];
  /** Notes from this cycle left out because they have no tag. For the terminal only, never the case itself. */
  untagged: UntaggedNotes;
}

export interface UntaggedNotes {
  files: string[];
  /** The tags on the person's ladder, to choose from. */
  tags: string[];
}

export function buildCaseData(
  workspacePath: string,
  personRefOrName: string,
  cycleName: string
): CaseData {
  const person = resolvePerson(workspacePath, personRefOrName);
  const personName = person.record.name;

  const cycles = listCycles(workspacePath);
  const cycle = cycles.find((c) => c.name === cycleName);
  if (!cycle) {
    throw new CycleNotFoundError(cycleName, cycles.map((c) => c.name));
  }

  const ladder = loadLadder(workspacePath, person.record.ladder);
  const { notes, problems } = readPersonNotes(workspacePath, person);
  const cycleNotes = notes.filter((n) => noteBelongsToCycle(n.frontmatter, cycle));
  const allNotes = cycleNotes.filter((n) => n.frontmatter.tag);
  const untagged: UntaggedNotes = {
    files: cycleNotes.filter((n) => !n.frontmatter.tag).map((n) => `${person.id}/${n.filename}`),
    tags: getValidTags(ladder),
  };

  if (allNotes.length === 0) {
    throw new EmptyCaseError(personName, cycleName, problems, untagged);
  }

  const outsideCycle: NoteProblem[] = allNotes
    .filter((n) => !isDateInCycle(n.frontmatter.date, cycle))
    .map((n) => ({
      personId: person.id,
      personName,
      filename: n.filename,
      file: `${person.id}/${n.filename}`,
      message: `is dated ${n.frontmatter.date}, outside ${cycleName} (${cycle.start} to ${cycle.end}), but its cycle: field names ${cycleName}, so it's included`,
      suggestion: `If that's wrong, correct its date: or cycle: field.`,
    }));

  const sections: CaseSection[] = ladder.competencies.map((c) => ({
    tagId: c.id,
    tagName: c.name,
    currentLevel: c.current_level,
    nextLevel: c.next_level,
    notes: allNotes
      .filter((n) => n.frontmatter.tag === c.id)
      .map((n) => ({ date: n.frontmatter.date, body: n.body }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  }));

  return {
    personId: person.id,
    personName,
    ladderName: ladder.ladder,
    cycleName,
    cycleStart: cycle.start,
    cycleEnd: cycle.end,
    sections,
    totalNotes: allNotes.length,
    notesOutsideCycle: outsideCycle.length,
    warnings: [...problems, ...outsideCycle],
    untagged,
  };
}

/** The last line of a case. It says "dated", not "logged": a note can be written later than its date. */
export function caseLastLine(data: CaseData): string {
  const { totalNotes: total, notesOutsideCycle: outside, cycleName } = data;
  const period = `${data.cycleStart} to ${data.cycleEnd}`;
  const start = `Generated from ${total} note${total === 1 ? "" : "s"}`;
  if (outside === 0) return `${start} dated ${period}.`;
  if (outside === total) return `${start} dated outside ${period} but marked ${cycleName}.`;
  return `${start}: ${total - outside} dated ${period}, and ${outside} dated outside that period but marked ${cycleName}.`;
}

export function formatCaseAsMarkdown(data: CaseData): string {
  const lines: string[] = [];
  lines.push(`# ${data.personName} — ${data.ladderName}`);
  lines.push(`Cycle: ${data.cycleName} (${data.cycleStart} to ${data.cycleEnd})`);
  lines.push("");

  for (const section of data.sections) {
    lines.push(`## ${section.tagName} (${section.notes.length} note${section.notes.length === 1 ? "" : "s"})`);
    if (section.notes.length === 0) {
      lines.push(`⚠ No evidence logged this cycle.`);
    } else {
      for (const note of section.notes) {
        lines.push(`- **${note.date}** — ${note.body}`);
      }
    }
    lines.push("");
  }

  lines.push(`---`);
  lines.push(caseLastLine(data));

  return lines.join("\n");
}

export function buildPromptText(data: CaseData): string {
  return `You're helping a manager turn structured evidence notes into polished
    prose for a promotion case. Below is a set of dated evidence entries
    for ${data.personName}, grouped by competency, covering cycle ${data.cycleName}.

    Rewrite this into clear, professional narrative suitable for a
    calibration document. Rules:
    - Do not invent, embellish, or add any fact not present below.
    - Every claim must stay traceable to something actually written here —
      keep dates where they add credibility.
    - If a competency has no evidence, say so plainly rather than
      fabricating a strength for it.
    - Keep the tone specific and concrete, not generic praise.

    --- Evidence follows ---

    ${formatCaseAsMarkdown(data)}
  `;
}