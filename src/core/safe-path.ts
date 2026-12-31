import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";

/** True if `child` is a file or folder directly inside `parent` (not `parent` itself, not deeper, not outside). */
export function isDirectChildFolder(parent: string, child: string): boolean {
  const resolvedChild = resolve(child);
  const name = basename(resolvedChild);
  return dirname(resolvedChild) === resolve(parent) && name !== "" && name !== "." && name !== "..";
}

/**
 * True if a file system could treat this file or folder name as .git: any
 * letter case, and the other spellings Windows (GIT~1, ".git.", ".git::…") and
 * macOS (invisible characters) take for the same name.
 */
function isGitName(name: string): boolean {
  const plain = name
    .replace(/[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g, "")
    .split(":")[0]
    .replace(/[. ]+$/, "")
    .toLowerCase();
  return plain === ".git" || /^git~\d+$/.test(plain);
}

/** The .git that a path (with forward slashes) is or is inside, like "notes/.git", or undefined. */
export function gitRootOf(path: string): string | undefined {
  const parts = path.split("/");
  const index = parts.findIndex(isGitName);
  return index === -1 ? undefined : parts.slice(0, index + 1).join("/");
}

/** True if `child` is somewhere inside `parent` (and is not `parent` itself). */
export function isInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
