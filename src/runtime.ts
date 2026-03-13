import { createRuntimeContext } from "./app.js";
import { startDebugServer } from "./transports/debug/server.js";
import { runMcpServer } from "./transports/mcp/server.js";

export async function runCli(mode: "mcp" | "debug"): Promise<void> {
  const runtime = await createRuntimeContext();

  if (mode === "debug") {
    const handle = await startDebugServer(runtime.application);
    process.stderr.write(`Plurk MCP debug console listening on ${handle.url}\n`);
    const shutdown = async () => {
      await handle.close();
      process.exit(0);
    };
    process.once("SIGINT", () => void shutdown());
    process.once("SIGTERM", () => void shutdown());
    return;
  }

  await runMcpServer(runtime.application);
}
