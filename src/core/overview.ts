import { resolvePerson, type Person } from "./people.js";
import { loadLadder } from "./ladder.js";
import { readPersonNotes, type NoteProblem } from "./notes.js";

export interface OverviewSection {
  tagId: string;
  tagName: string;
  currentLevel: string;
  nextLevel: string;
  noteCount: number;
  lastDate?: string;
  latestSnippet?: string;
}

export interface PersonOverview {
  id: string;
  personName: string;
  ladderName: string;
  sections: OverviewSection[];
  totalNotes: number;
  /** Note files that couldn't be used: left out of the counts, but listed here. */
  problems: NoteProblem[];
}

const SNIPPET_LENGTH = 80;

/** One person's overview (a name or id:<id>). Throws if their ladder is missing or broken. */
export function buildPersonOverview(workspacePath: string, personRefOrName: string): PersonOverview {
  return buildOverviewFor(workspacePath, resolvePerson(workspacePath, personRefOrName));
}

export function buildOverviewFor(workspacePath: string, person: Person): PersonOverview {
  const ladder = loadLadder(workspacePath, person.record.ladder);
  const { notes: allNotes, problems } = readPersonNotes(workspacePath, person);

  const sections: OverviewSection[] = ladder.competencies.map((c) => {
    const matching = allNotes
      .filter((n) => n.frontmatter.tag === c.id)
      .sort((a, b) => b.frontmatter.date.localeCompare(a.frontmatter.date));

    const latest = matching[0];
    return {
      tagId: c.id,
      tagName: c.name,
      currentLevel: c.current_level,
      nextLevel: c.next_level,
      noteCount: matching.length,
      lastDate: latest?.frontmatter.date,
      latestSnippet: latest
        ? latest.body.length > SNIPPET_LENGTH
          ? latest.body.slice(0, SNIPPET_LENGTH) + "…"
          : latest.body
        : undefined,
    };
  });

  return {
    id: person.id,
    personName: person.record.name,
    ladderName: ladder.ladder,
    sections,
    totalNotes: allNotes.filter((n) => n.frontmatter.tag).length,
    problems,
  };
}
