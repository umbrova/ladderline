import { vi } from "vitest";
import { captureOutput } from "./console.js";
import { copyFixture, freshWorkspace, type TempWorkspace } from "./workspaces.js";

export interface CommandSetup extends TempWorkspace {
  output: ReturnType<typeof captureOutput>;
}

/** Runs from a temp workspace's folder with the console captured. cleanup() puts everything back. */
export function setUpCommand(kind: "0.1.x" | "new"): CommandSetup {
  const originalCwd = process.cwd();
  const ws = kind === "new" ? freshWorkspace() : copyFixture();
  process.chdir(ws.dir);
  return {
    ...ws,
    output: captureOutput(),
    cleanup: () => {
      vi.restoreAllMocks();
      process.chdir(originalCwd);
      process.exitCode = undefined;
      ws.cleanup();
    },
  };
}
