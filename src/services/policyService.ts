import type { AppConfig } from "../config/appConfig.js";
import { ServiceError } from "../domain/errors.js";
import { getLocalDayKey, minutesToMilliseconds } from "../domain/time.js";
import type {
  AccountPolicyState,
  AuthenticatedAccount,
  PolicyState,
} from "../domain/types.js";
import type { PolicyStateStore } from "../storage/policyStateStore.js";

function buildEmptyPolicyState(now: Date): PolicyState {
  return {
    version: 2,
    accounts: {},
    updatedAt: now.toISOString(),
  };
}

function buildEmptyAccountState(
  currentDay: string,
  now: Date,
  account: AuthenticatedAccount,
): AccountPolicyState {
  return {
    currentDay,
    postCount: 0,
    replyCooldowns: {},
    updatedAt: now.toISOString(),
    nickName: account.nickName,
  };
}

function isAccountPolicyState(value: unknown): value is AccountPolicyState {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as AccountPolicyState).currentDay === "string" &&
      typeof (value as AccountPolicyState).postCount === "number" &&
      (value as AccountPolicyState).replyCooldowns &&
      typeof (value as AccountPolicyState).replyCooldowns === "object" &&
      typeof (value as AccountPolicyState).updatedAt === "string",
  );
}

function isPolicyState(value: unknown): value is PolicyState {
  if (
    !value ||
    typeof value !== "object" ||
    (value as PolicyState).version !== 2 ||
    !(value as PolicyState).accounts ||
    typeof (value as PolicyState).accounts !== "object" ||
    typeof (value as PolicyState).updatedAt !== "string"
  ) {
    return false;
  }

  return Object.values((value as PolicyState).accounts).every(isAccountPolicyState);
}

function getAccountKey(account: AuthenticatedAccount): string {
  return String(account.userId);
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
    const existing = await store.read();

    let initialState: PolicyState;
    if (isPolicyState(existing)) {
      initialState = existing;
    } else {
      const recovered = await recover();
      initialState = isPolicyState(recovered) ? recovered : buildEmptyPolicyState(now);
      await store.write(initialState);
    }

    return new PolicyService(config, store, initialState);
  }

  public getSnapshot(): PolicyState {
    return this.state;
  }

  public async assertCanCreatePost(
    account: AuthenticatedAccount,
    now = new Date(),
  ): Promise<void> {
    const accountState = await this.ensureAccountState(account, now);
    if (accountState.postCount >= this.config.dailyPostLimit) {
      throw new ServiceError("policy", "Daily post limit has been exhausted", {
        metadata: {
          userId: account.userId,
          nickName: account.nickName,
          dailyPostLimit: this.config.dailyPostLimit,
          postCount: accountState.postCount,
        },
      });
    }
  }

  public async assertCanReply(
    account: AuthenticatedAccount,
    threadId: number,
    now = new Date(),
  ): Promise<void> {
    const accountState = await this.ensureAccountState(account, now);
    const cooldownTimestamp = accountState.replyCooldowns[String(threadId)];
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
          userId: account.userId,
          nickName: account.nickName,
          threadId,
          replyCooldownMinutes: this.config.replyCooldownMinutes,
          remainingMs,
        },
      });
    }
  }

  public async recordSuccessfulPost(
    account: AuthenticatedAccount,
    now = new Date(),
  ): Promise<void> {
    const accountKey = getAccountKey(account);
    const accountState = await this.ensureAccountState(account, now);
    this.state = {
      ...this.state,
      accounts: {
        ...this.state.accounts,
        [accountKey]: {
          ...accountState,
          postCount: accountState.postCount + 1,
          updatedAt: now.toISOString(),
          nickName: account.nickName ?? accountState.nickName,
        },
      },
      updatedAt: now.toISOString(),
    };
    await this.store.write(this.state);
  }

  public async recordSuccessfulReply(
    account: AuthenticatedAccount,
    threadId: number,
    now = new Date(),
  ): Promise<void> {
    const accountKey = getAccountKey(account);
    const accountState = await this.ensureAccountState(account, now);
    this.state = {
      ...this.state,
      accounts: {
        ...this.state.accounts,
        [accountKey]: {
          ...accountState,
          replyCooldowns: {
            ...accountState.replyCooldowns,
            [String(threadId)]: now.toISOString(),
          },
          updatedAt: now.toISOString(),
          nickName: account.nickName ?? accountState.nickName,
        },
      },
      updatedAt: now.toISOString(),
    };
    await this.store.write(this.state);
  }

  private async ensureAccountState(
    account: AuthenticatedAccount,
    now: Date,
  ): Promise<AccountPolicyState> {
    const currentDay = getLocalDayKey(now, this.config.timeZone);
    const accountKey = getAccountKey(account);
    const existing = this.state.accounts[accountKey];

    let nextState: AccountPolicyState;
    if (!existing || existing.currentDay !== currentDay) {
      nextState = buildEmptyAccountState(currentDay, now, account);
    } else if (account.nickName && existing.nickName !== account.nickName) {
      nextState = {
        ...existing,
        nickName: account.nickName,
        updatedAt: now.toISOString(),
      };
    } else {
      nextState = existing;
    }

    if (nextState !== existing) {
      this.state = {
        ...this.state,
        accounts: {
          ...this.state.accounts,
          [accountKey]: nextState,
        },
        updatedAt: now.toISOString(),
      };
      await this.store.write(this.state);
    }

    return nextState;
  }
}
