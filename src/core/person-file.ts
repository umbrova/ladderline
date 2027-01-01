import { isDeepStrictEqual } from "node:util";
import { load as parseYaml, dump as dumpYaml } from "js-yaml";
import { InvalidAboutError, InvalidEmailError, LadderlineError } from "./errors.js";
import { normalizeText } from "./text.js";

/**
 * The optional email and about fields of a person.yaml, and changing that file
 * without touching anything else someone wrote in it.
 */

export const ABOUT_MAX_LENGTH = 80;

const EMAIL = /^[^\s@<>(),;:"\\\p{C}]+@[^\s@<>(),;:"\\\p{C}]+$/u;
const CONTAINS_EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const CONTROL = /[\p{Cc}\u2028\u2029]/u;

/** True if the text can be used as an email. */
export function isEmail(value: string): boolean {
  return EMAIL.test(value.trim());
}

/** How two emails compare. */
export function emailKey(email: string): string {
  return email.normalize("NFC").trim().toLowerCase();
}

/** An email as typed, trimmed. Undefined if it's empty. */
export function parseEmail(value: string): string | undefined {
  const email = value.trim();
  if (email === "") return undefined;
  if (!isEmail(email)) throw new InvalidEmailError(email);
  return email;
}

/** An About line as typed, trimmed. Undefined if it's empty. */
export function parseAbout(value: string): string | undefined {
  const about = value.trim();
  if (about === "") return undefined;
  if (CONTROL.test(about)) throw new InvalidAboutError("it must be one line of text");
  if ([...about].length > ABOUT_MAX_LENGTH) throw new InvalidAboutError(`it can have at most ${ABOUT_MAX_LENGTH} characters`);
  // About is shown in places where an email never is, like a filtered export.
  if (CONTAINS_EMAIL.test(about)) throw new InvalidAboutError("it contains an email address, which belongs in --email");
  return about;
}

/** email or about as found in a file, on one line. Undefined if it's empty or not text: never a reason to refuse the file. */
export function readTextField(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  return String(value).replace(/\s+/g, " ").trim() || undefined;
}

export interface PersonChanges {
  name?: string;
  /** Undefined clears it. */
  email?: string;
  about?: string;
}

/**
 * Sets name, email or about in a person.yaml's text (a key that is present but
 * undefined is removed). Comments, other fields, their order, the line endings
 * and a byte-order mark stay as they are. The result is read back to check it;
 * a file written in a way this can't change safely is refused.
 */
export function setPersonFields(raw: string, changes: PersonChanges): string {
  const bom = raw.startsWith("\uFEFF") ? "\uFEFF" : "";
  const parts = raw.slice(bom.length).split(/(\r\n|\r|\n)/);
  const lines: Array<{ text: string; end: string }> = [];
  for (let i = 0; i < parts.length; i += 2) lines.push({ text: parts[i], end: parts[i + 1] ?? "" });

  let insertAfter = entryRange(lines, "name")?.last ?? -1;
  for (const key of ["name", "email", "about"] as const) {
    const range = entryRange(lines, key);
    if (!(key in changes)) {
      if (range) insertAfter = range.last;
      continue;
    }
    const value = changes[key];
    const text = value === undefined ? undefined : dumpYaml({ [key]: value }, { lineWidth: -1 }).trimEnd();
    if (range) {
      const { end } = lines[range.last];
      lines.splice(range.first, range.last - range.first + 1, ...(text === undefined ? [] : [{ text, end }]));
      if (text !== undefined) insertAfter = range.first;
    } else if (text !== undefined) {
      const before = lines[insertAfter];
      const end = before?.end || "\n";
      if (before && before.end === "") {
        before.end = end;
        lines.splice(insertAfter + 1, 0, { text, end: "" });
      } else {
        lines.splice(insertAfter + 1, 0, { text, end });
      }
      insertAfter++;
    }
  }
  const result = bom + lines.map((l) => l.text + l.end).join("");

  const expected = { ...(parseYaml(normalizeText(raw)) as Record<string, unknown>), ...changes };
  for (const key of ["email", "about"] as const) if (expected[key] === undefined) delete expected[key];
  let actual: unknown;
  try {
    actual = parseYaml(normalizeText(result));
  } catch {
    // Not valid YAML any more: refused below.
  }
  if (!isDeepStrictEqual(actual, expected)) {
    throw new LadderlineError(`This person.yaml is written in a way Ladderline can't change safely, so edit it by hand.`, `Nothing was changed.`);
  }
  return result;
}

/** The lines one top-level field takes up, including a value that goes on over several lines. */
function entryRange(lines: Array<{ text: string }>, key: string): { first: number; last: number } | undefined {
  const start = new RegExp(`^(["']?)${key}\\1[ \\t]*:(?=\\s|$)(.*)$`);
  const first = lines.findIndex((l) => start.test(l.text));
  if (first === -1) return undefined;
  // In a | or > value, a line starting with # is text. Anywhere else it's a comment, which stays.
  const isBlock = /^\s*[|>]/.test(start.exec(lines[first].text)![2]);
  let last = first;
  for (let i = first + 1; i < lines.length; i++) {
    const { text } = lines[i];
    if (text.trim() === "" || (!isBlock && /^\s*#/.test(text))) continue;
    if (!/^(\s|-(\s|$))/.test(text)) break;
    last = i;
  }
  return { first, last };
}

/** The email in a person.yaml's text. In a file that isn't valid YAML, read from its email: line alone. */
function emailIn(raw: string): string | undefined {
  const text = normalizeText(raw);
  for (const source of [text, /^email[ \t]*:.*$/m.exec(text)?.[0] ?? ""]) {
    try {
      return readTextField((parseYaml(source) as { email?: unknown } | null | undefined)?.email);
    } catch {
      // Try the line, or give up.
    }
  }
  return undefined;
}

/**
 * The person.yaml to save when `incoming` replaces `saved`. Incoming files often
 * have no email because a filtered export leaves it out, so a missing one
 * never removes the saved one. If a filtered export of the saved file would
 * give exactly the incoming one, the saved file stays as it is, comments included.
 */
export function keepSavedEmail(saved: string, incoming: string): string {
  const email = emailIn(saved);
  if (email === undefined || emailIn(incoming) !== undefined) return incoming;
  try {
    if (withoutEmail(saved) === incoming) return saved;
  } catch {
    // The saved file isn't valid YAML, so it can't have been exported.
  }
  try {
    return setPersonFields(incoming, { email });
  } catch (err) {
    // Written in an unusual way, like {name: Meera}: write it again from its fields.
    if (!(err instanceof LadderlineError)) throw err;
    return dumpYaml({ ...(parseYaml(normalizeText(incoming)) as Record<string, unknown>), email }, { lineWidth: -1 });
  }
}

/**
 * A person.yaml for a filtered export, which someone else may read: without the
 * email. A file with no sign of one is copied as it is. Otherwise it's written
 * again from its fields, because a comment could mention the email too.
 */
export function withoutEmail(raw: string): string {
  if (!/@|e-?mail/i.test(raw)) return raw;
  const fields = parseYaml(normalizeText(raw)) as Record<string, unknown>;
  const kept = Object.entries(fields).filter(([key, value]) => !/^e-?mail$/i.test(key) && !(key === "about" && CONTAINS_EMAIL.test(String(value))));
  return dumpYaml(Object.fromEntries(kept), { lineWidth: -1 });
}
