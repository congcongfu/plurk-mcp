import { createHash, randomUUID } from "node:crypto";

import type { AppConfig } from "../config/appConfig.js";
import { sanitizeConfigSummary } from "../config/appConfig.js";
import { ServiceError, isServiceError, sanitizeErrorMetadata } from "../domain/errors.js";
import type {
  ActionType,
  AdapterSource,
  AlertEvent,
  AuditEvent,
  AuthenticatedAccount,
  MentionContext,
  PlurkCredentialsInput,
  ProfileData,
  SanitizedConfigSummary,
  ThreadContext,
  WriteResult,
} from "../domain/types.js";
import type { PlurkClientLike } from "../integrations/plurk/client.js";
import type { AuditLogStore } from "../storage/auditLogStore.js";
import type { PolicyService } from "./policyService.js";

export type PlurkClientFactory = (
  credentials: PlurkCredentialsInput,
) => PlurkClientLike;

interface AccountContext {
  readonly client: PlurkClientLike;
  readonly profile: ProfileData;
  readonly account: AuthenticatedAccount;
}

function summarizeWriteResult(result: WriteResult): Record<string, unknown> {
  return {
    action: result.action,
    plurkId: result.plurkId,
    responseId: result.responseId,
    qualifier: result.qualifier,
    postedAt: result.postedAt,
  };
}

function buildAuditEvent(input: AuditEvent): AuditEvent {
  return input;
}

function toAuthenticatedAccount(profile: ProfileData): AuthenticatedAccount {
  return {
    userId: profile.id,
    nickName: profile.nickName,
    displayName: profile.displayName,
  };
}

function trimRequiredString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeCredentials(
  input: PlurkCredentialsInput,
): PlurkCredentialsInput {
  const normalized = {
    appKey: trimRequiredString(input.appKey),
    appSecret: trimRequiredString(input.appSecret),
    accessToken: trimRequiredString(input.accessToken),
    accessTokenSecret: trimRequiredString(input.accessTokenSecret),
  };

  const missing = Object.entries(normalized)
    .filter(([, value]) => value.length === 0)
    .map(([key]) => key);

  if (missing.length > 0) {
    throw new ServiceError("validation", "Missing required Plurk credentials", {
      metadata: { missing },
    });
  }

  return normalized;
}

export class PlurkApplication {
  private readonly profileCache = new Map<string, Promise<ProfileData>>();

  public constructor(
    private readonly config: AppConfig,
    private readonly auditLogStore: AuditLogStore,
    private readonly policyService: PolicyService,
    private readonly createClient: PlurkClientFactory,
  ) {}

  public getSanitizedConfigSummary(): SanitizedConfigSummary {
    return sanitizeConfigSummary(this.config);
  }

  public getRecentAuditEntries(limit = 50): Promise<AuditEvent[]> {
    return this.auditLogStore.listRecent(limit);
  }

  public async getAuthenticatedAccount(
    credentials: PlurkCredentialsInput,
  ): Promise<AuthenticatedAccount> {
    return (await this.resolveAccountContext(credentials)).account;
  }

  public async getMe(
    adapterSource: AdapterSource,
    credentials: PlurkCredentialsInput,
  ): Promise<ProfileData> {
    return this.runReadAction("get-me", adapterSource, credentials, async (context) => {
      return context.profile;
    });
  }

  public async getAlerts(
    adapterSource: AdapterSource,
    credentials: PlurkCredentialsInput,
  ): Promise<AlertEvent[]> {
    return this.runReadAction("get-alerts", adapterSource, credentials, async (context) =>
      context.client.getAlerts(),
    );
  }

  public async getMentionsContext(
    adapterSource: AdapterSource,
    credentials: PlurkCredentialsInput,
    limit = 20,
  ): Promise<MentionContext[]> {
    return this.runReadAction(
      "get-mentions-context",
      adapterSource,
      credentials,
      async (context) =>
        context.client.getMentionsContext(context.profile.nickName ?? "", limit),
    );
  }

  public async getThreadContext(
    adapterSource: AdapterSource,
    credentials: PlurkCredentialsInput,
    plurkId: number,
  ): Promise<ThreadContext> {
    if (!Number.isInteger(plurkId) || plurkId <= 0) {
      throw new ServiceError("validation", "plurkId must be a positive integer", {
        metadata: { plurkId },
      });
    }

    return this.runReadAction(
      "get-thread-context",
      adapterSource,
      credentials,
      async (context) =>
        context.client.getThreadContext(plurkId, context.profile.nickName ?? ""),
    );
  }

  public async createPlurk(
    adapterSource: AdapterSource,
    credentials: PlurkCredentialsInput,
    input: { readonly content: string; readonly qualifier?: string },
  ): Promise<WriteResult> {
    const trimmedContent = input.content.trim();
    if (trimmedContent.length === 0) {
      throw new ServiceError("validation", "content must not be empty");
    }

    const actionId = randomUUID();
    let account: AuthenticatedAccount | undefined;
    try {
      const context = await this.resolveAccountContext(credentials);
      account = context.account;

      await this.policyService.assertCanCreatePost(context.account);
      const result = await context.client.createPlurk({
        content: trimmedContent,
        qualifier: input.qualifier,
      });

      await this.policyService.recordSuccessfulPost(context.account);
      await this.auditLogStore.append(
        buildAuditEvent({
          timestamp: new Date().toISOString(),
          adapterSource,
          eventType: "write.success",
          actionId,
          actionType: "create-plurk",
          account,
          requestSummary: { qualifier: input.qualifier ?? ":", contentLength: trimmedContent.length },
          targetIds: { plurkId: result.plurkId, threadId: result.plurkId },
          result: summarizeWriteResult(result),
        }),
      );

      return result;
    } catch (error) {
      await this.handleWriteFailure(error, {
        adapterSource,
        actionId,
        actionType: "create-plurk",
        account,
        requestSummary: { qualifier: input.qualifier ?? ":", contentLength: trimmedContent.length },
      });
      throw error;
    }
  }

  public async createReply(
    adapterSource: AdapterSource,
    credentials: PlurkCredentialsInput,
    input: { readonly plurkId: number; readonly content: string; readonly qualifier?: string },
  ): Promise<WriteResult> {
    if (!Number.isInteger(input.plurkId) || input.plurkId <= 0) {
      throw new ServiceError("validation", "plurkId must be a positive integer", {
        metadata: { plurkId: input.plurkId },
      });
    }

    const trimmedContent = input.content.trim();
    if (trimmedContent.length === 0) {
      throw new ServiceError("validation", "content must not be empty");
    }

    const actionId = randomUUID();
    const targetIds = { plurkId: input.plurkId, threadId: input.plurkId };
    let account: AuthenticatedAccount | undefined;
    try {
      const context = await this.resolveAccountContext(credentials);
      account = context.account;

      const thread = await context.client.getThreadContext(
        input.plurkId,
        context.profile.nickName ?? "",
      );
      this.assertReplyEligible(thread, context.account);
      await this.policyService.assertCanReply(context.account, thread.plurk.plurkId);

      const result = await context.client.createReply({
        plurkId: input.plurkId,
        content: trimmedContent,
        qualifier: input.qualifier,
      });

      await this.policyService.recordSuccessfulReply(context.account, thread.plurk.plurkId);
      await this.auditLogStore.append(
        buildAuditEvent({
          timestamp: new Date().toISOString(),
          adapterSource,
          eventType: "write.success",
          actionId,
          actionType: "respond-to-plurk",
          account,
          requestSummary: { qualifier: input.qualifier ?? ":", contentLength: trimmedContent.length },
          targetIds: {
            plurkId: result.plurkId || input.plurkId,
            responseId: result.responseId,
            threadId: input.plurkId,
          },
          result: summarizeWriteResult(result),
        }),
      );

      return result;
    } catch (error) {
      await this.handleWriteFailure(error, {
        adapterSource,
        actionId,
        actionType: "respond-to-plurk",
        account,
        requestSummary: { qualifier: input.qualifier ?? ":", contentLength: trimmedContent.length },
        targetIds,
      });
      throw error;
    }
  }

  private async resolveAccountContext(
    credentialsInput: PlurkCredentialsInput,
  ): Promise<AccountContext> {
    const credentials = normalizeCredentials(credentialsInput);
    const fingerprint = this.getCredentialsFingerprint(credentials);
    const client = this.createClient(credentials);
    const profile = await this.getCachedProfile(fingerprint, client);

    return {
      client,
      profile,
      account: toAuthenticatedAccount(profile),
    };
  }

  private async getCachedProfile(
    fingerprint: string,
    client: PlurkClientLike,
  ): Promise<ProfileData> {
    let cached = this.profileCache.get(fingerprint);
    if (!cached) {
      cached = client.getOwnProfile();
      this.profileCache.set(fingerprint, cached);
    }

    try {
      return await cached;
    } catch (error) {
      this.profileCache.delete(fingerprint);
      throw error;
    }
  }

  private getCredentialsFingerprint(credentials: PlurkCredentialsInput): string {
    return createHash("sha256")
      .update(
        [
          credentials.appKey,
          credentials.appSecret,
          credentials.accessToken,
          credentials.accessTokenSecret,
        ].join("\u0000"),
      )
      .digest("hex");
  }

  private async runReadAction<T>(
    actionType: ActionType,
    adapterSource: AdapterSource,
    credentials: PlurkCredentialsInput,
    execute: (context: AccountContext) => Promise<T>,
  ): Promise<T> {
    const actionId = randomUUID();
    let account: AuthenticatedAccount | undefined;
    try {
      const context = await this.resolveAccountContext(credentials);
      account = context.account;

      const result = await execute(context);
      await this.auditLogStore.append(
        buildAuditEvent({
          timestamp: new Date().toISOString(),
          adapterSource,
          eventType: "read.success",
          actionId,
          actionType,
          account,
          result: {
            itemCount: Array.isArray(result) ? result.length : undefined,
          },
        }),
      );
      return result;
    } catch (error) {
      const serviceError = isServiceError(error)
        ? error
        : new ServiceError("upstream-unknown", "Unexpected read failure", {
            cause: error,
          });
      if (serviceError.code.startsWith("upstream")) {
        await this.auditLogStore.append(
          buildAuditEvent({
            timestamp: new Date().toISOString(),
            adapterSource,
            eventType: "upstream.error",
            actionId,
            actionType,
            account,
            error: {
              code: serviceError.code,
              message: serviceError.message,
              retryable: serviceError.retryable,
              metadata: sanitizeErrorMetadata(serviceError.metadata),
            },
          }),
        );
      }
      throw serviceError;
    }
  }

  private assertReplyEligible(
    thread: ThreadContext,
    account: AuthenticatedAccount,
  ): void {
    const isOwnThread = thread.plurk.author.id === account.userId;
    const hasExplicitMention =
      thread.plurk.mentionsOperator ||
      thread.responses.some(
        (response) => response.author.id !== account.userId && response.mentionsOperator,
      );

    if (!isOwnThread && !hasExplicitMention) {
      throw new ServiceError("policy", "Reply target is not an eligible mention or owned thread", {
        metadata: { plurkId: thread.plurk.plurkId, userId: account.userId },
      });
    }
  }

  private async handleWriteFailure(
    error: unknown,
    context: Pick<
      AuditEvent,
      "adapterSource" | "actionId" | "actionType" | "account" | "requestSummary" | "targetIds"
    >,
  ): Promise<void> {
    const serviceError = isServiceError(error)
      ? error
      : new ServiceError("upstream-unknown", "Unexpected write failure", {
          cause: error,
        });

    if (serviceError.code === "policy") {
      await this.auditLogStore.append(
        buildAuditEvent({
          timestamp: new Date().toISOString(),
          adapterSource: context.adapterSource,
          eventType: "policy.denied",
          actionId: context.actionId,
          actionType: context.actionType,
          account: context.account,
          requestSummary: context.requestSummary,
          targetIds: context.targetIds,
          policyDecision: sanitizeErrorMetadata(serviceError.metadata),
          error: {
            code: serviceError.code,
            message: serviceError.message,
            retryable: false,
          },
        }),
      );
    }

    if (serviceError.code.startsWith("upstream")) {
      await this.auditLogStore.append(
        buildAuditEvent({
          timestamp: new Date().toISOString(),
          adapterSource: context.adapterSource,
          eventType: "upstream.error",
          actionId: context.actionId,
          actionType: context.actionType,
          account: context.account,
          requestSummary: context.requestSummary,
          targetIds: context.targetIds,
          error: {
            code: serviceError.code,
            message: serviceError.message,
            retryable: serviceError.retryable,
            metadata: sanitizeErrorMetadata(serviceError.metadata),
          },
        }),
      );
    }
  }
}
