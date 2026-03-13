import type { AppConfig } from "../config/appConfig.js";
import { ServiceError } from "../domain/errors.js";
import { getLocalDayKey, minutesToMilliseconds } from "../domain/time.js";
import type { PolicyState } from "../domain/types.js";
import type { PolicyStateStore } from "../storage/policyStateStore.js";

function buildEmptyState(currentDay: string, now: Date): PolicyState {
  return {
    version: 1,
    currentDay,
    postCount: 0,
    replyCooldowns: {},
    updatedAt: now.toISOString(),
  };
}

export class PolicyService {
  private state: PolicyState;

  public constructor(
    private readonly config: AppConfig,
    private readonly store: PolicyStateStore,
    initialState: PolicyState,
  ) {
    this.state = initialState;
  }

  public static async create(
    config: AppConfig,
    store: PolicyStateStore,
    recover: () => Promise<PolicyState>,
    now = new Date(),
  ): Promise<PolicyService> {
    const currentDay = getLocalDayKey(now, config.timeZone);
    const existing = await store.read();

    let initialState: PolicyState;
    if (
      existing &&
      existing.version === 1 &&
      typeof existing.currentDay === "string" &&
      typeof existing.postCount === "number" &&
      existing.replyCooldowns &&
      typeof existing.replyCooldowns === "object"
    ) {
      initialState = existing;
    } else {
      initialState = await recover();
      await store.write(initialState);
    }

    if (initialState.currentDay !== currentDay) {
      initialState = buildEmptyState(currentDay, now);
      await store.write(initialState);
    }

    return new PolicyService(config, store, initialState);
  }

  public getSnapshot(now = new Date()): PolicyState {
    this.refreshForDay(now);
    return this.state;
  }

  public async assertCanCreatePost(now = new Date()): Promise<void> {
    this.refreshForDay(now);
    if (this.state.postCount >= this.config.dailyPostLimit) {
      throw new ServiceError("policy", "Daily post limit has been exhausted", {
        metadata: {
          dailyPostLimit: this.config.dailyPostLimit,
          postCount: this.state.postCount,
        },
      });
    }
  }

  public async assertCanReply(threadId: number, now = new Date()): Promise<void> {
    this.refreshForDay(now);
    const cooldownTimestamp = this.state.replyCooldowns[String(threadId)];
    if (!cooldownTimestamp) {
      return;
    }

    const previous = Date.parse(cooldownTimestamp);
    if (Number.isNaN(previous)) {
      return;
    }

    const remainingMs =
      previous + minutesToMilliseconds(this.config.replyCooldownMinutes) - now.getTime();
    if (remainingMs > 0) {
      throw new ServiceError("policy", "Reply cooldown is still active for this thread", {
        metadata: {
          threadId,
          replyCooldownMinutes: this.config.replyCooldownMinutes,
          remainingMs,
        },
      });
    }
  }

  public async recordSuccessfulPost(now = new Date()): Promise<void> {
    this.refreshForDay(now);
    this.state = {
      ...this.state,
      postCount: this.state.postCount + 1,
      updatedAt: now.toISOString(),
    };
    await this.store.write(this.state);
  }

  public async recordSuccessfulReply(threadId: number, now = new Date()): Promise<void> {
    this.refreshForDay(now);
    this.state = {
      ...this.state,
      replyCooldowns: {
        ...this.state.replyCooldowns,
        [String(threadId)]: now.toISOString(),
      },
      updatedAt: now.toISOString(),
    };
    await this.store.write(this.state);
  }

  private refreshForDay(now: Date): void {
    const currentDay = getLocalDayKey(now, this.config.timeZone);
    if (this.state.currentDay === currentDay) {
      return;
    }

    this.state = buildEmptyState(currentDay, now);
    void this.store.write(this.state);
  }
}
