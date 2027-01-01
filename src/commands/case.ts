import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { findWorkspaceRoot } from "../core/workspace.js";
import { buildCaseData, formatCaseAsMarkdown, buildPromptText, type CaseData, type UntaggedNotes } from "../core/case.js";
import { assertValidRelationship, listPeople, personRef } from "../core/people.js";
import { listCycles, assertSafeCycleName } from "../core/cycles.js";
import { isDirectChildFolder } from "../core/safe-path.js";
import { CycleNotFoundError, EmptyCaseError, InvalidCaseFormatError, InvalidCycleNameError, LadderlineError, NothingMatchedError } from "../core/errors.js";
import { pickPerson } from "./pick-person.js";
import { printSuccess, printWarning, printErrorAndSetExitCode, printFileWarnings } from "./output.js";

const CASE_FORMATS = ["docx", "md"] as const;
type CaseFormat = (typeof CASE_FORMATS)[number];

interface CaseOptions {
  cycle: string;
  /** As typed, so it may not be a real format. */
  format?: string;
  all?: boolean;
  as?: string;
  prompt?: boolean;
}

/**
 * cases/<cycle>/ beside the ladderline/ folder, from whichever folder the
 * command is run, refusing a cycle name that isn't one safe folder name.
 * Cycle names normally pass this already (cycle add checks them), but
 * cycles.yaml can be edited by hand or come from an imported zip.
 */
function caseOutputDir(workspace: string, cycleName: string): string {
  assertSafeCycleName(cycleName);
  const casesRoot = join(dirname(workspace), "cases");
  const outDir = join(casesRoot, cycleName);
  if (!isDirectChildFolder(casesRoot, outDir)) throw new InvalidCycleNameError(cycleName);
  return outDir;
}

/**
 * The first free name pair: <slug>.<format>, then <slug>-2.<format>, -3 …
 * A case and its .prompt.txt always share the same number, and neither
 * may already exist, so an existing (possibly hand-edited) file is never
 * overwritten.
 */
function freeCasePaths(outDir: string, slug: string, format: CaseFormat, prompt?: boolean) {
  for (let n = 1; ; n++) {
    const base = n === 1 ? slug : `${slug}-${n}`;
    const casePath = join(outDir, `${base}.${format}`);
    const promptPath = prompt ? join(outDir, `${base}.prompt.txt`) : undefined;
    if (!existsSync(casePath) && !(promptPath && existsSync(promptPath))) {
      return { casePath, promptPath };
    }
  }
}

async function writeCaseFiles(
  data: CaseData,
  outDir: string,
  format: CaseFormat,
  prompt?: boolean
): Promise<{ casePath: string; promptPath?: string }> {
  mkdirSync(outDir, { recursive: true });
  // Named after the person's ID (their folder), so two people called Priya never share a file.
  const paths = freeCasePaths(outDir, data.personId, format, prompt);

  // "wx" fails instead of overwriting, in case a file appeared in the meantime.
  // The docx package is big, so it's only loaded when a docx is written.
  const content = format === "docx" ? await (await import("../core/case-docx.js")).renderCaseAsDocx(data) : formatCaseAsMarkdown(data);
  writeFileSync(paths.casePath, content, { flag: "wx" });
  if (paths.promptPath) {
    writeFileSync(paths.promptPath, buildPromptText(data), { flag: "wx" });
  }

  return paths;
}

const UNTAGGED_FILES_SHOWN = 5;

/** Says how many untagged notes the case leaves out, and how to tag them. In the terminal only, not in the case. */
function printUntagged(personName: string, cycleName: string, untagged?: UntaggedNotes): void {
  if (!untagged || untagged.files.length === 0) return;
  const { files, tags } = untagged;
  const one = files.length === 1;
  printWarning(`${files.length} untagged note${one ? "" : "s"} from ${cycleName} ${one ? "isn't" : "aren't"} in ${personName}'s case:`);
  for (const file of files.slice(0, UNTAGGED_FILES_SHOWN)) console.warn(`    - ${file}`);
  if (files.length > UNTAGGED_FILES_SHOWN) console.warn(`    and ${files.length - UNTAGGED_FILES_SHOWN} more`);
  console.warn(`  To include ${one ? "it" : "them"}, open ${one ? "the" : "each"} file, add a line like "tag: ${tags[0]}" between the --- lines, then run this again.`);
  console.warn(`  Tags to choose from: ${tags.join(", ")}`);
}

export async function runCase(personName: string, options: CaseOptions): Promise<void> {
  const format = (options.format ?? "docx") as CaseFormat;

  try {
    if (!CASE_FORMATS.includes(format)) throw new InvalidCaseFormatError(format, [...CASE_FORMATS]);
    if (options.as !== undefined) assertValidRelationship(options.as);
    const workspace = findWorkspaceRoot();

    const cycles = listCycles(workspace);
    if (!cycles.some((c) => c.name === options.cycle)) {
      throw new CycleNotFoundError(options.cycle, cycles.map((c) => c.name));
    }

    if (options.all) {
      const listed = listPeople(workspace);
      // Reported whatever --as says: a broken file may not show the relationship.
      printFileWarnings(listed.warnings);
      let people = listed.people;
      if (options.as !== undefined) {
        people = people.filter((p) => p.record.as === options.as);
      }

      if (people.length === 0) {
        throw new NothingMatchedError(`No one is tracked${options.as === undefined ? "" : ` as ${options.as}`}, so no cases were written.`);
      }

      const outDir = caseOutputDir(workspace, options.cycle);
      let generated = 0;

      for (const person of people) {
        try {
          const data = buildCaseData(workspace, personRef(person), options.cycle);
          printFileWarnings(data.warnings);
          const { casePath, promptPath } = await writeCaseFiles(data, outDir, format, options.prompt);
          printSuccess(`${person.record.name}: ${casePath}`);
          if (promptPath) printSuccess(`${person.record.name} (prompt): ${promptPath}`);
          printUntagged(person.record.name, options.cycle, data.untagged);
          generated++;
        } catch (err) {
          if (err instanceof EmptyCaseError) {
            printFileWarnings(err.warnings);
            printWarning(`Skipped ${person.record.name}: no ${err.untagged?.files.length ? "tagged " : ""}notes in ${options.cycle}`);
            printUntagged(person.record.name, options.cycle, err.untagged);
          } else if (err instanceof LadderlineError) {
            // A missing or broken ladder affects this person only; the rest still generate.
            printWarning(`Skipped ${person.record.name} (ID: ${person.id}): ${err.message}`);
          } else {
            throw err;
          }
        }
      }
      if (generated === 0) {
        throw new NothingMatchedError(`No cases were written: nobody had notes to use for ${options.cycle}. The lines above say why.`);
      }
      console.log(`\n${generated} of ${people.length} case(s) generated in ${outDir}`);
      return;
    }

    const person = await pickPerson(workspace, personName);
    if (!person) return;
    let data: CaseData;
    try {
      data = buildCaseData(workspace, personRef(person), options.cycle);
    } catch (err) {
      if (err instanceof EmptyCaseError) {
        printFileWarnings(err.warnings);
        printUntagged(person.record.name, options.cycle, err.untagged);
      }
      throw err;
    }
    printFileWarnings(data.warnings);
    const outDir = caseOutputDir(workspace, options.cycle);
    const { casePath, promptPath } = await writeCaseFiles(data, outDir, format, options.prompt);
    printSuccess(`Case written: ${casePath}`);
    if (promptPath) printSuccess(`Prompt written: ${promptPath}`);
    printUntagged(data.personName, options.cycle, data.untagged);
  } catch (err) {
    const flags = `${format === "docx" ? "" : ` --format ${format}`}${options.prompt ? " --prompt" : ""}`;
    printErrorAndSetExitCode(err, (ref) => `ladderline case "${ref}" --cycle "${options.cycle}"${flags}`);
  }
}