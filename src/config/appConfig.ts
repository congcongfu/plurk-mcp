import path from "node:path";

import { ServiceError } from "../domain/errors.js";
import { assertValidTimeZone } from "../domain/time.js";
import type { SanitizedConfigSummary } from "../domain/types.js";

export interface AppConfig {
  readonly timeZone: string;
  readonly dailyPostLimit: number;
  readonly replyCooldownMinutes: number;
  readonly debugHost: string;
  readonly debugPort: number;
  readonly dataDirectory: string;
  readonly auditDirectory: string;
  readonly policyStatePath: string;
}

const DEFAULT_TIME_ZONE = "UTC";
const DEFAULT_DAILY_POST_LIMIT = 10;
const DEFAULT_REPLY_COOLDOWN_MINUTES = 15;
const DEFAULT_DEBUG_HOST = "127.0.0.1";
const DEFAULT_DEBUG_PORT = 3939;

function readIntegerEnv(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
): number {
  const rawValue = env[key];
  if (!rawValue) {
    return fallback;
  }

  const value = Number.parseInt(rawValue, 10);
  if (!Number.isFinite(value) || value <= 0) {
    throw new ServiceError("config", `${key} must be a positive integer`, {
      metadata: { key, rawValue },
    });
  }

  return value;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
): AppConfig {
  const timeZone = env.PLURK_MCP_TIMEZONE || DEFAULT_TIME_ZONE;
  try {
    assertValidTimeZone(timeZone);
  } catch (error) {
    throw new ServiceError("config", "Invalid PLURK_MCP_TIMEZONE", {
      metadata: { timeZone },
      cause: error,
    });
  }

  const dataDirectory = path.resolve(cwd, env.PLURK_MCP_DATA_DIR || "data");
  const auditDirectory = path.join(dataDirectory, "audit");
  const policyStatePath = path.join(dataDirectory, "policy-state.json");

  return {
    timeZone,
    dailyPostLimit: readIntegerEnv(
      env,
      "PLURK_MCP_DAILY_POST_LIMIT",
      DEFAULT_DAILY_POST_LIMIT,
    ),
    replyCooldownMinutes: readIntegerEnv(
      env,
      "PLURK_MCP_REPLY_COOLDOWN_MINUTES",
      DEFAULT_REPLY_COOLDOWN_MINUTES,
    ),
    debugHost: env.PLURK_MCP_DEBUG_HOST || DEFAULT_DEBUG_HOST,
    debugPort: readIntegerEnv(env, "PLURK_MCP_DEBUG_PORT", DEFAULT_DEBUG_PORT),
    dataDirectory,
    auditDirectory,
    policyStatePath,
  };
}

export function sanitizeConfigSummary(config: AppConfig): SanitizedConfigSummary {
  return {
    timeZone: config.timeZone,
    dailyPostLimit: config.dailyPostLimit,
    replyCooldownMinutes: config.replyCooldownMinutes,
    debugHost: config.debugHost,
    debugPort: config.debugPort,
    dataDirectory: config.dataDirectory,
    auditDirectory: config.auditDirectory,
    policyStatePath: config.policyStatePath,
    credentialMode: "request-scoped",
  };
}
