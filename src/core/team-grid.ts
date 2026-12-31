import { listTrackedPeople, personLabels } from "./people.js";
import { buildOverviewFor, type PersonOverview } from "./overview.js";
import { LadderlineError } from "./errors.js";

export interface TeamGridTag {
  id: string;
  name: string;
}

export interface TeamGridCell {
  noteCount: number;
  lastDate?: string;
}

export interface TeamGridRow {
  id: string;
  name: string;
  /** The name, plus the ID when another person has the same name. */
  label: string;
  cells: Record<string, TeamGridCell | null>;
  /** Why this person's row is empty (for example a missing ladder). Only this row is affected. */
  problem?: string;
}

export interface TeamGrid {
  tags: TeamGridTag[];
  rows: TeamGridRow[];
}

export function buildTeamGrid(workspacePath: string): TeamGrid {
  const people = listTrackedPeople(workspacePath);
  const labels = personLabels(people);
  const overviews = people.map((person) => {
    try {
      return { person, overview: buildOverviewFor(workspacePath, person) as PersonOverview | undefined, problem: undefined };
    } catch (err) {
      if (!(err instanceof LadderlineError)) throw err;
      return { person, overview: undefined, problem: err.message };
    }
  });

  const tagMap = new Map<string, string>();
  for (const { overview } of overviews) {
    for (const section of overview?.sections ?? []) {
      if (!tagMap.has(section.tagId)) tagMap.set(section.tagId, section.tagName);
    }
  }
  const tags: TeamGridTag[] = Array.from(tagMap, ([id, name]) => ({ id, name }));

  const rows: TeamGridRow[] = overviews.map(({ person, overview, problem }) => {
    const sectionsById = new Map((overview?.sections ?? []).map((s) => [s.tagId, s]));
    const cells: Record<string, TeamGridCell | null> = {};
    for (const tag of tags) {
      const section = sectionsById.get(tag.id);
      cells[tag.id] = section ? { noteCount: section.noteCount, lastDate: section.lastDate } : null;
    }
    return {
      id: person.id,
      name: person.record.name,
      label: labels.get(person.id) ?? person.record.name,
      cells,
      ...(problem ? { problem } : {}),
    };
  });

  return { tags, rows };
}
