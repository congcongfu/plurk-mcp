import type { AppConfig } from "../config/appConfig.js";
import { getLocalDayKey, isRecentEnough, minutesToMilliseconds } from "../domain/time.js";
import type {
  AccountPolicyState,
  AuditEvent,
  PolicyState,
} from "../domain/types.js";
import type { AuditLogStore } from "../storage/auditLogStore.js";

function isSuccessfulWrite(
  event: AuditEvent,
  actionType: "create-plurk" | "respond-to-plurk",
): boolean {
  return event.eventType === "write.success" && event.actionType === actionType;
}

export async function rebuildPolicyStateFromAudit(
  auditLogStore: AuditLogStore,
  config: AppConfig,
  now = new Date(),
): Promise<PolicyState> {
  const currentDay = getLocalDayKey(now, config.timeZone);
  const entries = await auditLogStore.listAll();
  const accounts: Record<string, AccountPolicyState> = {};

  const cooldownCutoffMs = minutesToMilliseconds(config.replyCooldownMinutes);

  for (const entry of entries) {
    const account = entry.account;
    if (!account || !Number.isInteger(account.userId) || account.userId <= 0) {
      continue;
    }

    const accountKey = String(account.userId);
    const existing = accounts[accountKey] ?? {
      currentDay,
      postCount: 0,
      replyCooldowns: {},
      updatedAt: now.toISOString(),
      nickName: account.nickName,
    };

    let nextState: AccountPolicyState = existing;

    if (
      isSuccessfulWrite(entry, "create-plurk") &&
      getLocalDayKey(new Date(entry.timestamp), config.timeZone) === currentDay
    ) {
      nextState = {
        ...nextState,
        postCount: nextState.postCount + 1,
      };
    }

    const threadId = entry.targetIds?.threadId;
    if (
      threadId !== undefined &&
      isSuccessfulWrite(entry, "respond-to-plurk") &&
      isRecentEnough(entry.timestamp, now, cooldownCutoffMs)
    ) {
      nextState = {
        ...nextState,
        replyCooldowns: {
          ...nextState.replyCooldowns,
          [String(threadId)]: entry.timestamp,
        },
      };
    }

    accounts[accountKey] = {
      ...nextState,
      nickName: account.nickName ?? nextState.nickName,
      updatedAt: now.toISOString(),
    };
  }

  return {
    version: 2,
    accounts,
    updatedAt: now.toISOString(),
  };
}
