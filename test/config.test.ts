import assert from "node:assert/strict";
import test from "node:test";

import { loadConfig, sanitizeConfigSummary } from "../src/config/appConfig.js";
import { ServiceError } from "../src/domain/errors.js";

const BASE_ENV: NodeJS.ProcessEnv = {
  PLURK_MCP_TIMEZONE: "UTC",
};

test("loadConfig starts without bound Plurk credentials", () => {
  const config = loadConfig(BASE_ENV, "/tmp/plurk-mcp");
  const summary = sanitizeConfigSummary(config);

  assert.equal(config.dataDirectory, "/tmp/plurk-mcp/data");
  assert.equal(config.auditDirectory, "/tmp/plurk-mcp/data/audit");
  assert.equal(summary.credentialMode, "request-scoped");
  assert.equal(summary.debugHost, "127.0.0.1");
  assert.equal(summary.debugPort, 3939);
});

test("loadConfig still validates operational settings", () => {
  assert.throws(
    () =>
      loadConfig(
        {
          ...BASE_ENV,
          PLURK_MCP_TIMEZONE: "not-a-time-zone",
        },
        "/tmp/plurk-mcp",
      ),
    (error: unknown) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, "config");
      assert.equal(error.message, "Invalid PLURK_MCP_TIMEZONE");
      return true;
    },
  );
});
