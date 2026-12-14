import assert from "node:assert/strict";
import { test } from "node:test";

test("research emits only source links returned by Gemini grounding", async () => {
  const keys = ["AI_PROVIDER", "AI_FALLBACK_PROVIDERS", "GEMINI_API_KEY", "GEMINI_MODEL", "GEMINI_FALLBACK_MODELS"];
  const originalEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const requests = [];

  process.env.AI_PROVIDER = "gemini";
  process.env.AI_FALLBACK_PROVIDERS = "";
  process.env.GEMINI_API_KEY = "gemini-test";
  process.env.GEMINI_MODEL = "gemini-2.0-flash";
  process.env.GEMINI_FALLBACK_MODELS = "";

  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({
      candidates: [{
        content: { role: "model", parts: [{ text: "## Research brief\nA grounded summary." }] },
        finishReason: "STOP",
        groundingMetadata: {
          groundingChunks: [
            { web: { uri: "https://research.example.edu/article", title: "Verified article" } },
            { web: { uri: "javascript:alert(1)", title: "Invalid source" } },
            { web: { uri: "https://research.example.edu/article", title: "Duplicate article" } },
          ],
        },
      }],
      usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 24 },
    }), { headers: { "content-type": "application/json" } });
  };

  try {
    const { chatWithStudyMaterialStream } = await import("../dist/services/ai.service.js");
    const events = [];
    for await (const event of chatWithStudyMaterialStream({
      question: "Summarize current evidence about the topic.",
      history: [],
      mode: "research",
    })) events.push(event);

    assert.equal(requests.length, 1);
    assert.match(requests[0].url, /generativelanguage\.googleapis\.com/);
    assert.deepEqual(requests[0].body.tools, [{ googleSearch: {} }]);
    assert.ok(events.some((event) => event.type === "text" && event.text.includes("grounded summary")));
    const sources = events.find((event) => event.type === "sources");
    assert.equal(sources?.sources.length, 1);
    assert.equal(sources?.sources[0].url, "https://research.example.edu/article");
    assert.deepEqual(events.at(-1), { type: "completion", complete: true });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
