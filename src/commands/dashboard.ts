import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { findWorkspaceRoot } from "../core/workspace.js";
import { createDashboardServer } from "../dashboard/server.js";
import { printSuccess, printErrorAndSetExitCode } from "./output.js";

// Bind to loopback only, so the dashboard (which serves people-data) can't
// be reached from other devices on the network.
const HOST = "127.0.0.1";

export function runDashboard(options: { port?: string }): Server | undefined {
  try {
    const workspace = findWorkspaceRoot();
    const port = options.port ? parseInt(options.port, 10) : 4200;

    const app = createDashboardServer(workspace);
    const server = app.listen(port, HOST, () => {
      const boundPort = (server.address() as AddressInfo).port;
      printSuccess(`Dashboard running at http://${HOST}:${boundPort}`);
    });
    return server;
  } catch (err) {
    printErrorAndSetExitCode(err);
  }
}
