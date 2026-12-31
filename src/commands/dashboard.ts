import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { findWorkspaceRoot } from "../core/workspace.js";
import { InvalidPortError, PortUnavailableError } from "../core/errors.js";
import { printSuccess, printErrorAndSetExitCode } from "./output.js";

// Bind to loopback only, so the dashboard (which serves people-data) can't
// be reached from other devices on the network.
const HOST = "127.0.0.1";
const DEFAULT_PORT = "4200";

/** A port number from 0 to 65535 (0 lets the computer pick a free one). */
function parsePort(value: string): number {
  if (!/^\d{1,5}$/.test(value) || Number(value) > 65535) throw new InvalidPortError(value);
  return Number(value);
}

function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

/** The next port after `port` that can really be opened, or any free one. */
async function findFreePort(port: number): Promise<number> {
  const { createServer } = await import("node:http");
  const nearby = Array.from({ length: 20 }, (_, i) => port + 1 + i).filter((p) => p <= 65535);
  for (const candidate of [...nearby, 0]) {
    const probe = createServer();
    try {
      await listen(probe, candidate);
    } catch {
      continue;
    }
    const free = (probe.address() as AddressInfo).port;
    await new Promise((resolve) => probe.close(resolve));
    return free;
  }
  return 0;
}

export async function runDashboard(options: { port?: string }): Promise<Server | undefined> {
  try {
    const workspace = findWorkspaceRoot();
    const port = parsePort(options.port ?? DEFAULT_PORT);

    // Loaded here, not at the top, so other commands don't wait for the web server's packages.
    const [{ createServer }, { createDashboardServer }] = await Promise.all([import("node:http"), import("../dashboard/server.js")]);
    const server = createServer(createDashboardServer(workspace));
    try {
      await listen(server, port);
    } catch (err) {
      const { code } = err as NodeJS.ErrnoException;
      // EACCES: the system keeps this port for itself (Windows also reserves whole ranges).
      if (code !== "EADDRINUSE" && code !== "EACCES") throw err;
      throw new PortUnavailableError(port, code === "EADDRINUSE", await findFreePort(port));
    }
    printSuccess(`Dashboard running at http://${HOST}:${(server.address() as AddressInfo).port}`);
    return server;
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}
