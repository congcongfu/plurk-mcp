import { createHmac, randomBytes } from "node:crypto";

function percentEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function normalizeParameters(parameters: Record<string, string>): string {
  return Object.entries(parameters)
    .sort(([leftKey, leftValue], [rightKey, rightValue]) => {
      const keyComparison = leftKey.localeCompare(rightKey);
      if (keyComparison !== 0) {
        return keyComparison;
      }

      return leftValue.localeCompare(rightValue);
    })
    .map(([key, value]) => `${percentEncode(key)}=${percentEncode(value)}`)
    .join("&");
}

function buildSigningKey(consumerSecret: string, tokenSecret: string): string {
  return `${percentEncode(consumerSecret)}&${percentEncode(tokenSecret)}`;
}

export interface OAuthHeaderInput {
  readonly url: string;
  readonly method: "POST" | "GET";
  readonly consumerKey: string;
  readonly consumerSecret: string;
  readonly token: string;
  readonly tokenSecret: string;
  readonly requestParameters: Record<string, string>;
  readonly timestamp?: string;
  readonly nonce?: string;
}

export function buildOAuthHeader(input: OAuthHeaderInput): string {
  const timestamp = input.timestamp ?? Math.floor(Date.now() / 1000).toString();
  const nonce = input.nonce ?? randomBytes(16).toString("hex");
  const oauthParameters: Record<string, string> = {
    oauth_consumer_key: input.consumerKey,
    oauth_nonce: nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: timestamp,
    oauth_token: input.token,
    oauth_version: "1.0",
  };

  const signatureBaseString = [
    input.method,
    percentEncode(input.url),
    percentEncode(
      normalizeParameters({
        ...input.requestParameters,
        ...oauthParameters,
      }),
    ),
  ].join("&");

  const signature = createHmac(
    "sha1",
    buildSigningKey(input.consumerSecret, input.tokenSecret),
  )
    .update(signatureBaseString)
    .digest("base64");

  const headerParameters = {
    ...oauthParameters,
    oauth_signature: signature,
  };

  const headerValue = Object.entries(headerParameters)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${percentEncode(key)}="${percentEncode(value)}"`)
    .join(", ");

  return `OAuth ${headerValue}`;
}
