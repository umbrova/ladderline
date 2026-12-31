import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createWorkspace } from "../../src/core/workspace.js";
import { runDashboard } from "../../src/commands/dashboard.js";

// Loaded on demand by the command. Loading it here keeps a slow first load out of the test's own time limit.
beforeAll(async () => void (await import("../../src/dashboard/server.js")), 60_000);

describe("ladderline dashboard command", () => {
  let testDir: string;
  let originalCwd: string;
  let server: Server | undefined;

  beforeAll(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "ladderline-test-"));
    createWorkspace(testDir);
    process.chdir(testDir);
  });

  afterAll(async () => {
    process.chdir(originalCwd);
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    rmSync(testDir, { recursive: true, force: true });
  });

  it("listens on 127.0.0.1 only and prints that address", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    server = await runDashboard({ port: "0" });
    expect(server).toBeDefined();
    if (!server!.listening) await new Promise((resolve) => server!.once("listening", resolve));

    const address = server!.address() as AddressInfo;
    expect(address.address).toBe("127.0.0.1");

    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    expect(log.mock.calls.flat().join("\n")).toContain(`http://127.0.0.1:${address.port}`);
    log.mockRestore();
  });
});
