import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import type { PlurkApplication } from "../../services/plurkApplication.js";
import { createToolErrorResult, createToolSuccessResult } from "../shared/toolResult.js";
import { buildToolCatalog } from "./toolCatalog.js";

export function createMcpServer(application: PlurkApplication): McpServer {
  const server = new McpServer({
    name: "plurk-mcp",
    version: "0.1.0",
  });

  for (const tool of buildToolCatalog(application)) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.inputSchema,
      },
      async (args) => {
        try {
          const result = await tool.execute(args, application);
          return createToolSuccessResult(result);
        } catch (error) {
          return createToolErrorResult(error);
        }
      },
    );
  }

  return server;
}

export async function runMcpServer(application: PlurkApplication): Promise<void> {
  const server = createMcpServer(application);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
