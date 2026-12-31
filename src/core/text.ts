import { readFileSync } from "node:fs";
import { load as parseYaml } from "js-yaml";

/**
 * Text as Ladderline reads it: without a leading byte-order mark and with
 * Windows (CRLF) or old Mac (CR) line endings turned into plain LF. Files
 * saved by Notepad, Excel exports or Windows editors then read the same as
 * files written by Ladderline itself.
 */
export function normalizeText(raw: string): string {
  return raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
}

export function readTextFile(path: string): string {
  return normalizeText(readFileSync(path, "utf-8"));
}

/** Parses a YAML file after normalizeText(). Throws js-yaml's error for bad YAML. */
export function readYamlFile(path: string): unknown {
  return parseYaml(readTextFile(path));
}

/** The first line of an error message, for showing next to a file name. */
export function firstLineOf(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).split("\n")[0];
}
