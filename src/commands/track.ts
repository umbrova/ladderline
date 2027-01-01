import { findWorkspaceRoot } from "../core/workspace.js";
import { assertTrackOptions, isSameName, sharesWord, trackPersonDetailed, type TrackOptions } from "../core/people.js";
import { isEmail } from "../core/person-file.js";
import { EmailTakenError, InvalidAboutError, InvalidEmailError, PersonAlreadyTrackedError } from "../core/errors.js";
import { ask, confirm } from "./prompt.js";
import { printInfo, printSuccess, printWarning, printErrorAndSetExitCode } from "./output.js";
import { isInteractive } from "./terminal.js";

export async function runTrack(name: string, options: TrackOptions): Promise<void> {
  try {
    const workspace = findWorkspaceRoot();
    try {
      const { id, notices } = trackPersonDetailed(workspace, name, options);
      printSuccess(`Now tracking "${name}" (${options.as}) against ${options.ladder} — ID: ${id}`);
      for (const notice of notices) printInfo(notice);
    } catch (err) {
      if (!(err instanceof PersonAlreadyTrackedError) || !isInteractive()) throw err;
      assertTrackOptions(workspace, options);
      await askWhoElse(workspace, name, options);
    }
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}

/** Someone else has this name: asks for the full name, or else one detail that tells the two apart. */
async function askWhoElse(workspace: string, takenName: string, options: TrackOptions): Promise<void> {
  let name = takenName;
  for (;;) {
    console.log(`"${name}" is already on your list.`);
    console.log("If this is someone else with a longer name, type their full name.");
    const fullName = await ask("If they have exactly the same name, press Enter:");
    if (fullName === "" || isSameName(fullName, name)) return addNamesake(workspace, name, options);

    // Probably an answer to another question, like their team or email, and not a name.
    const unlikely = !sharesWord(fullName, name) || fullName.includes("@");
    if (unlikely && !(await confirm(`Add a new person called "${fullName}"?`))) continue;
    try {
      return add(workspace, fullName, options, options.about?.trim());
    } catch (err) {
      if (!(err instanceof PersonAlreadyTrackedError)) throw err;
      name = fullName;
    }
  }
}

/** Adds another person with exactly this name. Asks again if the answer can't be used; Enter cancels. */
async function addNamesake(workspace: string, name: string, options: TrackOptions): Promise<void> {
  for (;;) {
    const detail = await ask("How will you tell them apart? Type a team, job or city, or their email (Enter to cancel):");
    if (detail === "") {
      console.log("Nothing changed.");
      return;
    }
    // One word with an @ is meant as an email, even if it isn't a valid one yet.
    const field = isEmail(detail) || /^\S*@\S*$/.test(detail) ? "email" : "about";
    try {
      return add(workspace, name, { ...options, [field]: detail }, detail);
    } catch (err) {
      if (err instanceof PersonAlreadyTrackedError) printWarning(`Another ${name} already has "${detail}". Type something different.`);
      else if (err instanceof EmailTakenError || err instanceof InvalidEmailError || err instanceof InvalidAboutError) printWarning(err.message);
      else throw err;
    }
  }
}

function add(workspace: string, name: string, options: TrackOptions, detail?: string): void {
  const { notices } = trackPersonDetailed(workspace, name, options);
  printSuccess(`Added ${name}${detail ? ` (${detail})` : ""}.`);
  for (const notice of notices) printInfo(notice);
}
