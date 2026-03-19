## Why

The server is currently pinned to one Plurk account through startup environment variables, which does not work for an MCP caller that operates multiple accounts and needs to choose credentials at call time. The local debug console also cannot switch accounts without restarting the process, which makes multi-account verification slow and error-prone.

## What Changes

- **BREAKING** Change the MCP tool contract from startup-bound single-account credentials to request-scoped Plurk credentials supplied by the caller for each read or write action.
- Update shared services and the Plurk client so every request executes against the provided credential bundle instead of a single process-wide account.
- Isolate quota, cooldown, and audit attribution by authenticated account so one account's activity does not affect another account's policy state or debug history.
- Extend the local debug console with manual inputs for Plurk app credentials and access token credentials so an operator can test different accounts without restarting the server.
- Sanitize all credential-bearing request paths, errors, and logs so request-scoped secrets are never exposed in the web UI or persisted audit output.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `plurk-mcp-server`: Replace the single-account startup credential model with request-scoped multi-account credentials and add debug-console credential entry for per-account testing.

## Impact

- Changes the MCP input schema, shared service interfaces, Plurk client creation path, policy-state keying, and debug-console request handling.
- Removes the assumption that `PLURK_APP_KEY`, `PLURK_APP_SECRET`, `PLURK_ACCESS_TOKEN`, and `PLURK_ACCESS_TOKEN_SECRET` must be present at process startup for normal operation.
- Requires documentation updates for MCP host configuration, debug-console usage, and secret-handling expectations under the new multi-account flow.
