import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const cliPath = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));

describe("ladderline --version", () => {
  it("prints the version from package.json", () => {
    const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
    const output = execFileSync(process.execPath, ["--import", "tsx", cliPath, "--version"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(output.trim()).toBe(version);
  }, 30_000); // starts the real CLI, which can be slow on a busy machine
});
