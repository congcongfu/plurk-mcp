import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import type { AppConfig } from "../src/config/appConfig.js";
import { ServiceError } from "../src/domain/errors.js";
import type {
  AlertEvent,
  MentionContext,
  PlurkCredentialsInput,
  ProfileData,
  ThreadContext,
  WriteResult,
} from "../src/domain/types.js";
import { AuditLogStore } from "../src/storage/auditLogStore.js";
import { PolicyStateStore } from "../src/storage/policyStateStore.js";
import { PolicyService } from "../src/services/policyService.js";
import { PlurkApplication, type PlurkClientFactory } from "../src/services/plurkApplication.js";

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

function buildConfig(directory: string, dailyPostLimit = 1): AppConfig {
  return {
    timeZone: "UTC",
    dailyPostLimit,
    replyCooldownMinutes: 15,
    debugHost: "127.0.0.1",
    debugPort: 0,
    dataDirectory: directory,
    auditDirectory: path.join(directory, "audit"),
    policyStatePath: path.join(directory, "policy-state.json"),
  };
}

function buildProfile(id: number, nickName: string): ProfileData {
  return {
    id,
    nickName,
    displayName: nickName.toUpperCase(),
    raw: {},
  };
}

function buildThread(
  plurkId: number,
  overrides: Partial<ThreadContext["plurk"]> = {},
): ThreadContext {
  return {
    plurk: {
      plurkId,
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

async function createPolicyService(config: AppConfig): Promise<PolicyService> {
  const policyStateStore = new PolicyStateStore(config.policyStatePath);
  return PolicyService.create(
    config,
    policyStateStore,
    async () => ({
      version: 2,
      accounts: {},
      updatedAt: "2026-03-12T09:00:00.000Z",
    }),
  );
}

test("PlurkApplication isolates daily post quota per authenticated account", async () => {
  await withTempDir(async (directory) => {
    const config = buildConfig(directory, 1);
    const auditLogStore = new AuditLogStore(config.auditDirectory, config.timeZone);
    const policyService = await createPolicyService(config);

    let postSequence = 10;
    const profiles = new Map([
      [CREDENTIALS_A.accessToken, buildProfile(1, "ops-a")],
      [CREDENTIALS_B.accessToken, buildProfile(2, "ops-b")],
    ]);

    const application = new PlurkApplication(
      config,
      auditLogStore,
      policyService,
      ((credentials) => ({
        getOwnProfile: async (): Promise<ProfileData> =>
          profiles.get(credentials.accessToken) ?? buildProfile(999, "unknown"),
        getAlerts: async (): Promise<AlertEvent[]> => [],
        getMentionsContext: async (): Promise<MentionContext[]> => [],
        getThreadContext: async (plurkId: number): Promise<ThreadContext> =>
          buildThread(plurkId),
        createPlurk: async (): Promise<WriteResult> => ({
          action: "create-plurk",
          plurkId: postSequence++,
          raw: {},
        }),
        createReply: async (): Promise<WriteResult> => ({
          action: "respond-to-plurk",
          plurkId: 99,
          responseId: 100,
          raw: {},
        }),
      })) satisfies PlurkClientFactory,
    );

    await application.createPlurk("mcp", CREDENTIALS_A, { content: "first post" });
    await assert.rejects(
      () => application.createPlurk("mcp", CREDENTIALS_A, { content: "second post" }),
      /Daily post limit/,
    );
    await application.createPlurk("mcp", CREDENTIALS_B, { content: "other account post" });

    const logs = await auditLogStore.listRecent(10);
    assert.equal(logs.filter((entry) => entry.eventType === "write.success").length, 2);
    assert.equal(logs.find((entry) => entry.eventType === "policy.denied")?.account?.userId, 1);
    assert.ok(
      logs.some(
        (entry) => entry.eventType === "write.success" && entry.account?.userId === 2,
      ),
    );
  });
});

test("PlurkApplication isolates reply cooldown by authenticated account", async () => {
  await withTempDir(async (directory) => {
    const config = buildConfig(directory, 10);
    const auditLogStore = new AuditLogStore(config.auditDirectory, config.timeZone);
    const policyService = await createPolicyService(config);

    let responseSequence = 50;
    const profiles = new Map([
      [CREDENTIALS_A.accessToken, buildProfile(1, "ops-a")],
      [CREDENTIALS_B.accessToken, buildProfile(2, "ops-b")],
    ]);

    const application = new PlurkApplication(
      config,
      auditLogStore,
      policyService,
      ((credentials) => ({
        getOwnProfile: async (): Promise<ProfileData> =>
          profiles.get(credentials.accessToken) ?? buildProfile(999, "unknown"),
        getAlerts: async (): Promise<AlertEvent[]> => [],
        getMentionsContext: async (): Promise<MentionContext[]> => [],
        getThreadContext: async (plurkId: number): Promise<ThreadContext> =>
          buildThread(plurkId, { mentionsOperator: true }),
        createPlurk: async (): Promise<WriteResult> => ({
          action: "create-plurk",
          plurkId: 77,
          raw: {},
        }),
        createReply: async (): Promise<WriteResult> => ({
          action: "respond-to-plurk",
          plurkId: 99,
          responseId: responseSequence++,
          raw: {},
        }),
      })) satisfies PlurkClientFactory,
    );

    await application.createReply("mcp", CREDENTIALS_A, { plurkId: 99, content: "reply a1" });
    await assert.rejects(
      () => application.createReply("mcp", CREDENTIALS_A, { plurkId: 99, content: "reply a2" }),
      /Reply cooldown/,
    );
    await application.createReply("mcp", CREDENTIALS_B, { plurkId: 99, content: "reply b1" });

    const logs = await auditLogStore.listRecent(10);
    assert.ok(
      logs.some(
        (entry) =>
          entry.eventType === "policy.denied" &&
          entry.actionType === "respond-to-plurk" &&
          entry.account?.userId === 1,
      ),
    );
    assert.ok(
      logs.some(
        (entry) =>
          entry.eventType === "write.success" &&
          entry.actionType === "respond-to-plurk" &&
          entry.account?.userId === 2,
      ),
    );
  });
});

test("PlurkApplication validates request credentials and redacts upstream audit metadata", async () => {
  await withTempDir(async (directory) => {
    const config = buildConfig(directory, 10);
    const auditLogStore = new AuditLogStore(config.auditDirectory, config.timeZone);
    const policyService = await createPolicyService(config);

    const application = new PlurkApplication(
      config,
      auditLogStore,
      policyService,
      (() => ({
        getOwnProfile: async (): Promise<ProfileData> => buildProfile(1, "ops-a"),
        getAlerts: async (): Promise<AlertEvent[]> => {
          throw new ServiceError("upstream-auth", "bad credentials", {
            metadata: {
              appKey: "app-key",
              accessToken: "token-a",
              nested: {
                accessTokenSecret: "token-secret-a",
              },
            },
          });
        },
        getMentionsContext: async (): Promise<MentionContext[]> => [],
        getThreadContext: async (plurkId: number): Promise<ThreadContext> =>
          buildThread(plurkId),
        createPlurk: async (): Promise<WriteResult> => ({
          action: "create-plurk",
          plurkId: 1,
          raw: {},
        }),
        createReply: async (): Promise<WriteResult> => ({
          action: "respond-to-plurk",
          plurkId: 1,
          responseId: 2,
          raw: {},
        }),
      })) satisfies PlurkClientFactory,
    );

    await assert.rejects(
      () =>
        application.getMe("mcp", {
          appKey: "",
          appSecret: "",
          accessToken: "",
          accessTokenSecret: "",
        }),
      /Missing required Plurk credentials/,
    );

    await assert.rejects(
      () => application.getAlerts("mcp", CREDENTIALS_A),
      /bad credentials/,
    );

    const logs = await auditLogStore.listRecent(5);
    assert.equal(logs[0]?.eventType, "upstream.error");
    assert.equal(logs[0]?.account?.userId, 1);
    assert.deepEqual(logs[0]?.error?.metadata, {
      appKey: "[redacted]",
      accessToken: "[redacted]",
      nested: {
        accessTokenSecret: "[redacted]",
      },
    });
  });
});

test("PlurkApplication caches authenticated profile lookups per credential fingerprint", async () => {
  await withTempDir(async (directory) => {
    const config = buildConfig(directory, 10);
    const auditLogStore = new AuditLogStore(config.auditDirectory, config.timeZone);
    const policyService = await createPolicyService(config);

    let getOwnProfileCalls = 0;
    const application = new PlurkApplication(
      config,
      auditLogStore,
      policyService,
      (() => ({
        getOwnProfile: async (): Promise<ProfileData> => {
          getOwnProfileCalls += 1;
          return buildProfile(1, "ops-a");
        },
        getAlerts: async (): Promise<AlertEvent[]> => [],
        getMentionsContext: async (): Promise<MentionContext[]> => [],
        getThreadContext: async (plurkId: number): Promise<ThreadContext> =>
          buildThread(plurkId),
        createPlurk: async (): Promise<WriteResult> => ({
          action: "create-plurk",
          plurkId: 1,
          raw: {},
        }),
        createReply: async (): Promise<WriteResult> => ({
          action: "respond-to-plurk",
          plurkId: 1,
          responseId: 2,
          raw: {},
        }),
      })) satisfies PlurkClientFactory,
    );

    await application.getAuthenticatedAccount(CREDENTIALS_A);
    await application.getAlerts("mcp", CREDENTIALS_A);
    await application.getMentionsContext("mcp", CREDENTIALS_A, 5);

    assert.equal(getOwnProfileCalls, 1);
  });
});
