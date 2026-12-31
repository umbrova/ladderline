import { describe, it, expect } from "vitest";
import { workspacePathOf } from "../../src/core/import.js";

// Worked out the same way on every OS, so a zip that is refused on Windows is refused on Linux and macOS too.
describe("where a zip entry would land inside ladderline/", () => {
  it.each([
    ["ladderline/priya/person.yaml", "priya/person.yaml"],
    ["ladderline\\priya\\person.yaml", "priya/person.yaml"],
    ["ladderline/a/../b.md", "b.md"],
    ["ladderline/", ""],
  ])("%j → %j", (name, path) => expect(workspacePathOf(name)).toBe(path));

  it.each(["ladderline/..\\..\\evil.txt", "ladderline\\..\\evil.txt", "ladderline/../evil.txt", "../evil.txt", "/ladderline/x", "\\\\server\\x", "C:\\x", "ladderline-other/x", "x.md", ""])(
    "refuses %j",
    (name) => expect(workspacePathOf(name)).toBeUndefined()
  );
});
