import { matchPerson, type Person } from "../core/people.js";
import { AmbiguousPersonError, type ListedPerson } from "../core/errors.js";
import { printInfo } from "./output.js";
import { ask } from "./prompt.js";
import { isInteractive } from "./terminal.js";

interface PickOptions {
  /** untrack --purge: also finds archived people, but never by part of a name. */
  purge?: boolean;
  /** false inside repair itself */
  repairHint?: boolean;
}

/**
 * The person a command is about, from what was typed. Says who was matched if
 * it wasn't their whole name or ID. If several people match, a terminal shows a
 * numbered list to pick from; a script gets the error that lists them. Undefined
 * if the user pressed Enter to cancel.
 */
export async function pickPerson(workspace: string, ref: string, options: PickOptions = {}): Promise<Person | undefined> {
  const matchOptions = { includeArchived: options.purge, repairHint: options.repairHint };
  try {
    const { person, by } = matchPerson(workspace, ref, matchOptions);
    if (by === "partial" || by === "email") {
      const about = person.record.about ? ` (${person.record.about})` : "";
      printInfo(`"${ref.trim()}" matched ${person.record.name}${about}`);
    }
    return person;
  } catch (err) {
    if (!(err instanceof AmbiguousPersonError) || !isInteractive()) throw err;
    const chosen = await chooseFrom(ref, err.people);
    if (!chosen) {
      console.log("Nothing changed.");
      return undefined;
    }
    // Looked up again by ID, which also gives the right error for a broken person.yaml.
    return matchPerson(workspace, `id:${chosen.archived ? "archived/" : ""}${chosen.id}`, matchOptions).person;
  }
}

async function chooseFrom(ref: string, people: ListedPerson[]): Promise<ListedPerson | undefined> {
  console.log(`"${ref.trim()}" matches ${people.length} people:`);
  people.forEach((p, i) => {
    const detail = p.broken ? `ID: ${p.id} (person.yaml is broken)` : (p.detail ?? `ID: ${p.id}`);
    console.log(`  ${i + 1}. ${p.record.name} — ${detail}${p.archived ? " (archived)" : ""}`);
  });
  for (;;) {
    const answer = await ask("Which one? Type a number, or press Enter to cancel:");
    if (answer === "") return undefined;
    if (/^\d+$/.test(answer) && people[Number(answer) - 1]) return people[Number(answer) - 1];
    console.log(`"${answer}" isn't a number from 1 to ${people.length}.`);
  }
}
