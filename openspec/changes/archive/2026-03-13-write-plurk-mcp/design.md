## Context

The repository is currently empty aside from the OpenSpec scaffold, so this change needs to define both the product surface and the initial implementation architecture. The target outcome is a first-party MCP server that authenticates one Plurk account and acts as the execution layer for OpenClaw, which will decide what to post, when to post, when to reply, and how to summarize incoming interactions for a community and app-promotion account.

This design is intentionally narrow. The project does not need a general-purpose Plurk platform or a multi-user SaaS. It needs a reliable local service that:
- lets OpenClaw read the account context it needs
- lets OpenClaw execute guarded post and reply actions
- enforces frequency and safety rules that should not depend on prompt correctness
- gives the operator a direct local debugging surface without needing to route every check through the agent

Plurk integration introduces three constraints that shape the design:
- The server must authenticate outbound API calls with persistent application and user credentials.
- Automated write operations can fail for configuration, validation, policy, or upstream reasons, so the MCP layer needs predictable error mapping instead of leaking raw HTTP behavior directly.
- The operator wants partial autonomy, not unrestricted autonomy, so the server must enforce posting limits, reply cooldowns, and a reduced action surface even when OpenClaw is making the decisions.

## Goals / Non-Goals

**Goals:**
- Deliver a local-first MCP server that runs over standard MCP transports and connects OpenClaw to one Plurk account with explicit credentials.
- Deliver the server as an npm-installable CLI package so operators can install and invoke it through the standard Node.js ecosystem.
- Expose a compact first version of Plurk read and write tools that covers profile lookup, alerts or mentions retrieval, thread context retrieval, posting a plurk, and replying to an eligible interaction.
- Keep Plurk API access isolated behind a typed client layer so new tools can be added without reshaping the server bootstrap.
- Enforce automation guardrails in the execution layer, including a daily cap of 10 new plurks and a same-thread reply cooldown.
- Make configuration, policy decisions, and failures observable through local JSONL audit logs and a local web debugging interface.

**Non-Goals:**
- Cover the full Plurk API surface in the first release.
- Build an interactive OAuth authorization flow or a hosted callback service.
- Let the MCP layer decide editorial strategy, scheduling policy, or campaign goals. Those remain in OpenClaw.
- Expose high-risk actions such as edit, delete, follow, or fan-management automation in v1.
- Add non-essential MCP features such as prompts, resources, or background sync before the core tool path is stable.
- Build a remote admin console or shared operations dashboard.

## Decisions

### Use a single TypeScript codebase with shared services behind two adapters

The implementation will use Node.js and TypeScript, with the official MCP SDK for MCP transport and a small local HTTP server for the debug console. Both surfaces will call the same internal application services so that validation, policy checks, normalization, and logging are consistent.

The runtime shape is:

```text
                    +----------------------+
                    |      OpenClaw        |
                    |   MCP stdio client   |
                    +----------+-----------+
                               |
                               v
                    +----------------------+
                    |   MCP tool adapter   |
                    +----------+-----------+
                               |
                               v
+----------------+   +----------------------+   +----------------------+
| local web UI   |-->| application services |-->|  policy + audit      |
| debug adapter  |   | read/write use cases |   | quota/cooldown/log   |
+----------------+   +----------+-----------+   +----------------------+
                               |
                               v
                    +----------------------+
                    |   Plurk API client   |
                    | OAuth 1.0a requests  |
                    +----------+-----------+
                               |
                               v
                         Plurk API
```

Alternatives considered:
- Python: viable, but TypeScript has strong MCP SDK support and fits well for packaging a new CLI-style server.
- Building against the raw MCP protocol: lower-level than needed and increases maintenance cost for no product gain in v1.
- Building the web console as a separate project: adds duplication and increases drift between debug behavior and actual MCP behavior.

### Distribute the server as an npm-installable CLI package

The server should be packaged as a standard npm package with an executable entrypoint so operators can install it with npm and run it via `npx` or a linked binary. This is the intended distribution path for OpenClaw integration and local operator use.

The package design should include:
- a `bin` entry for the MCP runtime
- a second CLI mode or subcommand for the local debug console
- production build output that does not require the repository source tree at runtime
- a README section showing npm installation and invocation examples

Using npm as both the repository package manager and the installation path reduces friction for the stated adoption model and avoids documenting one toolchain for development and a different one for operators.

Alternatives considered:
- Requiring source checkout and local build before use: workable for development, but too heavy for the intended operator workflow.
- Publishing only a container image: useful later, but not aligned with the requested installation flow.
- Using a different package manager for development while telling operators to use npm: possible, but adds avoidable friction and documentation drift.

### Keep OpenClaw as the policy layer for content decisions, and keep the server as the execution layer

OpenClaw will decide what to post, when to post, and whether to reply. The MCP server will focus on retrieving interaction context, executing permitted actions, and enforcing hard safeguards. This keeps prompt-level decisions and transport/API decisions separate.

This means the server will not implement:
- schedulers
- topic planning
- prompt templates
- campaign state machines
- autonomous discovery of unrelated public conversations

Alternatives considered:
- Embedding scheduling and editorial policy in the MCP server: possible, but mixes product logic with transport and API concerns and makes future agent changes harder.

### Organize the server into explicit layers

The codebase should be split into six clear layers:
- `config`: environment parsing, startup validation, runtime flags
- `domain`: normalized types, policy result types, eligibility decisions
- `integrations/plurk`: signed HTTP requests, raw response parsing, upstream error translation
- `services`: use cases such as `getAlertsContext`, `getThreadContext`, `createPost`, and `createReply`
- `storage`: file-backed audit and policy persistence
- `transports`: MCP tool registration and local web handlers

This layering matters because the same write path must be callable from both MCP and the web debugger without inconsistent side effects.

Alternatives considered:
- Directly calling Plurk from each tool handler: faster initially, but duplicates signing, validation, and error handling logic.

### Use file-backed local state instead of a database

The first version will persist operator-visible history and policy state on the local filesystem rather than introducing SQLite or another embedded database. The required state is small, local, and single-user.

The design should use two storage concepts:
- append-only JSONL audit logs for durable operator-visible history
- a small policy state file for efficient daily post counts and per-thread cooldown timestamps

Expected paths:
- `data/audit/YYYY-MM-DD.jsonl`
- `data/policy-state.json`

At startup, if the policy state file is missing or invalid, the server may rebuild the in-memory counters from recent audit logs before continuing.

Alternatives considered:
- SQLite: more flexible for queries, but unnecessary operationally for a local-first v1.
- Recomputing everything from logs on every request: simpler persistence model, but inefficient and harder to reason about for cooldown checks.

### Use environment-driven single-account credentials

The server will read Plurk consumer and access credentials from environment variables during startup. Missing values will fail fast before any MCP tool becomes available. The design assumes one configured Plurk account per running server instance.

Required configuration should include:
- Plurk app key
- Plurk app secret
- Plurk access token
- Plurk access token secret

Optional configuration should include:
- local timezone used for daily quota reset
- daily post limit override
- reply cooldown override
- local web debug host and port
- data directory path

Alternatives considered:
- Interactive credential setup: adds UX complexity and slows the initial delivery.
- Checked-in config files: too risky for secret handling and harder to standardize across environments.
- Multi-account credential switching: outside the scope of the current single-account operating model.

### Start with a narrow, explicit tool surface

The first version should expose a small set of tools that maps directly to the three confirmed operating scenarios. The exact tool names may vary slightly during implementation, but the surface should effectively cover:
- `plurk_get_me`
- `plurk_get_alerts`
- `plurk_get_mentions_context`
- `plurk_get_thread_context`
- `plurk_post`
- `plurk_reply`

Tool behavior:
- `plurk_get_me` returns normalized account identity and profile fields useful to the agent
- `plurk_get_alerts` returns a bounded list of recent alert events
- `plurk_get_mentions_context` returns recent mention-driven interactions the agent may want to summarize or answer
- `plurk_get_thread_context` returns the parent plurk plus normalized replies for a specific thread
- `plurk_post` creates a new plurk and consumes daily post quota
- `plurk_reply` creates a reply only when the target interaction is eligible and the cooldown allows it

Timeline-wide browsing, image upload, editing, deletion, and social-graph mutation are intentionally excluded from v1.

Alternatives considered:
- A broader “everything” tool surface: more flexible, but increases policy complexity and the risk of accidental misuse.
- Exposing data as MCP resources instead of tools: useful later, but not required for the first working release.

### Scope automated replies to owned threads and explicit mentions

The initial read and reply workflows will center on alerts, mentions, and thread context for replies to the operator's posts or explicit mentions of the operator. The system will not be designed around joining unrelated public conversations.

`plurk_reply` should only proceed when one of these is true:
- the target event is an explicit mention of the operator account
- the target reply is attached to a plurk authored by the operator account

If the agent requests a reply outside those conditions, the server should reject it as an ineligible action before contacting Plurk.

Alternatives considered:
- Supporting arbitrary public thread engagement in v1: broader reach, but materially higher risk for brand safety and spam-like behavior.

### Enforce posting quotas and reply cooldowns inside the server

The server will track daily quotas for new plurks and per-thread cooldowns for replies. The daily quota will apply only to new plurks, with a default maximum of 10 per day. Replies will not consume the daily post budget, but automatic replies in the same thread will be rate-limited by a configurable cooldown with a default of 15 minutes.

Policy evaluation order for writes:
1. Validate request payload shape and required fields
2. Check action allowlist
3. Check eligibility rules for reply targets
4. Check daily post quota for new plurks
5. Check same-thread cooldown for replies
6. Execute upstream API request
7. Append audit log and update policy state

This ordering prevents policy failures from becoming upstream failures and makes logs easier to interpret.

Alternatives considered:
- Leaving all frequency control to OpenClaw: simpler server code, but too easy to bypass by prompt drift or agent bugs.
- Sharing one quota bucket for posts and replies: simple, but does not match the confirmed operating requirement.

### Persist audit logs as JSONL with structured event types

The server will append structured JSONL entries for reads, writes, policy denials, and upstream failures. JSONL is easy to tail locally, ingest into later tooling, and correlate with agent behavior.

Each record should include:
- timestamp
- adapter source: `mcp` or `web`
- action id and action type
- request summary
- policy decision summary, if any
- upstream request id or object id when available
- result status
- sanitized error metadata when applicable

Suggested event categories:
- `read.success`
- `write.success`
- `policy.denied`
- `upstream.error`
- `startup.error`

Sensitive values such as secrets and full OAuth material must never be logged.

Alternatives considered:
- Plain text logs: easier to read casually, but harder to query and validate.
- A database-backed audit store: more flexible, but unnecessary for a local-first first release.

### Provide a local-only web debugging console

The server will ship with a local-only web interface that calls the same application services used by the MCP tools. This gives the operator a direct way to verify credentials, inspect normalized responses, test write actions, and inspect recent logs without going through OpenClaw on every debugging cycle.

The debug console should:
- bind to `127.0.0.1` by default
- show current config summary without exposing secrets
- offer forms for supported read and write actions
- show normalized response payloads
- show policy denials exactly as MCP would surface them
- show recent JSONL audit entries

Two runtime modes are sufficient for v1:
- `mcp`: start only the MCP stdio transport
- `debug`: start the local web console and the same shared services

If needed later, a combined mode can be added, but splitting modes simplifies local use and keeps the debug surface explicitly operator-invoked.

Alternatives considered:
- MCP-only debugging: lowest implementation cost, but slow and opaque during development.
- Building a remote management UI: unnecessary scope expansion for v1.
- Starting the web UI on every MCP run: convenient, but creates unnecessary port exposure and coupling.

### Normalize error responses at the service boundary and map them to each adapter

Validation, authentication, policy, upstream API, and rate-limit failures will be represented as structured service-layer errors first, then adapted for MCP responses or web responses. This avoids coupling policy logic to one transport.

Expected error classes:
- configuration error
- validation error
- policy denial
- upstream authentication error
- upstream temporary failure
- upstream rate-limit failure

This lets the web console display full diagnostic context locally while the MCP adapter can return a more compact machine-readable error shape.

Alternatives considered:
- Returning raw upstream errors: easier to implement, but brittle and inconsistent for both adapters.

### Use focused test seams around services, storage, and adapters

Because the repository is starting from zero, the design should make tests possible before live Plurk verification. The most important seams are:
- Plurk client request signing and response normalization
- policy service behavior for quota and cooldown checks
- JSONL audit appends and policy-state persistence
- MCP tool registration and handler behavior
- web debug handlers calling the same service layer
- packaging and CLI startup behavior from the built npm artifact

This test-first shape lowers the risk of discovering policy bugs only after the account starts posting.

Alternatives considered:
- Relying mostly on manual verification: faster initially, but too risky for write-heavy automation.

## Risks / Trade-offs

- [OAuth signing or credential mismatches cause integration failures] -> Mitigation: keep signing logic in one client module and cover it with focused tests and fixture-backed request validation.
- [OpenClaw may over-post or re-reply in a tight loop] -> Mitigation: enforce a server-side daily post cap and per-thread reply cooldown that the agent cannot bypass through normal tool calls.
- [Automated replies may drift into the wrong discussion context] -> Mitigation: center auto-reply workflows on alerts, mentions, and thread context tied to the operator's own posts or explicit mentions.
- [File-backed policy state can drift from audit logs after local corruption] -> Mitigation: keep policy state minimal, rebuild from recent logs when needed, and treat logs as the durable audit source of truth.
- [Plurk API limits or intermittent failures reduce reliability] -> Mitigation: translate upstream failures into structured retryable versus non-retryable errors and log them in JSONL for review.
- [A web debugging surface increases exposed surface area] -> Mitigation: keep the console local-only, reuse the same validation and policy layer as MCP, and avoid destructive actions.
- [Starting from an empty repository increases bootstrap scope] -> Mitigation: keep v1 limited to one server package, a small tool set, one debug console, and basic test coverage.

## Migration Plan

This is a net-new capability, so no data migration is required. Delivery can follow a simple rollout path:
1. Bootstrap the TypeScript package, runtime entrypoints, and shared folder structure.
2. Set up npm package metadata, executable entrypoints, and build output suitable for `npm install` and `npx` usage.
3. Implement configuration loading, file-backed storage, and the Plurk client with tests.
4. Implement policy services for quota, cooldown, reply eligibility, and JSONL audit logging.
5. Implement the MCP adapter for the approved tool surface.
6. Implement the local web debugging console on top of the same service layer.
7. Run local manual verification against real credentials and refine error handling before agent integration.
8. Verify the npm package works end-to-end with OpenClaw from an installed artifact.

Rollback is straightforward: remove the server from MCP host configuration, stop running the debug console, and archive local data files if needed.

## Open Questions

- What npm package name and scope should be reserved for publication?
