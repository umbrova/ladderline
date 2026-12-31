import { findWorkspaceRoot } from "../core/workspace.js";
import { buildExportZip } from "../core/export.js";
import { listPeople, resolvePerson } from "../core/people.js";
import { printSuccess, printErrorAndSetExitCode, printFileWarnings } from "./output.js";

export function runExport(options: { person?: string; cycle?: string; since?: string }): void {
  try {
    const workspace = findWorkspaceRoot();
    // An unknown or ambiguous --person is an error, and no zip is written.
    const person = options.person ? resolvePerson(workspace, options.person) : undefined;
    const zip = buildExportZip(workspace, options);

    const parts = ["ladderline-export"];
    if (person) parts.push(person.id);
    if (options.cycle) parts.push(options.cycle);
    if (options.since) parts.push(`since-${options.since}`);
    const filename = `${parts.join("-")}.zip`;

    zip.writeZip(filename);
    printSuccess(`Exported: ${filename}`);
    // Anyone whose person.yaml is broken isn't in the zip, so say so.
    if (!person) printFileWarnings(listPeople(workspace).warnings);
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}
