import { buildOAuthHeader } from "./oauth.js";
import {
  normalizeAlerts,
  normalizeMentions,
  normalizeProfile,
  normalizeThreadContext,
  normalizeWriteResult,
} from "./normalize.js";
import { ServiceError } from "../../domain/errors.js";
import { containsExplicitMention } from "../../domain/mentions.js";
import type {
  AlertEvent,
  MentionContext,
  ProfileData,
  ThreadContext,
  WriteResult,
} from "../../domain/types.js";

const API_BASE_URL = "https://www.plurk.com";

type FetchImplementation = typeof fetch;

export interface PlurkClientOptions {
  readonly consumerKey: string;
  readonly consumerSecret: string;
  readonly accessToken: string;
  readonly accessTokenSecret: string;
  readonly fetchImplementation?: FetchImplementation;
}

export interface PlurkClientLike {
  getOwnProfile(): Promise<ProfileData>;
  getAlerts(): Promise<AlertEvent[]>;
  getMentionsContext(
    operatorNickName: string,
    limit?: number,
  ): Promise<MentionContext[]>;
  getThreadContext(
    plurkId: number,
    operatorNickName: string,
  ): Promise<ThreadContext>;
  createPlurk(input: {
    readonly content: string;
    readonly qualifier?: string;
  }): Promise<WriteResult>;
  createReply(input: {
    readonly plurkId: number;
    readonly content: string;
    readonly qualifier?: string;
  }): Promise<WriteResult>;
}

type RequestParams = Record<string, string | number | boolean>;

function toFormParameters(params: RequestParams): Record<string, string> {
  return Object.fromEntries(
    Object.entries(params).map(([key, value]) => [key, String(value)]),
  );
}

function extractErrorText(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") {
    return undefined;
  }

  const maybeText = (payload as Record<string, unknown>).error_text;
  return typeof maybeText === "string" ? maybeText : undefined;
}

function translateUpstreamError(
  status: number,
  payload: unknown,
  path: string,
): ServiceError {
  const errorText = extractErrorText(payload) ?? `Unexpected upstream failure for ${path}`;
  const normalized = errorText.toLowerCase();

  if (status === 401 || status === 403 || normalized.includes("no permissions")) {
    return new ServiceError("upstream-auth", errorText, {
      metadata: { path, status, errorText },
    });
  }

  if (status === 429 || normalized.includes("anti-flood") || normalized.includes("rate")) {
    return new ServiceError("upstream-rate-limit", errorText, {
      metadata: { path, status, errorText },
      retryable: true,
    });
  }

  if (status >= 500) {
    return new ServiceError("upstream-temporary", errorText, {
      metadata: { path, status, errorText },
      retryable: true,
    });
  }

  return new ServiceError("upstream-unknown", errorText, {
    metadata: { path, status, errorText },
  });
}

export class PlurkClient implements PlurkClientLike {
  private readonly fetchImplementation: FetchImplementation;

  public constructor(private readonly options: PlurkClientOptions) {
    this.fetchImplementation = options.fetchImplementation ?? fetch;
  }

  public async getOwnProfile(): Promise<ProfileData> {
    const payload = await this.requestJson("/APP/Profile/getOwnProfile");
    return normalizeProfile(payload);
  }

  public async getAlerts(): Promise<AlertEvent[]> {
    const payload = await this.requestJson("/APP/Alerts/getActive");
    return normalizeAlerts(payload);
  }

  public async getMentionsContext(
    operatorNickName: string,
    limit = 20,
  ): Promise<MentionContext[]> {
    try {
      const mentionedPayload = await this.requestJson("/APP/Timeline/getPlurks", {
        limit,
        filter: "mentioned",
      });
      return normalizeMentions(mentionedPayload, operatorNickName);
    } catch (error) {
      const serviceError =
        error instanceof ServiceError
          ? error
          : new ServiceError("upstream-unknown", "Unable to load mentioned plurks", {
              cause: error,
            });

      // Mention filter is premium-only for some accounts. Fall back to scanning recent plurks.
      if (
        serviceError.code !== "upstream-auth" &&
        serviceError.code !== "upstream-temporary"
      ) {
        const fallbackPayload = await this.requestJson("/APP/Timeline/getPlurks", { limit });
        return normalizeMentions(fallbackPayload, operatorNickName).filter((item) =>
          containsExplicitMention(item.contentRaw, operatorNickName),
        );
      }

      throw serviceError;
    }
  }

  public async getThreadContext(
    plurkId: number,
    operatorNickName: string,
  ): Promise<ThreadContext> {
    const payload = await this.requestJson("/APP/Responses/get", {
      plurk_id: plurkId,
      count: 100,
    });
    return normalizeThreadContext(payload, operatorNickName);
  }

  public async createPlurk(input: {
    readonly content: string;
    readonly qualifier?: string;
  }): Promise<WriteResult> {
    const payload = await this.requestJson("/APP/Timeline/plurkAdd", {
      content: input.content,
      qualifier: input.qualifier ?? ":",
    });
    return normalizeWriteResult(payload, "create-plurk");
  }

  public async createReply(input: {
    readonly plurkId: number;
    readonly content: string;
    readonly qualifier?: string;
  }): Promise<WriteResult> {
    const payload = await this.requestJson("/APP/Responses/responseAdd", {
      plurk_id: input.plurkId,
      content: input.content,
      qualifier: input.qualifier ?? ":",
    });
    return normalizeWriteResult(payload, "respond-to-plurk");
  }

  private async requestJson(
    path: string,
    params: RequestParams = {},
  ): Promise<unknown> {
    const url = new URL(path, API_BASE_URL);
    const formParameters = toFormParameters(params);
    const authorization = buildOAuthHeader({
      url: url.toString(),
      method: "POST",
      consumerKey: this.options.consumerKey,
      consumerSecret: this.options.consumerSecret,
      token: this.options.accessToken,
      tokenSecret: this.options.accessTokenSecret,
      requestParameters: formParameters,
    });

    const response = await this.fetchImplementation(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(formParameters),
    });

    const responseText = await response.text();
    let payload: unknown = responseText;
    try {
      payload = responseText.length > 0 ? JSON.parse(responseText) : {};
    } catch {
      payload = { raw: responseText };
    }

    if (!response.ok || extractErrorText(payload)) {
      throw translateUpstreamError(response.status, payload, path);
    }

    return payload;
  }
}
