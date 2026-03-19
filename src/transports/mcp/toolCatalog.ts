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
const credentialsSchema = z.object({
  appKey: z.string().min(1),
  appSecret: z.string().min(1),
  accessToken: z.string().min(1),
  accessTokenSecret: z.string().min(1),
});

export function buildToolCatalog(
  application: PlurkApplication,
): Array<ToolDefinition<ZodTypeAny>> {
  return [
    {
      name: "plurk_get_me",
      description: "Return the authenticated Plurk account profile for the credentials supplied in this call.",
      inputSchema: z.object({ credentials: credentialsSchema }),
      execute: async ({ credentials }) => application.getMe("mcp", credentials),
    },
    {
      name: "plurk_get_alerts",
      description: "Return recent normalized alert events for the credentials supplied in this call.",
      inputSchema: z.object({
        credentials: credentialsSchema,
        limit: positiveLimitSchema,
      }),
      execute: async ({ credentials, limit }) => {
        const alerts = await application.getAlerts("mcp", credentials);
        return alerts.slice(0, limit);
      },
    },
    {
      name: "plurk_get_mentions_context",
      description:
        "Return recent mention-driven interactions and context suitable for summarization or reply planning for the supplied credentials.",
      inputSchema: z.object({
        credentials: credentialsSchema,
        limit: positiveLimitSchema,
      }),
      execute: async ({ credentials, limit }) =>
        application.getMentionsContext("mcp", credentials, limit),
    },
    {
      name: "plurk_get_thread_context",
      description:
        "Return the parent plurk and normalized replies for a specific thread using the supplied credentials.",
      inputSchema: z.object({
        credentials: credentialsSchema,
        plurkId: z.number().int().positive(),
      }),
      execute: async ({ credentials, plurkId }) =>
        application.getThreadContext("mcp", credentials, plurkId),
    },
    {
      name: "plurk_post",
      description:
        "Create a new Plurk post for the supplied credentials while enforcing the server-side daily post quota.",
      inputSchema: z.object({
        credentials: credentialsSchema,
        content: z.string().min(1),
        qualifier: z.string().min(1).max(12).optional(),
      }),
      execute: async ({ credentials, content, qualifier }) =>
        application.createPlurk("mcp", credentials, { content, qualifier }),
    },
    {
      name: "plurk_reply",
      description:
        "Reply to an eligible Plurk thread for the supplied credentials when it is an owned thread or an explicit mention.",
      inputSchema: z.object({
        credentials: credentialsSchema,
        plurkId: z.number().int().positive(),
        content: z.string().min(1),
        qualifier: z.string().min(1).max(12).optional(),
      }),
      execute: async ({ credentials, plurkId, content, qualifier }) =>
        application.createReply("mcp", credentials, { plurkId, content, qualifier }),
    },
  ];
}
