import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import type { AppConfig } from "../src/config/appConfig.js";
import { AuditLogStore } from "../src/storage/auditLogStore.js";
import { PolicyStateStore } from "../src/storage/policyStateStore.js";
import { rebuildPolicyStateFromAudit } from "../src/services/policyRecovery.js";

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
    dailyPostLimit: 10,
    replyCooldownMinutes: 15,
    debugHost: "127.0.0.1",
    debugPort: 0,
    dataDirectory: directory,
    auditDirectory: path.join(directory, "audit"),
    policyStatePath: path.join(directory, "policy-state.json"),
  };
}

test("policy state store persists and reloads state", async () => {
  await withTempDir(async (directory) => {
    const store = new PolicyStateStore(path.join(directory, "policy-state.json"));
    const state = {
      version: 1 as const,
      currentDay: "2026-03-12",
      postCount: 3,
      replyCooldowns: { "42": "2026-03-12T09:00:00.000Z" },
      updatedAt: "2026-03-12T09:00:00.000Z",
    };

    await store.write(state);
    assert.deepEqual(await store.read(), state);
  });
});

test("rebuildPolicyStateFromAudit restores post counts and reply cooldowns", async () => {
  await withTempDir(async (directory) => {
    const config = buildConfig(directory);
    const audit = new AuditLogStore(config.auditDirectory, config.timeZone);
    const now = new Date("2026-03-12T10:30:00.000Z");

    await audit.append({
      timestamp: "2026-03-12T08:00:00.000Z",
      adapterSource: "mcp",
      eventType: "write.success",
      actionId: "a1",
      actionType: "create-plurk",
      targetIds: { plurkId: 1, threadId: 1 },
      result: { plurkId: 1 },
    });
    await audit.append({
      timestamp: "2026-03-12T08:30:00.000Z",
      adapterSource: "mcp",
      eventType: "write.success",
      actionId: "a2",
      actionType: "create-plurk",
      targetIds: { plurkId: 2, threadId: 2 },
      result: { plurkId: 2 },
    });
    await audit.append({
      timestamp: "2026-03-12T10:20:00.000Z",
      adapterSource: "web",
      eventType: "write.success",
      actionId: "a3",
      actionType: "respond-to-plurk",
      targetIds: { plurkId: 2, threadId: 99 },
      result: { plurkId: 2, responseId: 7 },
    });
    await audit.append({
      timestamp: "2026-03-12T07:00:00.000Z",
      adapterSource: "web",
      eventType: "write.success",
      actionId: "a4",
      actionType: "respond-to-plurk",
      targetIds: { plurkId: 2, threadId: 100 },
      result: { plurkId: 2, responseId: 8 },
    });

    const recovered = await rebuildPolicyStateFromAudit(audit, config, now);
    assert.equal(recovered.postCount, 2);
    assert.equal(recovered.currentDay, "2026-03-12");
    assert.ok(recovered.replyCooldowns["99"]);
    assert.equal(recovered.replyCooldowns["100"], undefined);
  });
});
