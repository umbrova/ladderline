import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { loadLadder } from "../../src/core/ladder.js";
import { listPeople, resolvePerson, trackPerson } from "../../src/core/people.js";
import type { LadderlineError } from "../../src/core/errors.js";
import { runInit } from "../../src/commands/init.js";
import { createDashboardServer } from "../../src/dashboard/server.js";
import { setUpCommand, type CommandSetup } from "../helpers/command.js";
import { LADDER } from "../helpers/workspaces.js";

const LIST = "ladderline ladder list";
let ws: CommandSetup;
afterEach(() => ws.cleanup());

function suggestionOf(run: () => unknown): string {
  try {
    run();
  } catch (err) {
    return (err as LadderlineError).suggestion ?? "";
  }
  throw new Error("expected an error");
}

/** Every hint that mentions a ladder. */
function hints(): string[] {
  mkdirSync(join(ws.workspace, "broken"));
  writeFileSync(join(ws.workspace, "broken", "person.yaml"), "name: Broken\n");
  mkdirSync(join(ws.workspace, "existing"));
  writeFileSync(join(ws.workspace, "existing", "person.yaml"), "name: Existing\nladder: x.yaml\nas: report\n");
  return [
    suggestionOf(() => resolvePerson(ws.workspace, "Completely Unknown")),
    suggestionOf(() => resolvePerson(ws.workspace, "id:completely-unknown")),
    suggestionOf(() => trackPerson(ws.workspace, "Existing", { ladder: "x.yaml", as: "report" })),
    suggestionOf(() => loadLadder(ws.workspace, "../x.yaml")),
    listPeople(ws.workspace).warnings.find((w) => w.personId === "broken")!.suggestion!,
  ];
}

describe("6. hints name a ladder that exists in this workspace", () => {
  it("the only one, if there is just one (a leftover person.yaml in ladders/ doesn't count)", () => {
    ws = setUpCommand("0.1.x");
    for (const hint of hints()) {
      expect(hint).toContain(LADDER);
      expect(hint).not.toMatch(/any-role|<file>/);
    }
  });

  it("<file> and where to look, if there are several", () => {
    ws = setUpCommand("new");
    for (const hint of hints()) {
      expect(hint).toContain("<file>");
      expect(hint).toContain(LIST);
      expect(hint).not.toMatch(/any-role|engineering-ladder/);
    }
  });

  it("how to add one, if there are none", () => {
    ws = setUpCommand("new");
    rmSync(join(ws.workspace, "ladders"), { recursive: true });
    for (const hint of hints()) {
      expect(hint).toContain("ladderline ladder add <file>");
      expect(hint).not.toMatch(/any-role|engineering-ladder/);
    }
  });

  it("quotes a file name with spaces in a command", () => {
    ws = setUpCommand("0.1.x");
    writeFileSync(join(ws.workspace, "ladders", "my ladder.yaml"), readFileSync(join(ws.workspace, "ladders", LADDER)));
    unlinkSync(join(ws.workspace, "ladders", LADDER));
    expect(suggestionOf(() => resolvePerson(ws.workspace, "Completely Unknown"))).toContain('--ladder "my ladder.yaml"');
  });

  it("init, whose new workspace has two", () => {
    ws = setUpCommand("new");
    const folder = join(ws.dir, "other");
    mkdirSync(folder);
    process.chdir(folder);
    runInit({});
    expect(ws.output.text()).toContain('ladderline track "Name" --ladder <file> --as report');
    expect(ws.output.text()).toContain(LIST);
  });
});

describe("6. the dashboard's hint when no one is tracked", () => {
  let server: Server;
  afterEach(() => new Promise((r) => server.close(r)));
  const peopleFrom = async (workspace: string) => {
    server = createDashboardServer(workspace).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    return (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/people`)).json();
  };

  it("comes from the workspace: its only ladder", async () => {
    ws = setUpCommand("0.1.x");
    expect((await peopleFrom(ws.workspace)).ladderHint).toEqual({ value: LADDER });
  });

  it("or <file> and where to look", async () => {
    ws = setUpCommand("new");
    expect((await peopleFrom(ws.workspace)).ladderHint).toEqual({ value: "<file>", tip: `See your ladders: ${LIST}` });
  });

  it("and the page has no ladder name of its own", () => {
    ws = setUpCommand("new");
    const appJs = readFileSync(fileURLToPath(new URL("../../src/dashboard/public/app.js", import.meta.url)), "utf8");
    expect(appJs).not.toMatch(/[\w-]+-ladder\.yaml/);
    expect(appJs).toMatch(/esc\(ladderHint\.value\)/);
    expect(appJs).toMatch(/esc\(ladderHint\.tip\)/);
  });
});
