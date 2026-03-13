import type { AppConfig } from "../config/appConfig.js";
import { getLocalDayKey, isRecentEnough, minutesToMilliseconds } from "../domain/time.js";
import type { AuditEvent, PolicyState } from "../domain/types.js";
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
  const replyCooldowns: Record<string, string> = {};
  let postCount = 0;

  const cooldownCutoffMs = minutesToMilliseconds(config.replyCooldownMinutes);

  for (const entry of entries) {
    if (
      isSuccessfulWrite(entry, "create-plurk") &&
      getLocalDayKey(new Date(entry.timestamp), config.timeZone) === currentDay
    ) {
      postCount += 1;
    }

    const threadId = entry.targetIds?.threadId;
    if (
      threadId !== undefined &&
      isSuccessfulWrite(entry, "respond-to-plurk") &&
      isRecentEnough(entry.timestamp, now, cooldownCutoffMs)
    ) {
      replyCooldowns[String(threadId)] = entry.timestamp;
    }
  }

  return {
    version: 1,
    currentDay,
    postCount,
    replyCooldowns,
    updatedAt: now.toISOString(),
  };
}
