import http from "node:http";
import { once } from "node:events";

import type {
  PlurkCredentialsInput,
  SanitizedConfigSummary,
} from "../../domain/types.js";
import { sanitizeErrorMetadata, toServiceError } from "../../domain/errors.js";
import type { PlurkApplication } from "../../services/plurkApplication.js";

function renderPage(config: SanitizedConfigSummary): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Plurk MCP Debug Console</title>
    <style>
      :root {
        color-scheme: light;
        font-family: Menlo, Monaco, monospace;
        background: #f6f0e7;
        color: #1d1d1d;
      }
      body {
        margin: 0;
        background:
          radial-gradient(circle at top left, rgba(255, 190, 120, 0.35), transparent 40%),
          linear-gradient(180deg, #fbf7ef 0%, #efe6d6 100%);
      }
      main {
        max-width: 1200px;
        margin: 0 auto;
        padding: 32px 20px 56px;
      }
      h1, h2 {
        font-weight: 700;
        letter-spacing: 0.03em;
      }
      .grid {
        display: grid;
        gap: 16px;
        grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      }
      .credential-grid {
        display: grid;
        gap: 12px;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      }
      .card {
        border: 1px solid #cfb698;
        background: rgba(255, 250, 242, 0.92);
        border-radius: 18px;
        box-shadow: 0 12px 28px rgba(95, 68, 34, 0.08);
        padding: 18px;
      }
      button {
        border: 0;
        border-radius: 999px;
        padding: 10px 16px;
        background: #b44d14;
        color: white;
        font: inherit;
        cursor: pointer;
      }
      button:hover {
        background: #913d11;
      }
      input, textarea {
        width: 100%;
        box-sizing: border-box;
        margin: 8px 0 12px;
        border-radius: 12px;
        border: 1px solid #d1b48e;
        padding: 10px 12px;
        font: inherit;
        background: #fffaf1;
      }
      textarea {
        min-height: 120px;
        resize: vertical;
      }
      pre {
        white-space: pre-wrap;
        word-break: break-word;
        border-radius: 14px;
        padding: 12px;
        background: #1b1a17;
        color: #f7e9cb;
        overflow: auto;
      }
      .pill {
        display: inline-block;
        margin-right: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        background: #f0d5b4;
      }
      .small {
        opacity: 0.72;
        font-size: 0.92rem;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>Plurk MCP Debug Console</h1>
      <p class="small">Local-only actions: profile, alerts, mentions, thread context, post, reply. High-risk actions are intentionally unavailable.</p>
      <section class="card">
        <h2>Runtime Summary</h2>
        <div class="pill">host ${config.debugHost}</div>
        <div class="pill">port ${config.debugPort}</div>
        <div class="pill">timezone ${config.timeZone}</div>
        <div class="pill">daily posts ${config.dailyPostLimit}</div>
        <div class="pill">reply cooldown ${config.replyCooldownMinutes}m</div>
        <div class="pill">credentials ${config.credentialMode}</div>
        <pre id="config-output">${JSON.stringify(config, null, 2)}</pre>
      </section>

      <section class="card">
        <h2>Request Credentials</h2>
        <p class="small">Credentials stay in this page session and are sent in JSON request bodies only.</p>
        <div class="credential-grid">
          <div>
            <label for="cred-app-key">App Key</label>
            <input id="cred-app-key" type="text" placeholder="Plurk app key" />
          </div>
          <div>
            <label for="cred-app-secret">App Secret</label>
            <input id="cred-app-secret" type="password" placeholder="Plurk app secret" />
          </div>
          <div>
            <label for="cred-access-token">Access Token</label>
            <input id="cred-access-token" type="password" placeholder="Plurk access token" />
          </div>
          <div>
            <label for="cred-access-token-secret">Access Token Secret</label>
            <input id="cred-access-token-secret" type="password" placeholder="Plurk access token secret" />
          </div>
        </div>
      </section>

      <div class="grid">
        <section class="card">
          <h2>Active Account</h2>
          <pre id="account-output">No account resolved yet.</pre>
        </section>

        <section class="card">
          <h2>Read Actions</h2>
          <button data-action="me">Load Profile</button>
          <button data-action="alerts">Load Alerts</button>
          <button data-action="mentions">Load Mentions</button>
          <input id="thread-plurk-id" type="number" min="1" placeholder="Thread plurk id" />
          <button data-action="thread">Load Thread Context</button>
          <pre id="read-output">No read action yet.</pre>
        </section>

        <section class="card">
          <h2>Create Post</h2>
          <input id="post-qualifier" type="text" placeholder="Qualifier (optional, default :)" />
          <textarea id="post-content" placeholder="Post content"></textarea>
          <button data-action="post">Send Post</button>
          <pre id="post-output">No post action yet.</pre>
        </section>

        <section class="card">
          <h2>Create Reply</h2>
          <input id="reply-plurk-id" type="number" min="1" placeholder="Parent plurk id" />
          <input id="reply-qualifier" type="text" placeholder="Qualifier (optional, default :)" />
          <textarea id="reply-content" placeholder="Reply content"></textarea>
          <button data-action="reply">Send Reply</button>
          <pre id="reply-output">No reply action yet.</pre>
        </section>
      </div>

      <section class="card">
        <h2>Recent Audit Entries</h2>
        <button data-action="logs">Refresh Logs</button>
        <pre id="log-output">No logs loaded yet.</pre>
      </section>
    </main>
    <script>
      async function requestJson(url, options) {
        const response = await fetch(url, {
          headers: { "content-type": "application/json" },
          ...options
        });
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(JSON.stringify(payload, null, 2));
        }
        return payload;
      }

      function setOutput(id, payload) {
        document.getElementById(id).textContent = JSON.stringify(payload, null, 2);
      }

      function getValue(id) {
        return document.getElementById(id).value || "";
      }

      function getCredentials() {
        return {
          appKey: getValue("cred-app-key"),
          appSecret: getValue("cred-app-secret"),
          accessToken: getValue("cred-access-token"),
          accessTokenSecret: getValue("cred-access-token-secret")
        };
      }

      function setActiveAccount(account) {
        document.getElementById("account-output").textContent = JSON.stringify(account, null, 2);
      }

      async function requestCredentialed(url, payload) {
        return requestJson(url, {
          method: "POST",
          body: JSON.stringify({
            credentials: getCredentials(),
            ...payload
          })
        });
      }

      function handleCredentialedPayload(outputId, payload) {
        if (payload && payload.account) {
          setActiveAccount(payload.account);
        }
        setOutput(outputId, payload);
      }

      async function runAction(action) {
        try {
          switch (action) {
            case "me":
              handleCredentialedPayload("read-output", await requestCredentialed("/api/me", {}));
              break;
            case "alerts":
              handleCredentialedPayload("read-output", await requestCredentialed("/api/alerts", {}));
              break;
            case "mentions":
              handleCredentialedPayload("read-output", await requestCredentialed("/api/mentions", {}));
              break;
            case "thread": {
              const plurkId = Number(getValue("thread-plurk-id"));
              handleCredentialedPayload(
                "read-output",
                await requestCredentialed("/api/thread", { plurkId })
              );
              break;
            }
            case "post":
              handleCredentialedPayload(
                "post-output",
                await requestCredentialed("/api/post", {
                  qualifier: getValue("post-qualifier") || undefined,
                  content: getValue("post-content")
                })
              );
              break;
            case "reply":
              handleCredentialedPayload(
                "reply-output",
                await requestCredentialed("/api/reply", {
                  plurkId: Number(getValue("reply-plurk-id")),
                  qualifier: getValue("reply-qualifier") || undefined,
                  content: getValue("reply-content")
                })
              );
              break;
            case "logs":
              setOutput("log-output", await requestJson("/api/logs"));
              break;
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const outputId =
            action === "post" ? "post-output" :
            action === "reply" ? "reply-output" :
            action === "logs" ? "log-output" :
            "read-output";
          document.getElementById(outputId).textContent = message;
        }
      }

      document.querySelectorAll("[data-action]").forEach((button) => {
        button.addEventListener("click", () => runAction(button.dataset.action));
      });

      runAction("logs");
    </script>
  </body>
</html>`;
}

function respondJson(
  response: http.ServerResponse,
  statusCode: number,
  payload: unknown,
): void {
  response.statusCode = statusCode;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.end(JSON.stringify(payload, null, 2));
}

function respondHtml(response: http.ServerResponse, html: string): void {
  response.statusCode = 200;
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(html);
}

async function readJsonBody(request: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  return raw.length > 0 ? JSON.parse(raw) : {};
}

function toBodyRecord(body: unknown): Record<string, unknown> {
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}

function readCredentials(body: Record<string, unknown>): PlurkCredentialsInput {
  const credentials = toBodyRecord(body.credentials);
  return {
    appKey: String(credentials.appKey ?? ""),
    appSecret: String(credentials.appSecret ?? ""),
    accessToken: String(credentials.accessToken ?? ""),
    accessTokenSecret: String(credentials.accessTokenSecret ?? ""),
  };
}

function createErrorPayload(error: unknown): Record<string, unknown> {
  const serviceError = toServiceError(error);
  return {
    code: serviceError.code,
    message: serviceError.message,
    retryable: serviceError.retryable,
    metadata: sanitizeErrorMetadata(serviceError.metadata),
  };
}

export interface DebugServerHandle {
  readonly url: string;
  close(): Promise<void>;
}

async function respondCredentialedAction<T>(
  request: http.IncomingMessage,
  response: http.ServerResponse,
  application: PlurkApplication,
  execute: (
    credentials: PlurkCredentialsInput,
    body: Record<string, unknown>,
  ) => Promise<T>,
): Promise<void> {
  const body = toBodyRecord(await readJsonBody(request));
  const credentials = readCredentials(body);
  const data = await execute(credentials, body);
  const account = await application.getAuthenticatedAccount(credentials);
  respondJson(response, 200, { account, data });
}

export async function startDebugServer(
  application: PlurkApplication,
): Promise<DebugServerHandle> {
  const config = application.getSanitizedConfigSummary();

  const server = http.createServer(async (request, response) => {
    try {
      if (!request.url) {
        respondJson(response, 400, { message: "Missing request URL" });
        return;
      }

      const url = new URL(
        request.url,
        `http://${config.debugHost}:${config.debugPort}`,
      );

      if (request.method === "GET" && url.pathname === "/") {
        respondHtml(response, renderPage(config));
        return;
      }

      if (request.method === "GET" && url.pathname === "/api/config") {
        respondJson(response, 200, config);
        return;
      }

      if (request.method === "GET" && url.pathname === "/api/logs") {
        const limit = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
        respondJson(response, 200, await application.getRecentAuditEntries(limit));
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/me") {
        await respondCredentialedAction(request, response, application, (credentials) =>
          application.getMe("web", credentials),
        );
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/alerts") {
        await respondCredentialedAction(request, response, application, (credentials) =>
          application.getAlerts("web", credentials),
        );
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/mentions") {
        await respondCredentialedAction(request, response, application, (credentials) =>
          application.getMentionsContext("web", credentials),
        );
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/thread") {
        await respondCredentialedAction(
          request,
          response,
          application,
          (credentials, body) =>
            application.getThreadContext("web", credentials, Number(body.plurkId)),
        );
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/post") {
        await respondCredentialedAction(
          request,
          response,
          application,
          (credentials, body) =>
            application.createPlurk("web", credentials, {
              content: String(body.content ?? ""),
              qualifier:
                typeof body.qualifier === "string" ? body.qualifier : undefined,
            }),
        );
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/reply") {
        await respondCredentialedAction(
          request,
          response,
          application,
          (credentials, body) =>
            application.createReply("web", credentials, {
              plurkId: Number(body.plurkId),
              content: String(body.content ?? ""),
              qualifier:
                typeof body.qualifier === "string" ? body.qualifier : undefined,
            }),
        );
        return;
      }

      respondJson(response, 404, { message: "Route not found" });
    } catch (error) {
      respondJson(response, 400, createErrorPayload(error));
    }
  });

  server.listen(config.debugPort, config.debugHost);
  await once(server, "listening");
  const address = server.address();
  const boundPort =
    address && typeof address === "object" && "port" in address
      ? address.port
      : config.debugPort;

  return {
    url: `http://${config.debugHost}:${boundPort}`,
    close: async () => {
      server.close();
      await once(server, "close");
    },
  };
}
