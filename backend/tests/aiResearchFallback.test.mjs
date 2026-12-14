import assert from "node:assert/strict";
import { test } from "node:test";

test("tutor mode keeps its configured provider fallback chain", async () => {
  const env = {
    AI_PROVIDER: process.env.AI_PROVIDER,
    AI_FALLBACK_PROVIDERS: process.env.AI_FALLBACK_PROVIDERS,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENAI_MODEL: process.env.OPENAI_MODEL,
    GROK_API_KEY: process.env.GROK_API_KEY,
    GROK_MODEL: process.env.GROK_MODEL,
  };
  const originalFetch = globalThis.fetch;
  const requests = [];

  process.env.AI_PROVIDER = "openai";
  process.env.AI_FALLBACK_PROVIDERS = "grok";
  process.env.OPENAI_API_KEY = "openai-test";
  process.env.OPENAI_MODEL = "openai-test-model";
  process.env.GROK_API_KEY = "xai-test";
  process.env.GROK_MODEL = "grok-test-model";

  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, body: JSON.parse(init.body) });
    if (url.includes("api.openai.com")) {
      return new Response(JSON.stringify({ error: { message: "model overloaded" } }), {
        status: 503,
        headers: { "content-type": "application/json" },
      });
    }

    return new Response([
      `data: ${JSON.stringify({ choices: [{ delta: { content: "A clear tutor explanation." }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`,
      "data: [DONE]\n\n",
    ].join(""), { headers: { "content-type": "text/event-stream" } });
  };

  try {
    const { chatWithStudyMaterialStream } = await import("../dist/services/ai.service.js");
    const events = [];
    for await (const event of chatWithStudyMaterialStream({
      question: "Compare two approaches to learning.",
      history: [],
      mode: "tutor",
    })) {
      events.push(event);
    }

    assert.equal(requests.length, 2);
    assert.ok(requests[0].url.includes("api.openai.com"));
    assert.ok(requests[1].url.includes("api.x.ai"));
    assert.match(requests[1].body.messages[1].content, /friendly study coach/i);
    assert.doesNotMatch(requests[1].body.messages[1].content, /Research brief/i);
    assert.doesNotMatch(JSON.stringify(requests[1].body), /googleSearch|grounding/);
    assert.deepEqual(events.at(-1), { type: "completion", complete: true });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
