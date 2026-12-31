import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { listTrackedPeople, resolvePerson } from "./people.js";
import { readPersonNotes } from "./notes.js";

export interface ExportFilters {
  /** A name or id:<id>. An unknown or ambiguous person is an error. */
  person?: string;
  cycle?: string;
  since?: string;
}

export function buildExportZip(workspacePath: string, filters: ExportFilters): AdmZip {
  const zip = new AdmZip();
  const root = "ladderline";

  const people = filters.person ? [resolvePerson(workspacePath, filters.person)] : listTrackedPeople(workspacePath);

  zip.addLocalFile(join(workspacePath, "config.yaml"), root);
  if (existsSync(join(workspacePath, "cycles.yaml"))) {
    zip.addLocalFile(join(workspacePath, "cycles.yaml"), root);
  }

  const includedLadders = new Set<string>();
  const filtered = Boolean(filters.cycle || filters.since);

  for (const person of people) {
    let files: string[];
    if (filtered) {
      // A slice by cycle or date can only use notes whose date and cycle can be read.
      files = readPersonNotes(workspacePath, person)
        .notes.filter((n) => {
          if (filters.cycle && n.frontmatter.cycle !== filters.cycle) return false;
          if (filters.since && n.frontmatter.date < filters.since) return false;
          return true;
        })
        .map((n) => n.filename);
    } else {
      // A full or one-person export is a backup: every note file, even ones that can't be read.
      files = readdirSync(person.dir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith(".md"))
        .map((e) => e.name)
        .sort();
    }

    if (files.length === 0 && !filters.person) continue;

    // The folder name is the person's ID, unchanged.
    zip.addLocalFile(join(person.dir, "person.yaml"), `${root}/${person.id}`);
    for (const file of files) {
      zip.addLocalFile(join(person.dir, file), `${root}/${person.id}`);
    }
    includedLadders.add(person.record.ladder);
  }

  for (const ladderFile of includedLadders) {
    if (existsSync(join(workspacePath, "ladders", ladderFile))) {
      zip.addLocalFile(join(workspacePath, "ladders", ladderFile), `${root}/ladders`);
    }
  }

  return zip;
}
