import { z, type ZodTypeAny } from "zod";

import type { PlurkApplication } from "../../services/plurkApplication.js";

export interface ToolDefinition<TSchema extends ZodTypeAny> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: TSchema;
  readonly execute: (
    args: z.output<TSchema>,
    application: PlurkApplication,
  ) => Promise<unknown>;
}

const positiveLimitSchema = z.number().int().min(1).max(100).optional().default(20);

export function buildToolCatalog(
  application: PlurkApplication,
): Array<ToolDefinition<ZodTypeAny>> {
  return [
    {
      name: "plurk_get_me",
      description: "Return the authenticated Plurk account profile used by this server.",
      inputSchema: z.object({}),
      execute: async () => application.getMe("mcp"),
    },
    {
      name: "plurk_get_alerts",
      description: "Return recent normalized alert events for operational review.",
      inputSchema: z.object({ limit: positiveLimitSchema }),
      execute: async ({ limit }) => {
        const alerts = await application.getAlerts("mcp");
        return alerts.slice(0, limit);
      },
    },
    {
      name: "plurk_get_mentions_context",
      description:
        "Return recent mention-driven interactions and context suitable for summarization or reply planning.",
      inputSchema: z.object({ limit: positiveLimitSchema }),
      execute: async ({ limit }) => application.getMentionsContext("mcp", limit),
    },
    {
      name: "plurk_get_thread_context",
      description:
        "Return the parent plurk and normalized replies for a specific thread.",
      inputSchema: z.object({
        plurkId: z.number().int().positive(),
      }),
      execute: async ({ plurkId }) => application.getThreadContext("mcp", plurkId),
    },
    {
      name: "plurk_post",
      description:
        "Create a new Plurk post while enforcing the server-side daily post quota.",
      inputSchema: z.object({
        content: z.string().min(1),
        qualifier: z.string().min(1).max(12).optional(),
      }),
      execute: async ({ content, qualifier }) =>
        application.createPlurk("mcp", { content, qualifier }),
    },
    {
      name: "plurk_reply",
      description:
        "Reply to an eligible Plurk thread when it is an owned thread or an explicit mention.",
      inputSchema: z.object({
        plurkId: z.number().int().positive(),
        content: z.string().min(1),
        qualifier: z.string().min(1).max(12).optional(),
      }),
      execute: async ({ plurkId, content, qualifier }) =>
        application.createReply("mcp", { plurkId, content, qualifier }),
    },
  ];
}
