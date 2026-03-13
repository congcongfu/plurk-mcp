## 1. Package And Runtime Bootstrap

- [x] 1.1 Initialize the npm package, TypeScript configuration, and source folder structure for shared services plus MCP and debug entrypoints
- [x] 1.2 Add npm-based build, lint, and test scripts together with the MCP SDK, web UI, and Plurk API support dependencies
- [x] 1.3 Configure package metadata, `bin` entrypoints, and production build output so MCP mode and debug mode can run from an installed npm artifact
- [x] 1.4 Implement startup configuration loading and validation for the single target Plurk account credentials, runtime flags, and data directory settings

## 2. Local Storage And Domain Foundations

- [x] 2.1 Define normalized domain types for profile data, alert events, mention contexts, thread contexts, write results, and structured service errors
- [x] 2.2 Implement file-backed storage for JSONL audit logs partitioned by local day
- [x] 2.3 Implement file-backed policy state for daily post counts and per-thread reply cooldown timestamps
- [x] 2.4 Add startup recovery logic that can rebuild in-memory policy counters from recent audit history when policy state is missing or invalid

## 3. Plurk API Integration

- [x] 3.1 Implement a Plurk API client module for OAuth 1.0a signed requests and shared upstream error translation
- [x] 3.2 Add client methods and normalization logic for authenticated profile lookup, alerts retrieval, mentions-context retrieval, and thread context retrieval
- [x] 3.3 Add client methods and normalization logic for creating a plurk and creating a reply to an eligible interaction

## 4. Policy And Application Services

- [x] 4.1 Implement read-side services for `get_me`, `get_alerts`, `get_mentions_context`, and `get_thread_context`
- [x] 4.2 Implement reply eligibility checks that allow replies only for explicit mentions or replies on plurks authored by the operator account
- [x] 4.3 Implement policy enforcement for a daily limit of 10 new plurks with reset on local-day rollover while excluding replies from that daily quota
- [x] 4.4 Implement per-thread reply cooldown enforcement with a default 15 minute cooldown for automated replies
- [x] 4.5 Implement shared write-side services that apply validation, allowlist checks, policy checks, audit logging, and policy-state updates in one path

## 5. MCP And Debug Adapters

- [x] 5.1 Register MCP read tools for profile lookup, alerts retrieval, mentions-context retrieval, and thread context with validated input and normalized output schemas
- [x] 5.2 Register MCP write tools for create-plurk and respond-to-plurk while keeping edit, delete, follow, and fan-management actions unavailable
- [x] 5.3 Map validation, authentication, policy, quota, cooldown, and upstream failures into structured MCP errors
- [x] 5.4 Build a local-only web debugging server and page that exercises the same read and write services without bypassing policy enforcement
- [x] 5.5 Restrict the web debugging UI to the same approved action surface as v1 MCP, leaving edit, delete, follow, and fan-management actions unavailable
- [x] 5.6 Display a sanitized runtime configuration summary, normalized responses, policy denials, and recent JSONL audit entries in the web debugging UI without exposing secrets

## 6. Verification And Delivery

- [x] 6.1 Add automated tests for configuration validation, storage recovery, Plurk client request handling, quota and cooldown policy, JSONL logging, and service-layer behavior
- [x] 6.2 Add adapter tests for MCP tool registration and debug-server request handling against the shared service layer
- [x] 6.3 Document npm installation, required environment variables, local development steps, example OpenClaw MCP host configuration, and the local debug console workflow
- [x] 6.4 Verify the built npm package works through `npm install` or `npx` in a directory outside the repository for both MCP mode and debug mode
- [x] 6.5 Run an end-to-end verification against real Plurk credentials and capture any follow-up gaps discovered during manual testing
