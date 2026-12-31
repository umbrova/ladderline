import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

/** Every module loaded by a static import, starting from a source file: what each command pays for at startup. */
function staticImports(entry: string): Set<string> {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const [, spec] of source.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^"']*?\sfrom\s+)?["']([^"']+)["']/gm)) {
      if (spec.startsWith(".")) visit(resolve(dirname(file), spec.replace(/\.js$/, ".ts")));
      else packages.add(spec);
    }
  };
  visit(entry);
  return packages;
}

describe("11. big packages load only in the commands that use them", () => {
  it("cli.ts doesn't load express or docx at startup", () => {
    const packages = staticImports(join(SRC, "cli.ts"));
    expect(packages).toContain("commander"); // the walk really found something
    expect(packages).toContain("adm-zip");
    expect(packages).not.toContain("express");
    expect(packages).not.toContain("docx");
  });

  it("the modules that use them still do", () => {
    expect(staticImports(join(SRC, "dashboard", "server.ts"))).toContain("express");
    expect(staticImports(join(SRC, "core", "case-docx.ts"))).toContain("docx");
  });
});
