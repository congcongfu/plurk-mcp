import { containsExplicitMention } from "../../domain/mentions.js";
import type {
  ActorSummary,
  AlertEvent,
  MentionContext,
  ProfileData,
  ResponseSummary,
  ThreadContext,
  WriteResult,
} from "../../domain/types.js";

type UserMap = Record<string, Record<string, unknown>>;

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return undefined;
}

function toStringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function toUserMap(value: unknown): UserMap {
  if (!value || typeof value !== "object") {
    return {};
  }

  return value as UserMap;
}

export function normalizeActor(raw: unknown): ActorSummary {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    id:
      toNumber(source.id) ??
      toNumber(source.user_id) ??
      toNumber(source.owner_id) ??
      0,
    nickName: toStringValue(source.nick_name),
    displayName: toStringValue(source.display_name),
    avatar:
      typeof source.avatar === "string" || typeof source.avatar === "number"
        ? source.avatar
        : null,
  };
}

function normalizePlurkLike(
  raw: Record<string, unknown>,
  users: UserMap,
  operatorNickName: string,
): MentionContext {
  const ownerId =
    toNumber(raw.owner_id) ??
    toNumber(raw.user_id) ??
    toNumber(raw.plurker_id) ??
    0;
  const author = normalizeActor(users[String(ownerId)] ?? { id: ownerId });
  const content = toStringValue(raw.content) ?? "";
  const contentRaw = toStringValue(raw.content_raw) ?? content;
  return {
    plurkId: toNumber(raw.plurk_id) ?? 0,
    qualifier: toStringValue(raw.qualifier),
    content,
    contentRaw,
    postedAt: toStringValue(raw.posted),
    author,
    responseCount: toNumber(raw.response_count),
    mentionsOperator: containsExplicitMention(contentRaw, operatorNickName),
    raw,
  };
}

export function normalizeProfile(raw: unknown): ProfileData {
  const root = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const source =
    root.user_info && typeof root.user_info === "object"
      ? (root.user_info as Record<string, unknown>)
      : root;
  const actor = normalizeActor(source);

  return {
    ...actor,
    fullName: toStringValue(source.full_name),
    about: toStringValue(source.about),
    karma: typeof source.karma === "number" ? source.karma : undefined,
    location: toStringValue(source.location),
    isPremium:
      typeof source.premium === "boolean"
        ? source.premium
        : typeof source.is_premium === "boolean"
          ? source.is_premium
          : undefined,
    raw,
  };
}

export function normalizeAlerts(raw: unknown): AlertEvent[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw.map((item, index) => {
    const source =
      item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    return {
      id:
        toStringValue(source.id) ??
        toStringValue(source.response_id) ??
        `${index}-${toStringValue(source.posted) ?? "unknown"}`,
      type: toStringValue(source.type) ?? "unknown",
      createdAt: toStringValue(source.posted),
      message: toStringValue(source.message) ?? toStringValue(source.content),
      actor:
        source.from_user && typeof source.from_user === "object"
          ? normalizeActor(source.from_user)
          : source.nick_name
            ? normalizeActor(source)
            : undefined,
      plurkId: toNumber(source.plurk_id),
      responseId: toNumber(source.response_id),
      raw: item,
    };
  });
}

export function normalizeMentions(
  raw: unknown,
  operatorNickName: string,
): MentionContext[] {
  const root = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const plurks = Array.isArray(root.plurks) ? root.plurks : [];
  const users = toUserMap(root.plurk_users ?? root.friends);

  return plurks.map((item) =>
    normalizePlurkLike(
      item && typeof item === "object" ? (item as Record<string, unknown>) : {},
      users,
      operatorNickName,
    ),
  );
}

export function normalizeThreadContext(
  raw: unknown,
  operatorNickName: string,
): ThreadContext {
  const root = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const users = toUserMap(root.friends ?? root.plurk_users);
  const plurkSource =
    root.plurk && typeof root.plurk === "object"
      ? (root.plurk as Record<string, unknown>)
      : {};
  const responses = Array.isArray(root.responses) ? root.responses : [];
  const plurk = normalizePlurkLike(plurkSource, users, operatorNickName);
  const normalizedResponses: ResponseSummary[] = responses.map((item) => {
    const source =
      item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const userId = toNumber(source.user_id) ?? 0;
    const content = toStringValue(source.content) ?? "";
    const contentRaw = toStringValue(source.content_raw) ?? content;

    return {
      id: toNumber(source.id) ?? 0,
      plurkId: toNumber(source.plurk_id) ?? plurk.plurkId,
      qualifier: toStringValue(source.qualifier),
      content,
      contentRaw,
      postedAt: toStringValue(source.posted),
      author: normalizeActor(users[String(userId)] ?? { id: userId }),
      mentionsOperator: containsExplicitMention(contentRaw, operatorNickName),
      raw: item,
    };
  });

  const participantsById = new Map<number, ActorSummary>();
  participantsById.set(plurk.author.id, plurk.author);
  for (const response of normalizedResponses) {
    participantsById.set(response.author.id, response.author);
  }

  return {
    plurk,
    responses: normalizedResponses,
    participants: [...participantsById.values()],
    raw,
  };
}

export function normalizeWriteResult(
  raw: unknown,
  action: "create-plurk" | "respond-to-plurk",
): WriteResult {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    action,
    plurkId: toNumber(source.plurk_id) ?? 0,
    responseId: toNumber(source.id),
    qualifier: toStringValue(source.qualifier),
    content: toStringValue(source.content),
    contentRaw: toStringValue(source.content_raw),
    postedAt: toStringValue(source.posted),
    raw,
  };
}
