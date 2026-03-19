## REMOVED Requirements

### Requirement: Server bootstraps with single-account Plurk credentials
**Reason**: The caller must select the target Plurk account per request instead of binding the whole process to one startup account.
**Migration**: Start the server with only operational configuration, and include Plurk app key, app secret, access token, and access token secret in each MCP tool call or debug-console action.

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

## MODIFIED Requirements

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
