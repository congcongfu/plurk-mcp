## ADDED Requirements

### Requirement: Server bootstraps with single-account Plurk credentials
The system SHALL start only when the required Plurk application and user credentials for one target account are configured, and SHALL fail fast with a clear configuration error when any required value is missing or invalid.

#### Scenario: Startup with complete credentials
- **WHEN** the operator launches the server with all required Plurk credentials configured
- **THEN** the server initializes successfully and registers the Plurk MCP tools

#### Scenario: Startup blocked by missing credentials
- **WHEN** the operator launches the server without one or more required Plurk credentials
- **THEN** the server refuses to start and reports which configuration fields are missing without exposing secret values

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
The system SHALL enforce automation policy for posting volume and reply cadence. New plurks SHALL be limited to 10 posts per day by default, replies SHALL NOT consume that daily post budget, and automatic replies in the same thread SHALL be rate-limited by a configurable cooldown with a default of 15 minutes.

#### Scenario: Reject post after daily quota is exhausted
- **WHEN** an MCP client invokes the create-plurk tool after the operator account has already created 10 new plurks during the current local day
- **THEN** the server rejects the request with a policy error that identifies the daily post limit

#### Scenario: Allow reply after daily post quota is exhausted
- **WHEN** an MCP client invokes the respond-to-plurk tool after the daily new-plurk quota has been exhausted and the target thread is otherwise eligible
- **THEN** the server evaluates the reply under reply cooldown policy instead of rejecting it for the daily post quota

#### Scenario: Reject repeated reply inside cooldown window
- **WHEN** an MCP client invokes the respond-to-plurk tool for the same thread before the configured cooldown window has elapsed
- **THEN** the server rejects the request with a policy error that identifies the active reply cooldown

#### Scenario: Reset daily post quota on a new local day
- **WHEN** the configured local day rolls over after the operator has exhausted the previous day's new-plurk quota
- **THEN** the server allows new plurk creation again up to the configured daily limit for the new local day

### Requirement: Server excludes high-risk social mutation tools
The system SHALL NOT expose MCP tools or web-debug actions for deleting plurks, editing plurks, following users, or accepting fan relationships in the first release.

#### Scenario: Inspect supported tool inventory
- **WHEN** the operator inspects the registered MCP tools or available actions in the debug console
- **THEN** only the approved read tools and guarded post or reply actions are present

### Requirement: Server records JSONL audit logs
The system SHALL append local JSONL audit log entries for reads, writes, policy denials, and upstream failures with timestamps, adapter source, action identifiers, and summarized result metadata.

#### Scenario: Record successful read action
- **WHEN** an MCP client or the web debug console successfully invokes a supported read action
- **THEN** the server appends a JSONL entry describing the adapter source, action type, timestamp, and success result metadata

#### Scenario: Record successful write action
- **WHEN** an MCP client successfully creates a plurk or reply
- **THEN** the server appends a JSONL entry describing the action type, target identifiers, timestamp, and success result metadata

#### Scenario: Record denied or failed action
- **WHEN** an MCP client request is denied by policy or fails because of an upstream API problem
- **THEN** the server appends a JSONL entry describing the attempted action, timestamp, failure class, and diagnostic metadata without exposing secrets

### Requirement: Server provides a local web debugging console
The system SHALL provide a local-only web interface for testing supported read and write actions, viewing normalized responses, and inspecting recent audit history while reusing the same validation and policy logic as the MCP tool surface.

#### Scenario: Debug a read tool from the web console
- **WHEN** the operator opens the local web debugging console and invokes a supported read action
- **THEN** the console displays the normalized response and any corresponding audit entry without requiring OpenClaw

#### Scenario: Debug a write tool with live safeguards
- **WHEN** the operator invokes a supported write action from the local web debugging console
- **THEN** the request goes through the same validation, quota, and cooldown checks as the MCP tool surface

#### Scenario: Start a local-only debug console
- **WHEN** the operator starts the debug mode without overriding the host binding
- **THEN** the web debugging console listens only on the local interface and does not expose secrets in its configuration summary

### Requirement: Server surfaces actionable failures
The system SHALL translate validation, authentication, upstream API, and rate-limit failures into structured MCP errors that indicate whether the caller should retry or correct configuration or input.

#### Scenario: Reject invalid write input
- **WHEN** an MCP client submits a write request without required content fields
- **THEN** the server rejects the request before contacting Plurk and returns a validation error that identifies the missing or invalid inputs

#### Scenario: Surface upstream retry guidance
- **WHEN** the Plurk API rejects a request because of rate limiting or a temporary upstream failure
- **THEN** the server returns a structured error that preserves retry guidance and does not misclassify the failure as a validation issue
