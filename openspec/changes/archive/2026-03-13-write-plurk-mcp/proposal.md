## Why

This repository does not yet define or implement the Plurk execution layer needed by OpenClaw to operate a single community and app-promotion account. Capturing the automation boundary now is important because the project needs both useful write access and strict safeguards around what can be posted, how often it can post, and how operators can inspect behavior during development.

## What Changes

- Introduce a single-account Plurk MCP server intended to be called by OpenClaw for account maintenance and automation.
- Expose guarded read tools for authenticated profile data, alerts and mentions, and thread context needed for replying and summarization.
- Expose guarded write tools for creating new plurks and replying to eligible interactions, while excluding higher-risk actions such as edit, delete, follow, and fan-management operations.
- Enforce automation policy in the server, including a daily limit of 10 new plurks, reply cooldowns within the same thread, and structured handling for invalid or throttled actions.
- Persist local JSONL audit logs and provide a local web debugging page for testing MCP-connected functionality outside the agent runtime.
- Package the MCP server as an npm-installable CLI so OpenClaw can adopt it without cloning the repository.

## Capabilities

### New Capabilities
- `plurk-mcp-server`: A single-account MCP execution layer for OpenClaw with guarded Plurk read and write tools, JSONL audit logging, and a local web debug console.

### Modified Capabilities
- None.

## Impact

- Adds the initial application structure for the MCP server, transport bootstrap, configuration loading, policy enforcement, and a Plurk API client layer.
- Introduces runtime and development dependencies for an MCP SDK, HTTP/OAuth request signing, local web tooling, testing, npm packaging, and release metadata.
- Defines the implementation contract for OpenClaw integration, local audit logging, and operator debugging workflows.
