import { listTrackedPeople, personLabels } from "./people.js";
import { buildOverviewFor, type PersonOverview } from "./overview.js";
import { listCycles, noteBelongsToCycle } from "./cycles.js";
import { readPersonNotes } from "./notes.js";
import { localToday, daysBetweenDates } from "./dates.js";
import { LadderlineError } from "./errors.js";

const STALE_THRESHOLD_DAYS = 30;
/** The reminder after `note` is one short line, however many people are tracked. */
const NUDGE_MAX_NAMES = 3;

export interface CoverageInsight {
  percent: number;
  withEvidence: number;
  total: number;
}

export interface StaleEntry {
  personId: string;
  personName: string;
  /** The name, plus the ID when another person has the same name. */
  personLabel: string;
  tagName: string;
  lastDate?: string;
  daysSinceLastNote: number | null;
}

export interface CadenceBucket {
  weekStart: string;
  count: number;
}

export interface CycleReadiness {
  cycleName: string;
  readyCount: number;
  totalPeople: number;
}

export interface Insights {
  coverage: CoverageInsight;
  goingStale: StaleEntry[];
  cadence: CadenceBucket[];
  cycleReadiness: CycleReadiness[];
}

/** Whole days from a note's date to today, where today is the local date on this computer. */
function daysBetween(dateStr: string, asOf: Date): number {
  return daysBetweenDates(dateStr, localToday(asOf));
}

function weekStartOf(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00Z");
  const day = d.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  return d.toISOString().slice(0, 10);
}

export function buildInsights(workspacePath: string, asOf: Date = new Date()): Insights {
  // People whose ladder can't be loaded are left out here; they're reported as
  // warnings for that person (see listPeople), never breaking anyone else.
  const everyone = listTrackedPeople(workspacePath);
  const labels = personLabels(everyone);
  const usable: Array<{ person: (typeof everyone)[number]; overview: PersonOverview }> = [];
  for (const person of everyone) {
    try {
      usable.push({ person, overview: buildOverviewFor(workspacePath, person) });
    } catch (err) {
      if (!(err instanceof LadderlineError)) throw err;
    }
  }
  const overviews = usable.map((u) => u.overview);

  let total = 0;
  let withEvidence = 0;
  for (const overview of overviews) {
    for (const section of overview.sections) {
      total++;
      if (section.noteCount > 0) withEvidence++;
    }
  }
  const coverage: CoverageInsight = {
    percent: total === 0 ? 0 : Math.round((withEvidence / total) * 100),
    withEvidence,
    total,
  };

  const goingStale: StaleEntry[] = [];
  for (const overview of overviews) {
    const who = { personId: overview.id, personName: overview.personName, personLabel: labels.get(overview.id) ?? overview.personName };
    for (const section of overview.sections) {
      if (!section.lastDate) {
        goingStale.push({ ...who, tagName: section.tagName, daysSinceLastNote: null });
        continue;
      }
      const days = daysBetween(section.lastDate, asOf);
      if (days >= STALE_THRESHOLD_DAYS) {
        goingStale.push({ ...who, tagName: section.tagName, lastDate: section.lastDate, daysSinceLastNote: days });
      }
    }
  }
  goingStale.sort((a, b) => (b.daysSinceLastNote ?? Infinity) - (a.daysSinceLastNote ?? Infinity));

  const notesById = new Map(usable.map(({ person }) => [person.id, readPersonNotes(workspacePath, person).notes]));
  const allNotes = [...notesById.values()].flat();
  const buckets = new Map<string, number>();
  for (const note of allNotes) {
    const week = weekStartOf(note.frontmatter.date);
    buckets.set(week, (buckets.get(week) ?? 0) + 1);
  }
  const cadence: CadenceBucket[] = Array.from(buckets, ([weekStart, count]) => ({ weekStart, count })).sort((a, b) =>
    a.weekStart.localeCompare(b.weekStart)
  );

  const cycles = listCycles(workspacePath);
  const cycleReadiness: CycleReadiness[] = cycles.map((cycle) => {
    let readyCount = 0;
    for (const { person, overview } of usable) {
      const cycleNotes = (notesById.get(person.id) ?? []).filter((n) => noteBelongsToCycle(n.frontmatter, cycle));
      const coveredTags = new Set(cycleNotes.map((n) => n.frontmatter.tag).filter(Boolean));
      const allCovered = overview.sections.every((s) => coveredTags.has(s.tagId));
      if (allCovered) readyCount++;
    }
    return { cycleName: cycle.name, readyCount, totalPeople: usable.length };
  });

  return { coverage, goingStale, cadence, cycleReadiness };
}

export function buildStalenessNudgeText(workspacePath: string, asOf: Date = new Date()): string | null {
  const { goingStale } = buildInsights(workspacePath, asOf);
  if (goingStale.length === 0) return null;

  const uniqueNames = Array.from(new Map(goingStale.map((s) => [s.personId, s.personLabel.replace(/\s+/g, " ")])).values());
  const verb = uniqueNames.length === 1 ? "has" : "have";
  const noun = uniqueNames.length === 1 ? "person" : "people";
  const more = uniqueNames.length - NUDGE_MAX_NAMES;
  const names = uniqueNames.slice(0, NUDGE_MAX_NAMES).join(", ") + (more > 0 ? ` and ${more} more` : "");
  return `${uniqueNames.length} ${noun} ${verb} gaps in their evidence (stale or missing 30+ days): ${names}`;
}