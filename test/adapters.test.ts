import assert from "node:assert/strict";
import test from "node:test";

import { ServiceError } from "../src/domain/errors.js";
import type {
  AlertEvent,
  AuditEvent,
  MentionContext,
  PlurkCredentialsInput,
  ProfileData,
  SanitizedConfigSummary,
  ThreadContext,
  WriteResult,
} from "../src/domain/types.js";
import { startDebugServer } from "../src/transports/debug/server.js";
import { buildToolCatalog } from "../src/transports/mcp/toolCatalog.js";

const CREDENTIALS_A: PlurkCredentialsInput = {
  appKey: "app-key",
  appSecret: "app-secret",
  accessToken: "token-a",
  accessTokenSecret: "token-secret-a",
};

const CREDENTIALS_B: PlurkCredentialsInput = {
  appKey: "app-key",
  appSecret: "app-secret",
  accessToken: "token-b",
  accessTokenSecret: "token-secret-b",
};

function buildSummary(): SanitizedConfigSummary {
  return {
    timeZone: "UTC",
    dailyPostLimit: 10,
    replyCooldownMinutes: 15,
    debugHost: "127.0.0.1",
    debugPort: 0,
    dataDirectory: "/tmp/data",
    auditDirectory: "/tmp/data/audit",
    policyStatePath: "/tmp/data/policy-state.json",
    credentialMode: "request-scoped",
  };
}

function buildFakeApp() {
  const calls: Array<Record<string, unknown>> = [];

  const app = {
    getSanitizedConfigSummary: (): SanitizedConfigSummary => buildSummary(),
    getRecentAuditEntries: async (): Promise<AuditEvent[]> => [],
    getAuthenticatedAccount: async (credentials: PlurkCredentialsInput) => ({
      userId: credentials.accessToken === "token-a" ? 1 : 2,
      nickName: credentials.accessToken === "token-a" ? "ops-a" : "ops-b",
    }),
    getMe: async (
      adapter: "mcp" | "web",
      credentials: PlurkCredentialsInput,
    ): Promise<ProfileData> => {
      calls.push({ method: "getMe", adapter, credentials });
      return {
        id: credentials.accessToken === "token-a" ? 1 : 2,
        nickName: credentials.accessToken === "token-a" ? "ops-a" : "ops-b",
        raw: {},
      };
    },
    getAlerts: async (
      adapter: "mcp" | "web",
      credentials: PlurkCredentialsInput,
    ): Promise<AlertEvent[]> => {
      calls.push({ method: "getAlerts", adapter, credentials });
      return [];
    },
    getMentionsContext: async (
      adapter: "mcp" | "web",
      credentials: PlurkCredentialsInput,
      limit = 20,
    ): Promise<MentionContext[]> => {
      calls.push({ method: "getMentionsContext", adapter, credentials, limit });
      return [];
    },
    getThreadContext: async (
      adapter: "mcp" | "web",
      credentials: PlurkCredentialsInput,
      plurkId: number,
    ): Promise<ThreadContext> => {
      calls.push({ method: "getThreadContext", adapter, credentials, plurkId });
      return {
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
      };
    },
    createPlurk: async (
      adapter: "mcp" | "web",
      credentials: PlurkCredentialsInput,
      input: { readonly content: string; readonly qualifier?: string },
    ): Promise<WriteResult> => {
      calls.push({ method: "createPlurk", adapter, credentials, input });
      return {
        action: "create-plurk",
        plurkId: credentials.accessToken === "token-a" ? 22 : 33,
        raw: {},
      };
    },
    createReply: async (
      adapter: "mcp" | "web",
      credentials: PlurkCredentialsInput,
      input: { readonly plurkId: number; readonly content: string; readonly qualifier?: string },
    ): Promise<WriteResult> => {
      calls.push({ method: "createReply", adapter, credentials, input });
      return {
        action: "respond-to-plurk",
        plurkId: input.plurkId,
        responseId: credentials.accessToken === "token-a" ? 44 : 55,
        raw: {},
      };
    },
  };

  return { app, calls };
}

test("buildToolCatalog exposes approved tools and requires per-call credentials", async () => {
  const { app, calls } = buildFakeApp();
  const catalog = buildToolCatalog(app as never);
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

  const getMeTool = catalog.find((tool) => tool.name === "plurk_get_me");
  assert.ok(getMeTool);
  assert.throws(() => getMeTool?.inputSchema.parse({}), /credentials/);
  getMeTool?.inputSchema.parse({ credentials: CREDENTIALS_A });

  const postTool = catalog.find((tool) => tool.name === "plurk_post");
  assert.ok(postTool);
  await postTool?.execute(
    {
      credentials: CREDENTIALS_A,
      content: "hello world",
    },
    app as never,
  );

  assert.deepEqual(calls.at(-1), {
    method: "createPlurk",
    adapter: "mcp",
    credentials: CREDENTIALS_A,
    input: {
      content: "hello world",
      qualifier: undefined,
    },
  });
});

test("debug server uses POST-based credentialed reads and supports account switching", async () => {
  const { app } = buildFakeApp();
  const handle = await startDebugServer(app as never);
  try {
    const configResponse = await fetch(`${handle.url}/api/config`);
    assert.equal(configResponse.status, 200);
    const config = (await configResponse.json()) as SanitizedConfigSummary;
    assert.equal(config.credentialMode, "request-scoped");
    assert.equal(config.debugHost, "127.0.0.1");

    const legacyReadResponse = await fetch(`${handle.url}/api/me`);
    assert.equal(legacyReadResponse.status, 404);

    const firstProfileResponse = await fetch(`${handle.url}/api/me`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ credentials: CREDENTIALS_A }),
    });
    assert.equal(firstProfileResponse.status, 200);
    const firstPayload = (await firstProfileResponse.json()) as {
      account: { nickName: string };
      data: ProfileData;
    };
    assert.equal(firstPayload.account.nickName, "ops-a");
    assert.equal(firstPayload.data.nickName, "ops-a");

    const secondProfileResponse = await fetch(`${handle.url}/api/me`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ credentials: CREDENTIALS_B }),
    });
    assert.equal(secondProfileResponse.status, 200);
    const secondPayload = (await secondProfileResponse.json()) as {
      account: { nickName: string };
      data: ProfileData;
    };
    assert.equal(secondPayload.account.nickName, "ops-b");
    assert.equal(secondPayload.data.nickName, "ops-b");
  } finally {
    await handle.close();
  }
});

test("debug server redacts sensitive metadata in error responses", async () => {
  const app = {
    getSanitizedConfigSummary: (): SanitizedConfigSummary => buildSummary(),
    getRecentAuditEntries: async (): Promise<AuditEvent[]> => [],
    getAuthenticatedAccount: async () => ({ userId: 1, nickName: "ops-a" }),
    getMe: async (): Promise<ProfileData> => ({ id: 1, nickName: "ops-a", raw: {} }),
    getAlerts: async (): Promise<AlertEvent[]> => [],
    getMentionsContext: async (): Promise<MentionContext[]> => [],
    getThreadContext: async (adapter: "mcp" | "web", credentials: PlurkCredentialsInput, plurkId: number): Promise<ThreadContext> => ({
      plurk: {
        plurkId,
        content: "hello",
        contentRaw: "hello",
        author: { id: 2, nickName: "alice" },
        mentionsOperator: false,
        raw: {},
      },
      responses: [],
      participants: [],
      raw: {},
    }),
    createPlurk: async (): Promise<WriteResult> => {
      throw new ServiceError("upstream-auth", "bad credentials", {
        metadata: {
          accessToken: "token-a",
          appKey: "app-key",
          nested: {
            accessTokenSecret: "token-secret-a",
          },
        },
      });
    },
    createReply: async (): Promise<WriteResult> => ({
      action: "respond-to-plurk",
      plurkId: 1,
      responseId: 2,
      raw: {},
    }),
  };

  const handle = await startDebugServer(app as never);
  try {
    const response = await fetch(`${handle.url}/api/post`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        credentials: CREDENTIALS_A,
        content: "hello world",
      }),
    });
    assert.equal(response.status, 400);
    const payload = (await response.json()) as {
      metadata: Record<string, unknown>;
    };
    assert.deepEqual(payload.metadata, {
      accessToken: "[redacted]",
      appKey: "[redacted]",
      nested: {
        accessTokenSecret: "[redacted]",
      },
    });
  } finally {
    await handle.close();
  }
});
