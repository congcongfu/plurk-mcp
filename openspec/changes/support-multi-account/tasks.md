## 1. Request-Scoped Authentication Contract

- [x] 1.1 Define a shared Plurk credential input type and update validation so every MCP tool and debug action requires app key, app secret, access token, and access token secret
- [x] 1.2 Remove startup validation for account credentials from runtime config while keeping operational settings and sanitized config summaries intact
- [x] 1.3 Refactor Plurk client creation and shared service entrypoints to execute with request-scoped credentials instead of one process-wide account
- [x] 1.4 Add account-context resolution and caching so the server can map a credential bundle to a stable authenticated account identity

## 2. Per-Account Policy And Audit State

- [x] 2.1 Refactor policy-state storage so daily post counts and reply cooldowns are keyed by authenticated account and thread
- [x] 2.2 Update write-side policy checks to enforce quota and cooldown independently for each authenticated account
- [x] 2.3 Extend audit logging and error sanitization to include account attribution while redacting request-scoped credentials from persisted output and responses

## 3. MCP And Debug Surface Updates

- [x] 3.1 Update MCP tool schemas, handlers, and shared transport helpers to accept the credential bundle on every read and write action
- [x] 3.2 Rework the debug server API so credential-bearing actions submit JSON bodies instead of query-string credentials, including read actions that currently use GET endpoints
- [x] 3.3 Add a shared credential input panel to the debug page and wire all actions to run against the currently entered account without restarting the server
- [x] 3.4 Update debug-page summaries and outputs so operators can confirm which account is active without exposing secrets

## 4. Documentation And Verification

- [x] 4.1 Update README examples and operator guidance to describe the breaking MCP input contract and the new debug-console credential workflow
- [x] 4.2 Add or update automated tests for startup without bound credentials, request credential validation, per-account quota and cooldown isolation, audit redaction, and MCP tool argument handling
- [x] 4.3 Add or update debug-surface tests for manual credential entry, account switching, POST-based read actions, and secret-safe responses
