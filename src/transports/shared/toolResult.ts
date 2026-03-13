import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { sanitizeErrorMetadata, toServiceError } from "../../domain/errors.js";

export function createToolSuccessResult(result: unknown): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(result, null, 2),
      },
    ],
    structuredContent:
      result && typeof result === "object"
        ? (result as Record<string, unknown>)
        : { value: result },
  };
}

export function createToolErrorResult(error: unknown): CallToolResult {
  const serviceError = toServiceError(error);
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            code: serviceError.code,
            message: serviceError.message,
            retryable: serviceError.retryable,
            metadata: sanitizeErrorMetadata(serviceError.metadata),
          },
          null,
          2,
        ),
      },
    ],
    isError: true,
    structuredContent: {
      code: serviceError.code,
      message: serviceError.message,
      retryable: serviceError.retryable,
      metadata: sanitizeErrorMetadata(serviceError.metadata),
    },
  };
}
