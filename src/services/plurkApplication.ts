import { randomUUID } from "node:crypto";

import type { AppConfig } from "../config/appConfig.js";
import { sanitizeConfigSummary } from "../config/appConfig.js";
import { ServiceError, isServiceError, sanitizeErrorMetadata } from "../domain/errors.js";
import type {
  ActionType,
  AdapterSource,
  AlertEvent,
  AuditEvent,
  MentionContext,
  ProfileData,
  SanitizedConfigSummary,
  ThreadContext,
  WriteResult,
} from "../domain/types.js";
import type { PlurkClient } from "../integrations/plurk/client.js";
import type { AuditLogStore } from "../storage/auditLogStore.js";
import type { PolicyService } from "./policyService.js";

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

export class PlurkApplication {
  private operatorProfile: ProfileData | null = null;

  public constructor(
    private readonly config: AppConfig,
    private readonly client: PlurkClient,
    private readonly auditLogStore: AuditLogStore,
    private readonly policyService: PolicyService,
  ) {}

  public getSanitizedConfigSummary(): SanitizedConfigSummary {
    return sanitizeConfigSummary(this.config);
  }

  public getRecentAuditEntries(limit = 50): Promise<AuditEvent[]> {
    return this.auditLogStore.listRecent(limit);
  }

  public async getMe(adapterSource: AdapterSource): Promise<ProfileData> {
    return this.runReadAction("get-me", adapterSource, async () => {
      const profile = await this.client.getOwnProfile();
      this.operatorProfile = profile;
      return profile;
    });
  }

  public async getAlerts(adapterSource: AdapterSource): Promise<AlertEvent[]> {
    return this.runReadAction("get-alerts", adapterSource, async () =>
      this.client.getAlerts(),
    );
  }

  public async getMentionsContext(
    adapterSource: AdapterSource,
    limit = 20,
  ): Promise<MentionContext[]> {
    const operator = await this.ensureOperatorProfile();
    return this.runReadAction("get-mentions-context", adapterSource, async () =>
      this.client.getMentionsContext(operator.nickName ?? "", limit),
    );
  }

  public async getThreadContext(
    adapterSource: AdapterSource,
    plurkId: number,
  ): Promise<ThreadContext> {
    if (!Number.isInteger(plurkId) || plurkId <= 0) {
      throw new ServiceError("validation", "plurkId must be a positive integer", {
        metadata: { plurkId },
      });
    }

    const operator = await this.ensureOperatorProfile();
    return this.runReadAction("get-thread-context", adapterSource, async () =>
      this.client.getThreadContext(plurkId, operator.nickName ?? ""),
    );
  }

  public async createPlurk(
    adapterSource: AdapterSource,
    input: { readonly content: string; readonly qualifier?: string },
  ): Promise<WriteResult> {
    const trimmedContent = input.content.trim();
    if (trimmedContent.length === 0) {
      throw new ServiceError("validation", "content must not be empty");
    }

    const actionId = randomUUID();
    try {
      await this.policyService.assertCanCreatePost();
      const result = await this.client.createPlurk({
        content: trimmedContent,
        qualifier: input.qualifier,
      });

      await this.policyService.recordSuccessfulPost();
      await this.auditLogStore.append(
        buildAuditEvent({
          timestamp: new Date().toISOString(),
          adapterSource,
          eventType: "write.success",
          actionId,
          actionType: "create-plurk",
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
        requestSummary: { qualifier: input.qualifier ?? ":", contentLength: trimmedContent.length },
      });
      throw error;
    }
  }

  public async createReply(
    adapterSource: AdapterSource,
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
    try {
      const operator = await this.ensureOperatorProfile();
      const thread = await this.getThreadContext(adapterSource, input.plurkId);
      this.assertReplyEligible(thread, operator);
      await this.policyService.assertCanReply(thread.plurk.plurkId);

      const result = await this.client.createReply({
        plurkId: input.plurkId,
        content: trimmedContent,
        qualifier: input.qualifier,
      });

      await this.policyService.recordSuccessfulReply(thread.plurk.plurkId);
      await this.auditLogStore.append(
        buildAuditEvent({
          timestamp: new Date().toISOString(),
          adapterSource,
          eventType: "write.success",
          actionId,
          actionType: "respond-to-plurk",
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
        requestSummary: { qualifier: input.qualifier ?? ":", contentLength: trimmedContent.length },
        targetIds,
      });
      throw error;
    }
  }

  private async ensureOperatorProfile(): Promise<ProfileData> {
    if (!this.operatorProfile) {
      this.operatorProfile = await this.client.getOwnProfile();
    }

    return this.operatorProfile;
  }

  private async runReadAction<T>(
    actionType: ActionType,
    adapterSource: AdapterSource,
    execute: () => Promise<T>,
  ): Promise<T> {
    const actionId = randomUUID();
    try {
      const result = await execute();
      await this.auditLogStore.append(
        buildAuditEvent({
          timestamp: new Date().toISOString(),
          adapterSource,
          eventType: "read.success",
          actionId,
          actionType,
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

  private assertReplyEligible(thread: ThreadContext, operator: ProfileData): void {
    const isOwnThread = thread.plurk.author.id === operator.id;
    const hasExplicitMention =
      thread.plurk.mentionsOperator ||
      thread.responses.some(
        (response) => response.author.id !== operator.id && response.mentionsOperator,
      );

    if (!isOwnThread && !hasExplicitMention) {
      throw new ServiceError("policy", "Reply target is not an eligible mention or owned thread", {
        metadata: { plurkId: thread.plurk.plurkId },
      });
    }
  }

  private async handleWriteFailure(
    error: unknown,
    context: Pick<
      AuditEvent,
      "adapterSource" | "actionId" | "actionType" | "requestSummary" | "targetIds"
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
