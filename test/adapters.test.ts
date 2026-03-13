import assert from "node:assert/strict";
import test from "node:test";

import type {
  AlertEvent,
  AuditEvent,
  MentionContext,
  ProfileData,
  SanitizedConfigSummary,
  ThreadContext,
  WriteResult,
} from "../src/domain/types.js";
import { startDebugServer } from "../src/transports/debug/server.js";
import { buildToolCatalog } from "../src/transports/mcp/toolCatalog.js";

function buildFakeApp() {
  const summary: SanitizedConfigSummary = {
    timeZone: "UTC",
    dailyPostLimit: 10,
    replyCooldownMinutes: 15,
    debugHost: "127.0.0.1",
    debugPort: 0,
    dataDirectory: "/tmp/data",
    auditDirectory: "/tmp/data/audit",
    policyStatePath: "/tmp/data/policy-state.json",
    hasAppKey: true,
    hasAppSecret: true,
    hasAccessToken: true,
    hasAccessTokenSecret: true,
  };

  return {
    getSanitizedConfigSummary: (): SanitizedConfigSummary => summary,
    getRecentAuditEntries: async (): Promise<AuditEvent[]> => [],
    getMe: async (): Promise<ProfileData> => ({ id: 1, nickName: "ops", raw: {} }),
    getAlerts: async (): Promise<AlertEvent[]> => [],
    getMentionsContext: async (): Promise<MentionContext[]> => [],
    getThreadContext: async (adapter: "mcp" | "web", plurkId: number): Promise<ThreadContext> => ({
      plurk: {
        plurkId,
        content: "hello @ops",
        contentRaw: "hello @ops",
        author: { id: 2, nickName: "alice" },
        mentionsOperator: true,
        raw: {},
      },
      responses: [],
      participants: [],
      raw: {},
    }),
    createPlurk: async (): Promise<WriteResult> => ({
      action: "create-plurk",
      plurkId: 22,
      raw: {},
    }),
    createReply: async (): Promise<WriteResult> => ({
      action: "respond-to-plurk",
      plurkId: 22,
      responseId: 33,
      raw: {},
    }),
  };
}

test("buildToolCatalog exposes only the approved v1 tools", () => {
  const catalog = buildToolCatalog(buildFakeApp() as never);
  assert.deepEqual(
    catalog.map((tool) => tool.name),
    [
      "plurk_get_me",
      "plurk_get_alerts",
      "plurk_get_mentions_context",
      "plurk_get_thread_context",
      "plurk_post",
      "plurk_reply",
    ],
  );
});

test("debug server serves approved routes and a sanitized config summary", async () => {
  const app = buildFakeApp();
  const handle = await startDebugServer(app as never);
  try {
    const configResponse = await fetch(`${handle.url}/api/config`);
    assert.equal(configResponse.status, 200);
    const config = (await configResponse.json()) as SanitizedConfigSummary;
    assert.equal(config.hasAppSecret, true);
    assert.equal(config.debugHost, "127.0.0.1");

    const postResponse = await fetch(`${handle.url}/api/post`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "hello world" }),
    });
    assert.equal(postResponse.status, 200);

    const missingRoute = await fetch(`${handle.url}/api/delete`, { method: "POST" });
    assert.equal(missingRoute.status, 404);
  } finally {
    await handle.close();
  }
});
