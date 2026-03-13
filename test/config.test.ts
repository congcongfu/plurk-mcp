import assert from "node:assert/strict";
import test from "node:test";

import { loadConfig, sanitizeConfigSummary } from "../src/config/appConfig.js";
import { ServiceError } from "../src/domain/errors.js";

const COMPLETE_ENV: NodeJS.ProcessEnv = {
  PLURK_APP_KEY: "app-key",
  PLURK_APP_SECRET: "app-secret",
  PLURK_ACCESS_TOKEN: "access-token",
  PLURK_ACCESS_TOKEN_SECRET: "access-token-secret",
  PLURK_MCP_TIMEZONE: "UTC",
};

test("loadConfig rejects missing credentials", () => {
  assert.throws(
    () => loadConfig({}, "/tmp/plurk-mcp"),
    (error: unknown) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, "config");
      assert.deepEqual(error.metadata.missing, [
        "PLURK_APP_KEY",
        "PLURK_APP_SECRET",
        "PLURK_ACCESS_TOKEN",
        "PLURK_ACCESS_TOKEN_SECRET",
      ]);
      return true;
    },
  );
});

test("loadConfig resolves paths and produces a sanitized summary", () => {
  const config = loadConfig(COMPLETE_ENV, "/tmp/plurk-mcp");
  const summary = sanitizeConfigSummary(config);

  assert.equal(config.dataDirectory, "/tmp/plurk-mcp/data");
  assert.equal(config.auditDirectory, "/tmp/plurk-mcp/data/audit");
  assert.equal(summary.hasAppKey, true);
  assert.equal(summary.hasAppSecret, true);
  assert.equal(summary.hasAccessToken, true);
  assert.equal(summary.hasAccessTokenSecret, true);
  assert.equal(summary.debugHost, "127.0.0.1");
  assert.equal(summary.debugPort, 3939);
});
