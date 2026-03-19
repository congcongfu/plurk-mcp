export type AdapterSource = "mcp" | "web";

export type AuditEventType =
  | "read.success"
  | "write.success"
  | "policy.denied"
  | "upstream.error";

export type ActionType =
  | "get-me"
  | "get-alerts"
  | "get-mentions-context"
  | "get-thread-context"
  | "create-plurk"
  | "respond-to-plurk";

export interface PlurkCredentialsInput {
  readonly appKey: string;
  readonly appSecret: string;
  readonly accessToken: string;
  readonly accessTokenSecret: string;
}

export interface AuthenticatedAccount {
  readonly userId: number;
  readonly nickName?: string;
  readonly displayName?: string;
}

export interface ActorSummary {
  readonly id: number;
  readonly nickName?: string;
  readonly displayName?: string;
  readonly avatar?: string | number | null;
}

export interface ProfileData extends ActorSummary {
  readonly fullName?: string;
  readonly about?: string;
  readonly karma?: number;
  readonly location?: string;
  readonly isPremium?: boolean;
  readonly raw: unknown;
}

export interface AlertEvent {
  readonly id: string;
  readonly type: string;
  readonly createdAt?: string;
  readonly message?: string;
  readonly actor?: ActorSummary;
  readonly plurkId?: number;
  readonly responseId?: number;
  readonly raw: unknown;
}

export interface MentionContext {
  readonly plurkId: number;
  readonly qualifier?: string;
  readonly content: string;
  readonly contentRaw: string;
  readonly postedAt?: string;
  readonly author: ActorSummary;
  readonly responseCount?: number;
  readonly mentionsOperator: boolean;
  readonly raw: unknown;
}

export interface ResponseSummary {
  readonly id: number;
  readonly plurkId: number;
  readonly qualifier?: string;
  readonly content: string;
  readonly contentRaw: string;
  readonly postedAt?: string;
  readonly author: ActorSummary;
  readonly mentionsOperator: boolean;
  readonly raw: unknown;
}

export interface ThreadContext {
  readonly plurk: MentionContext;
  readonly responses: readonly ResponseSummary[];
  readonly participants: readonly ActorSummary[];
  readonly raw: unknown;
}

export interface WriteResult {
  readonly action: "create-plurk" | "respond-to-plurk";
  readonly plurkId: number;
  readonly responseId?: number;
  readonly qualifier?: string;
  readonly content?: string;
  readonly contentRaw?: string;
  readonly postedAt?: string;
  readonly raw: unknown;
}

export interface SanitizedConfigSummary {
  readonly timeZone: string;
  readonly dailyPostLimit: number;
  readonly replyCooldownMinutes: number;
  readonly debugHost: string;
  readonly debugPort: number;
  readonly dataDirectory: string;
  readonly auditDirectory: string;
  readonly policyStatePath: string;
  readonly credentialMode: "request-scoped";
}

export interface AuditEvent {
  readonly timestamp: string;
  readonly adapterSource: AdapterSource;
  readonly eventType: AuditEventType;
  readonly actionId: string;
  readonly actionType: ActionType;
  readonly account?: AuthenticatedAccount;
  readonly requestSummary?: Record<string, unknown>;
  readonly policyDecision?: Record<string, unknown>;
  readonly targetIds?: {
    readonly plurkId?: number;
    readonly responseId?: number;
    readonly threadId?: number;
  };
  readonly result?: Record<string, unknown>;
  readonly error?: {
    readonly code: string;
    readonly message: string;
    readonly retryable: boolean;
    readonly metadata?: Record<string, unknown>;
  };
}

export interface AccountPolicyState {
  readonly currentDay: string;
  readonly postCount: number;
  readonly replyCooldowns: Record<string, string>;
  readonly updatedAt: string;
  readonly nickName?: string;
}

export interface PolicyState {
  readonly version: 2;
  readonly accounts: Record<string, AccountPolicyState>;
  readonly updatedAt: string;
}
