import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createWorkspace } from "../../src/core/workspace.js";

const FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));

export interface TempWorkspace {
  /** The temp folder that contains ladderline/. */
  dir: string;
  /** The ladderline/ workspace folder itself. */
  workspace: string;
  cleanup: () => void;
}

/**
 * A fresh copy of a fixture workspace in its own temp folder. Tests only ever
 * touch the copy, never test/fixtures itself.
 */
export function copyFixture(name = "workspace-0.1.x"): TempWorkspace {
  const dir = mkdtempSync(join(tmpdir(), "ladderline-test-"));
  cpSync(join(FIXTURES, name), dir, { recursive: true });
  const workspace = join(dir, "ladderline");
  return { dir, workspace, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** A brand-new, empty workspace in its own temp folder. */
export function freshWorkspace(): TempWorkspace {
  const dir = mkdtempSync(join(tmpdir(), "ladderline-test-"));
  const workspace = createWorkspace(dir);
  return { dir, workspace, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** The ladder in the 0.1.x fixture. New workspaces don't have it. */
export const LADDER = "generic-ic-ladder.yaml";

/** The same skills in a new workspace, under the file's new name. */
export const NEW_LADDER = "engineering-ladder.yaml";
