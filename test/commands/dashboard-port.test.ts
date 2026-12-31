import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { runDashboard } from "../../src/commands/dashboard.js";
import { captureOutput } from "../helpers/console.js";
import { freshWorkspace, type TempWorkspace } from "../helpers/workspaces.js";

// Loaded on demand by the command. Loading it here keeps a slow first load out of the test's own time limit.
beforeAll(async () => void (await import("../../src/dashboard/server.js")), 60_000);

let ws: TempWorkspace;
let originalCwd: string;
let output: ReturnType<typeof captureOutput>;
const servers: Server[] = [];

beforeEach(() => {
  originalCwd = process.cwd();
  ws = freshWorkspace();
  process.chdir(ws.dir);
  output = captureOutput();
});

afterEach(async () => {
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  process.exitCode = undefined;
  for (const s of servers.splice(0)) await new Promise((r) => s.close(r));
  ws.cleanup();
});

async function start(port: string) {
  const server = await runDashboard({ port });
  if (server) servers.push(server);
  return server;
}

describe("9. --port", () => {
  it.each(["abc", "42abc", "-1", "65536", "80.5", "", " ", "1e3", "0x50"])("refuses %j", async (port) => {
    expect(await start(port)).toBeUndefined();
    expect(process.exitCode).toBe(1);
    expect(output.text()).toMatch(/isn't a valid --port/);
  });

  it("says when the port is in use, and suggests one that works", async () => {
    const holder = createServer();
    servers.push(holder);
    await new Promise<void>((r) => holder.listen(0, "127.0.0.1", r));
    const { port } = holder.address() as AddressInfo;

    expect(await start(String(port))).toBeUndefined();
    expect(process.exitCode).toBe(1);
    expect(output.text()).toContain(`Port ${port} is already in use`);
    const suggested = /ladderline dashboard --port (\d+)/.exec(output.text())?.[1];
    expect(suggested).toBeDefined();
    expect(suggested).not.toBe(String(port));
    expect(await start(suggested!)).toBeDefined();
  });
});
