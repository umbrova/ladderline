import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";

/** True if `child` is a folder directly inside `parent` (not `parent` itself, not deeper, not outside). */
export function isDirectChildFolder(parent: string, child: string): boolean {
  const resolvedChild = resolve(child);
  const name = basename(resolvedChild);
  return dirname(resolvedChild) === resolve(parent) && name !== "" && name !== "." && name !== "..";
}

/** True if `child` is somewhere inside `parent` (and is not `parent` itself). */
export function isInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
