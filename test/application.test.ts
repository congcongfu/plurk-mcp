import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import type { AppConfig } from "../src/config/appConfig.js";
import type {
  AlertEvent,
  MentionContext,
  ProfileData,
  ThreadContext,
  WriteResult,
} from "../src/domain/types.js";
import { AuditLogStore } from "../src/storage/auditLogStore.js";
import { PolicyStateStore } from "../src/storage/policyStateStore.js";
import { PolicyService } from "../src/services/policyService.js";
import { PlurkApplication } from "../src/services/plurkApplication.js";

async function withTempDir(
  callback: (directory: string) => Promise<void>,
): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "plurk-mcp-"));
  try {
    await callback(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function buildConfig(directory: string): AppConfig {
  return {
    plurkAppKey: "app-key",
    plurkAppSecret: "app-secret",
    plurkAccessToken: "access-token",
    plurkAccessTokenSecret: "access-token-secret",
    timeZone: "UTC",
    dailyPostLimit: 1,
    replyCooldownMinutes: 15,
    debugHost: "127.0.0.1",
    debugPort: 0,
    dataDirectory: directory,
    auditDirectory: path.join(directory, "audit"),
    policyStatePath: path.join(directory, "policy-state.json"),
  };
}

function buildProfile(): ProfileData {
  return {
    id: 1,
    nickName: "ops",
    displayName: "Ops",
    raw: {},
  };
}

function buildThread(overrides: Partial<ThreadContext["plurk"]> = {}): ThreadContext {
  return {
    plurk: {
      plurkId: 99,
      content: "hello world",
      contentRaw: "hello world",
      author: { id: 2, nickName: "alice" },
      mentionsOperator: false,
      raw: {},
      ...overrides,
    },
    responses: [],
    participants: [{ id: 2, nickName: "alice" }],
    raw: {},
  };
}

test("PlurkApplication logs policy denials for exhausted post quota", async () => {
  await withTempDir(async (directory) => {
    const config = buildConfig(directory);
    const auditLogStore = new AuditLogStore(config.auditDirectory, config.timeZone);
    const policyStateStore = new PolicyStateStore(config.policyStatePath);
    const policyService = await PolicyService.create(
      config,
      policyStateStore,
      async () => ({
        version: 1,
        currentDay: "2026-03-12",
        postCount: 0,
        replyCooldowns: {},
        updatedAt: "2026-03-12T09:00:00.000Z",
      }),
    );

    const client = {
      getOwnProfile: async (): Promise<ProfileData> => buildProfile(),
      getAlerts: async (): Promise<AlertEvent[]> => [],
      getMentionsContext: async (): Promise<MentionContext[]> => [],
      getThreadContext: async (): Promise<ThreadContext> => buildThread(),
      createPlurk: async (): Promise<WriteResult> => ({
        action: "create-plurk",
        plurkId: 5,
        raw: {},
      }),
      createReply: async (): Promise<WriteResult> => ({
        action: "respond-to-plurk",
        plurkId: 5,
        responseId: 6,
        raw: {},
      }),
    };

    const application = new PlurkApplication(
      config,
      client as never,
      auditLogStore,
      policyService,
    );

    await application.createPlurk("mcp", { content: "first post" });
    await assert.rejects(
      () => application.createPlurk("mcp", { content: "second post" }),
      /Daily post limit/,
    );

    const logs = await auditLogStore.listRecent(5);
    assert.equal(logs[0]?.eventType, "policy.denied");
    assert.equal(logs[0]?.actionType, "create-plurk");
  });
});

test("PlurkApplication rejects replies outside owned threads or mentions", async () => {
  await withTempDir(async (directory) => {
    const config = buildConfig(directory);
    const auditLogStore = new AuditLogStore(config.auditDirectory, config.timeZone);
    const policyStateStore = new PolicyStateStore(config.policyStatePath);
    const policyService = await PolicyService.create(
      config,
      policyStateStore,
      async () => ({
        version: 1,
        currentDay: "2026-03-12",
        postCount: 0,
        replyCooldowns: {},
        updatedAt: "2026-03-12T09:00:00.000Z",
      }),
    );

    const client = {
      getOwnProfile: async (): Promise<ProfileData> => buildProfile(),
      getAlerts: async (): Promise<AlertEvent[]> => [],
      getMentionsContext: async (): Promise<MentionContext[]> => [],
      getThreadContext: async (): Promise<ThreadContext> => buildThread(),
      createPlurk: async (): Promise<WriteResult> => ({
        action: "create-plurk",
        plurkId: 5,
        raw: {},
      }),
      createReply: async (): Promise<WriteResult> => ({
        action: "respond-to-plurk",
        plurkId: 99,
        responseId: 12,
        raw: {},
      }),
    };

    const application = new PlurkApplication(
      config,
      client as never,
      auditLogStore,
      policyService,
    );

    await assert.rejects(
      () => application.createReply("mcp", { plurkId: 99, content: "reply" }),
      /eligible mention or owned thread/,
    );

    const logs = await auditLogStore.listRecent(5);
    assert.ok(logs.some((entry) => entry.eventType === "policy.denied"));
  });
});
