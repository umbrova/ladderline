import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findWorkspaceRoot } from "../core/workspace.js";
import { buildCaseData, formatCaseAsMarkdown, buildPromptText, CaseData } from "../core/case.js";
import { renderCaseAsDocx } from "../core/case-docx.js";
import { listPeople, personRef } from "../core/people.js";
import { listCycles, assertSafeCycleName } from "../core/cycles.js";
import { isDirectChildFolder } from "../core/safe-path.js";
import { CycleNotFoundError, EmptyCaseError, InvalidCycleNameError, LadderlineError } from "../core/errors.js";
import { printSuccess, printWarning, printErrorAndSetExitCode, printFileWarnings } from "./output.js";

interface CaseOptions {
  cycle: string;
  format?: "docx" | "md";
  all?: boolean;
  as?: string;
  prompt?: boolean;
}

/**
 * cases/<cycle>/, refusing a cycle name that isn't one safe folder name.
 * Cycle names normally pass this already (cycle add checks them), but
 * cycles.yaml can be edited by hand or come from an imported zip.
 */
function caseOutputDir(cycleName: string): string {
  assertSafeCycleName(cycleName);
  const casesRoot = join(process.cwd(), "cases");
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
function freeCasePaths(outDir: string, slug: string, format: "docx" | "md", prompt?: boolean) {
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
  format: "docx" | "md",
  prompt?: boolean
): Promise<{ casePath: string; promptPath?: string }> {
  mkdirSync(outDir, { recursive: true });
  // Named after the person's ID (their folder), so two people called Priya never share a file.
  const paths = freeCasePaths(outDir, data.personId, format, prompt);

  // "wx" fails instead of overwriting, in case a file appeared in the meantime.
  const content = format === "docx" ? await renderCaseAsDocx(data) : formatCaseAsMarkdown(data);
  writeFileSync(paths.casePath, content, { flag: "wx" });
  if (paths.promptPath) {
    writeFileSync(paths.promptPath, buildPromptText(data), { flag: "wx" });
  }

  return paths;
}

export async function runCase(personName: string, options: CaseOptions): Promise<void> {
  const format = options.format ?? "docx";

  try {
    const workspace = findWorkspaceRoot();

    if (options.all) {
      const cycles = listCycles(workspace);
      if (!cycles.some((c) => c.name === options.cycle)) {
        throw new CycleNotFoundError(options.cycle, cycles.map((c) => c.name));
      }

      const listed = listPeople(workspace);
      // Reported whatever --as says: a broken file may not show the relationship.
      printFileWarnings(listed.warnings);
      let people = listed.people;
      if (options.as) {
        people = people.filter((p) => p.record.as === options.as);
      }

      const outDir = caseOutputDir(options.cycle);
      let generated = 0;

      for (const person of people) {
        try {
          const data = buildCaseData(workspace, personRef(person), options.cycle);
          printFileWarnings(data.warnings);
          const { casePath, promptPath } = await writeCaseFiles(data, outDir, format, options.prompt);
          printSuccess(`${person.record.name}: ${casePath}`);
          if (promptPath) printSuccess(`${person.record.name} (prompt): ${promptPath}`);
          generated++;
        } catch (err) {
          if (err instanceof EmptyCaseError) {
            printFileWarnings(err.warnings);
            printWarning(`Skipped ${person.record.name}: no notes in ${options.cycle}`);
          } else if (err instanceof LadderlineError) {
            // A missing or broken ladder affects this person only; the rest still generate.
            printWarning(`Skipped ${person.record.name} (ID: ${person.id}): ${err.message}`);
          } else {
            throw err;
          }
        }
      }
      console.log(`\n${generated} of ${people.length} case(s) generated in ${outDir}`);
      return;
    }

    let data: CaseData;
    try {
      data = buildCaseData(workspace, personName, options.cycle);
    } catch (err) {
      if (err instanceof EmptyCaseError) printFileWarnings(err.warnings);
      throw err;
    }
    printFileWarnings(data.warnings);
    const outDir = caseOutputDir(options.cycle);
    const { casePath, promptPath } = await writeCaseFiles(data, outDir, format, options.prompt);
    printSuccess(`Case written: ${casePath}`);
    if (promptPath) printSuccess(`Prompt written: ${promptPath}`);
  } catch (err) {
    const flags = `${format === "docx" ? "" : ` --format ${format}`}${options.prompt ? " --prompt" : ""}`;
    printErrorAndSetExitCode(err, (ref) => `ladderline case "${ref}" --cycle "${options.cycle}"${flags}`);
  }
}