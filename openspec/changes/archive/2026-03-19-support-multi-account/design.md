## Context

The current server is built around one process-wide Plurk account. `loadConfig()` requires `PLURK_APP_KEY`, `PLURK_APP_SECRET`, `PLURK_ACCESS_TOKEN`, and `PLURK_ACCESS_TOKEN_SECRET` at startup, shared services assume one authenticated operator, and the debug console only exposes action forms because credentials are fixed before the process starts.

That model breaks as soon as one MCP caller needs to operate more than one Plurk account. The caller needs to choose credentials per request, the server needs to keep quota and cooldown state separate per account, and the debug console needs a way to test different credentials without restarting the process. This also introduces a stronger secret-handling requirement because credentials will move through normal request payloads instead of startup-only environment variables.

## Goals / Non-Goals

**Goals:**
- Let every MCP tool invocation carry the Plurk app credentials and access token credentials for the target account.
- Remove the requirement to bind the process to one startup account before MCP mode or debug mode can run.
- Keep the current shared-service architecture so MCP and debug requests still use the same validation, policy, normalization, and audit logic.
- Scope quota, cooldown, and audit attribution to the authenticated account chosen for each request.
- Add a debug-console credential form that supports switching accounts without restarting the server and without persisting secrets to disk.

**Non-Goals:**
- Building an OAuth authorization flow, token minting UI, or server-side credential vault.
- Expanding the MCP tool surface beyond the existing read, post, and reply actions.
- Creating long-lived browser sessions, saved account profiles, or multi-user web administration.
- Preserving silent backward compatibility for callers that only know the old env-only contract.

## Decisions

### Use an explicit request-scoped credential object across MCP and debug surfaces

Each tool and debug action will accept the same credential shape:

```ts
type PlurkCredentialsInput = {
  appKey: string;
  appSecret: string;
  accessToken: string;
  accessTokenSecret: string;
};
```

Service methods will take this credential object together with the action-specific payload instead of reading a single account from process config. This keeps account selection explicit, matches the MCP caller's operating model, and avoids hidden fallback behavior.

Alternatives considered:
- Keep startup credentials and add named account aliases in requests: requires server-side account registry management and does not help the debug console unless credentials are preloaded.
- Keep implicit env fallback plus optional overrides: preserves compatibility, but makes it harder to reason about which account an action actually used.

### Build a request-scoped Plurk client and resolve account context once per credential fingerprint

The Plurk API client will be created from the request credential bundle. To isolate policy state by real account instead of raw secrets, the server will derive a non-secret credential fingerprint in memory, resolve the authenticated profile on first use, and cache `{ userId, nickName }` for that fingerprint during the process lifetime.

Writes that need quota or cooldown checks before posting will use the cached account context. The first request for a new credential bundle may pay one extra `get_me` call to establish the account scope. After that, the same account can reuse the cached identity.

Alternatives considered:
- Key policy state directly by a hash of raw credentials: avoids the extra identity lookup, but policy state resets if tokens rotate and audit output is less readable.
- Keep one shared Plurk client and mutate credentials per request: risks cross-request leakage and makes concurrency harder to reason about.

### Partition policy state and audit attribution by authenticated account

Daily post counts and reply cooldowns will move from one global bucket to per-account buckets. The policy state file will store account-scoped records keyed by authenticated user id, and thread cooldowns will be nested under that account scope so two accounts can reply to the same thread without sharing cooldown state.

Audit log entries will include sanitized account attribution such as authenticated user id and nick name when available. Raw secrets will never be persisted. This keeps operational history useful while preventing one account from consuming another account's posting budget.

Alternatives considered:
- Separate state files per account: readable, but file proliferation grows with account count and cleanup becomes harder.
- Keep one global quota and cooldown state: incorrect for the stated multi-account requirement.

### Make debug-console credentials browser-scoped and send them with every action

The debug console will add a shared credential form above the action cards. The operator enters app key, app secret, access token, and access token secret once in the page, and the browser sends that credential bundle with each action request. Switching accounts becomes a form edit instead of a server restart.

Because request payloads now contain secrets, the debug HTTP API will avoid query-string credentials. Read actions that currently use `GET` endpoints will move to JSON `POST` requests so credentials stay in the body and out of access logs, browser history, and copied URLs. The server will keep the credentials in request scope only and will not write them to disk, cookies, or local storage.

Alternatives considered:
- Server-side credential session with a one-time login form: adds statefulness and session invalidation logic that is unnecessary for a local-only debug tool.
- Keeping read actions as `GET` and putting credentials in query params: too easy to leak secrets into URLs and logs.

### Centralize secret redaction and remove startup credential requirements from runtime config

`AppConfig` will keep operational settings such as timezone, limits, bind host, and data paths, but startup credential validation will be removed. A shared sanitizer will treat request credential objects the same way it already treats token- and secret-like error metadata so that logs, audit entries, and debug responses never echo sensitive fields.

This keeps the process boot contract simple: the server can start without a bound Plurk account, and every account-bearing request still goes through one redaction path.

Alternatives considered:
- Keep startup credentials as optional defaults: simpler migration, but reintroduces ambiguity and increases the chance of acting on the wrong account.
- Rely on per-handler manual redaction: too easy to miss a new field or code path.

## Risks / Trade-offs

- [First-use latency for a new account] -> Cache resolved account context by credential fingerprint so the extra profile lookup happens at most once per process for each credential bundle.
- [Breaking MCP contract] -> Document the new `credentials` input shape in the spec, README, and release notes, and treat the release as a breaking change for clients.
- [More frequent secret exposure opportunities in transit] -> Use JSON body transport for debug actions, central redaction, and strict exclusion of credentials from logs, config summaries, and persisted state.
- [Policy state growth as more accounts are used] -> Keep the file format account-scoped now and defer stale-account cleanup to a later maintenance change if it becomes operationally necessary.

## Migration Plan

1. Update MCP tool schemas, shared service interfaces, and debug API handlers to require request-scoped credentials.
2. Remove startup validation for Plurk account env vars while keeping operational env vars unchanged.
3. Refactor policy-state storage and audit entry shapes to include account scope.
4. Update the debug UI to submit all actions through credential-bearing JSON requests.
5. Document the new MCP payload contract and debug workflow as a breaking migration.

Rollback is version-based: callers can pin the previous single-account release if they are not ready to send request-scoped credentials.

## Open Questions

None. This change assumes explicit request-scoped credentials are preferred over env-based fallback for account selection.
