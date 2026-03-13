import assert from "node:assert/strict";
import test from "node:test";

import { PlurkClient } from "../src/integrations/plurk/client.js";

test("PlurkClient signs profile requests with OAuth headers", async () => {
  const calls: Array<{ url: URL; init: RequestInit }> = [];
  const client = new PlurkClient({
    consumerKey: "app-key",
    consumerSecret: "app-secret",
    accessToken: "access-token",
    accessTokenSecret: "access-token-secret",
    fetchImplementation: async (input, init) => {
      calls.push({ url: new URL(String(input)), init: init ?? {} });
      return new Response(JSON.stringify({ id: 1, nick_name: "ops" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const profile = await client.getOwnProfile();
  assert.equal(profile.nickName, "ops");
  assert.equal(calls[0]?.url.pathname, "/APP/Profile/getOwnProfile");
  assert.match(String(calls[0]?.init.headers && (calls[0].init.headers as Record<string, string>).authorization), /^OAuth /);
});

test("PlurkClient falls back when mentioned filter is unavailable", async () => {
  let callCount = 0;
  const client = new PlurkClient({
    consumerKey: "app-key",
    consumerSecret: "app-secret",
    accessToken: "access-token",
    accessTokenSecret: "access-token-secret",
    fetchImplementation: async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(JSON.stringify({ error_text: "mentioned filter requires premium" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        });
      }

      return new Response(
        JSON.stringify({
          plurks: [
            {
              plurk_id: 10,
              owner_id: 2,
              content: "hello @ops",
              content_raw: "hello @ops",
            },
            {
              plurk_id: 11,
              owner_id: 3,
              content: "hello world",
              content_raw: "hello world",
            },
          ],
          plurk_users: {
            "2": { id: 2, nick_name: "alice" },
            "3": { id: 3, nick_name: "bob" },
          },
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    },
  });

  const mentions = await client.getMentionsContext("ops", 20);
  assert.equal(mentions.length, 1);
  assert.equal(mentions[0]?.plurkId, 10);
});
