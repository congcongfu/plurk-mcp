## ADDED Requirements

### Requirement: Server accepts request-scoped Plurk credentials
The system SHALL accept a complete Plurk credential bundle with every supported MCP tool invocation and every debug-console action, and SHALL execute the request against the account identified by that bundle instead of a process-wide startup account.

#### Scenario: Run an MCP tool with explicit credentials
- **WHEN** an MCP client invokes a supported read or write tool with app key, app secret, access token, and access token secret
- **THEN** the server authenticates the upstream Plurk request with that credential bundle and returns the normalized result for that account

#### Scenario: Start the server without bound account credentials
- **WHEN** the operator starts MCP mode or debug mode without configuring Plurk account credentials in the environment
- **THEN** the server starts successfully as long as the remaining operational configuration is valid

#### Scenario: Reject a request with missing credential fields
- **WHEN** an MCP client or debug-console action omits one or more required credential fields
- **THEN** the server rejects the request before contacting Plurk and reports which credential fields are missing without exposing secret values

### Requirement: Server is installable as an npm CLI package
The system SHALL be packaged so an operator can install or invoke it through npm-compatible workflows, and the packaged CLI SHALL expose entrypoints for the MCP runtime and the local debug console without requiring the repository source tree.

#### Scenario: Run packaged MCP CLI
- **WHEN** the operator installs the package with npm or invokes it with `npx` and starts the MCP mode
- **THEN** the packaged CLI launches the MCP server entrypoint successfully

#### Scenario: Run packaged debug CLI
- **WHEN** the operator installs the package with npm or invokes it with `npx` and starts the debug mode
- **THEN** the packaged CLI launches the local web debugging console successfully

#### Scenario: Run packaged CLI outside the repository
- **WHEN** the operator starts the packaged MCP or debug CLI from a directory that does not contain the project source tree
- **THEN** the installed package still runs successfully with only its built runtime files and configured environment variables

### Requirement: Server provides interaction-context read tools
The system SHALL expose distinct MCP tools for authenticated profile lookup, recent alerts retrieval, recent mention-context retrieval, and thread-context retrieval, and each tool SHALL return normalized data needed for OpenClaw to summarize interactions or prepare replies.

#### Scenario: Fetch authenticated profile
- **WHEN** an MCP client invokes the profile tool
- **THEN** the server returns authenticated account information in a machine-readable response shape

#### Scenario: Fetch alerts
- **WHEN** an MCP client invokes the alerts tool
- **THEN** the server returns a bounded list of normalized alert events with actor metadata, related plurk identifiers, timestamps, and event classification needed for operational summaries

#### Scenario: Fetch mention contexts
- **WHEN** an MCP client invokes the mentions-context tool
- **THEN** the server returns a bounded list of normalized mention-driven interactions with enough parent and actor metadata to support reply or summary workflows

#### Scenario: Fetch thread context
- **WHEN** an MCP client invokes the thread context tool for a target plurk
- **THEN** the server returns the parent plurk and normalized response context needed to decide whether and how to reply

### Requirement: Server provides guarded publishing tools
The system SHALL expose MCP tools for creating a new plurk and responding to replies on the operator's posts or explicit mentions of the operator, and SHALL validate required inputs before calling the Plurk API.

#### Scenario: Create a new plurk
- **WHEN** an MCP client invokes the create-plurk tool with valid content
- **THEN** the server creates the plurk and returns the created plurk identifier and normalized content metadata

#### Scenario: Respond to an eligible interaction
- **WHEN** an MCP client invokes the respond-to-plurk tool with a target plurk identifier tied to a reply on the operator's post or an explicit mention of the operator and valid response content
- **THEN** the server creates the response and returns the response identifier together with the parent plurk identifier

#### Scenario: Reject reply to an ineligible discussion
- **WHEN** an MCP client invokes the respond-to-plurk tool for a target interaction that is neither an explicit mention of the operator nor a reply on a plurk authored by the operator
- **THEN** the server rejects the request with a policy denial before contacting the Plurk API

### Requirement: Server enforces automation guardrails
The system SHALL enforce automation policy for posting volume and reply cadence independently for each authenticated account. New plurks SHALL be limited to 10 posts per local day by default for that account, replies SHALL NOT consume that account's daily post budget, and automatic replies in the same thread for that account SHALL be rate-limited by a configurable cooldown with a default of 15 minutes.

#### Scenario: Reject post after one account quota is exhausted
- **WHEN** an MCP client invokes the create-plurk tool for account A after account A has already created 10 new plurks during the current local day
- **THEN** the server rejects the request with a policy error that identifies the daily post limit for account A

#### Scenario: Allow another account after a different account exhausts quota
- **WHEN** an MCP client invokes the create-plurk tool for account B after account A has already exhausted its daily new-plurk quota and account B has not
- **THEN** the server evaluates the request against account B's own quota and does not reject it because of account A's activity

#### Scenario: Reject repeated reply inside cooldown window for the same account
- **WHEN** an MCP client invokes the respond-to-plurk tool for account A in the same thread before account A's configured cooldown window has elapsed
- **THEN** the server rejects the request with a policy error that identifies the active reply cooldown for account A in that thread

#### Scenario: Allow same-thread reply from a different account
- **WHEN** an MCP client invokes the respond-to-plurk tool for account B in a thread where account A is still inside its reply cooldown window
- **THEN** the server evaluates the request using account B's cooldown state and does not reuse account A's cooldown result

#### Scenario: Reset daily post quota on a new local day for the same account
- **WHEN** the configured local day rolls over after an authenticated account has exhausted the previous day's new-plurk quota
- **THEN** the server allows that same account to create new plurks again up to the configured daily limit for the new local day

### Requirement: Server excludes high-risk social mutation tools
The system SHALL NOT expose MCP tools or web-debug actions for deleting plurks, editing plurks, following users, or accepting fan relationships in the first release.

#### Scenario: Inspect supported tool inventory
- **WHEN** the operator inspects the registered MCP tools or available actions in the debug console
- **THEN** only the approved read tools and guarded post or reply actions are present

### Requirement: Server records JSONL audit logs
The system SHALL append local JSONL audit log entries for reads, writes, policy denials, and upstream failures with timestamps, adapter source, action identifiers, authenticated account attribution, and summarized result metadata without persisting request-scoped credentials or other secret values.

#### Scenario: Record successful read action with account attribution
- **WHEN** an MCP client or the web debug console successfully invokes a supported read action with request-scoped credentials
- **THEN** the server appends a JSONL entry describing the adapter source, authenticated account attribution, action type, timestamp, and success result metadata

#### Scenario: Record successful write action with account attribution
- **WHEN** an MCP client successfully creates a plurk or reply for an authenticated account
- **THEN** the server appends a JSONL entry describing the authenticated account attribution, action type, target identifiers, timestamp, and success result metadata

#### Scenario: Record denied or failed action without persisting credentials
- **WHEN** an MCP client request is denied by policy or fails because of a credential problem or upstream API problem
- **THEN** the server appends a JSONL entry describing the attempted action, authenticated account attribution when available, timestamp, and failure class without exposing secrets

### Requirement: Server provides a local web debugging console
The system SHALL provide a local-only web interface for testing supported read and write actions against operator-provided Plurk credentials, viewing normalized responses, and inspecting recent audit history while reusing the same validation and policy logic as the MCP tool surface.

#### Scenario: Debug a read tool after entering credentials
- **WHEN** the operator opens the local web debugging console, enters a Plurk app key, app secret, access token, and access token secret, and invokes a supported read action
- **THEN** the console executes the request for that credential bundle and displays the normalized response together with any corresponding audit entry without requiring OpenClaw

#### Scenario: Switch accounts without restarting debug mode
- **WHEN** the operator updates the credential inputs in the local web debugging console from account A to account B
- **THEN** subsequent debug actions execute against account B without restarting the server process

#### Scenario: Debug a write tool with live safeguards and entered credentials
- **WHEN** the operator invokes a supported write action from the local web debugging console after entering credentials
- **THEN** the request goes through the same credential validation, quota, cooldown, and eligibility checks as the MCP tool surface

#### Scenario: Start a local-only debug console without exposing secrets
- **WHEN** the operator starts the debug mode without overriding the host binding
- **THEN** the web debugging console listens only on the local interface and does not expose request-scoped secrets in its configuration summary or action output

### Requirement: Server surfaces actionable failures
The system SHALL translate validation, authentication, upstream API, and rate-limit failures into structured MCP errors that indicate whether the caller should retry or correct configuration or input.

#### Scenario: Reject invalid write input
- **WHEN** an MCP client submits a write request without required content fields
- **THEN** the server rejects the request before contacting Plurk and returns a validation error that identifies the missing or invalid inputs

#### Scenario: Surface upstream retry guidance
- **WHEN** the Plurk API rejects a request because of rate limiting or a temporary upstream failure
- **THEN** the server returns a structured error that preserves retry guidance and does not misclassify the failure as a validation issue
