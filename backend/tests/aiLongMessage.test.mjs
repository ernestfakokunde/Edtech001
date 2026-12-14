import assert from "node:assert/strict";
import { test } from "node:test";

test("the tutor prompt preserves the entire long first question", async () => {
  const keys = ["AI_PROVIDER", "AI_FALLBACK_PROVIDERS", "OPENAI_API_KEY", "OPENAI_MODEL"];
  const originalEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const requests = [];
  const longMessage = `Explain the complete derivation: ${"step-by-step detail ".repeat(180).trimEnd()}`;

  process.env.AI_PROVIDER = "openai";
  process.env.AI_FALLBACK_PROVIDERS = "";
  process.env.OPENAI_API_KEY = "openai-test";
  process.env.OPENAI_MODEL = "openai-test-model";

  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), body: JSON.parse(init.body) });
    return new Response([
      `data: ${JSON.stringify({ choices: [{ delta: { content: "Here is the explanation." }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`,
      "data: [DONE]\n\n",
    ].join(""), { headers: { "content-type": "text/event-stream" } });
  };

  try {
    const { chatWithStudyMaterialStream } = await import("../dist/services/ai.service.js");
    const events = [];
    for await (const event of chatWithStudyMaterialStream({ question: longMessage, history: [], mode: "tutor" })) events.push(event);

    assert.equal(requests.length, 1);
    const prompt = requests[0].body.messages[1].content;
    const sentQuestion = prompt.split("STUDENT QUESTION:\n").at(-1)?.trim();
    assert.equal(
      sentQuestion,
      longMessage,
      `Sent question length ${sentQuestion?.length}; expected ${longMessage.length}. Prefix: ${sentQuestion?.slice(0, 80)}`,
    );
    assert.deepEqual(events.at(-1), { type: "completion", complete: true });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
