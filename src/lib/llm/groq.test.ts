import { afterEach, describe, expect, it, vi } from "vitest";
import { createGroqClient } from "@/lib/llm/groq";

afterEach(() => vi.unstubAllGlobals());

describe("createGroqClient", () => {
  it("sends an OpenAI-compatible chat request", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({
        choices: [{ message: { content: '{"skills":[]}' } }],
        usage: { prompt_tokens: 11, completion_tokens: 3 },
      }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = createGroqClient({ apiKey: "test-key", model: "openai/gpt-oss-120b" });
    const result = await client.complete({
      system: "Return JSON",
      user: "test",
      jsonSchema: { type: "object", properties: { skills: { type: "array" } } },
      signal: new AbortController().signal,
    });

    expect(result.text).toBe('{"skills":[]}');
    expect(result.inputTokens).toBe(11);
    expect(result.outputTokens).toBe(3);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(init.headers).toMatchObject({ Authorization: "Bearer test-key" });
  });

  it("maps Groq rate limits to a retryable LlmError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("rate limited", { status: 429 })));
    const client = createGroqClient({ apiKey: "test-key", model: "openai/gpt-oss-120b" });

    await expect(client.complete({
      system: "Return JSON",
      user: "text",
      jsonSchema: { type: "object" },
      signal: new AbortController().signal,
    })).rejects.toMatchObject({ kind: "rate_limited", transient: true });
  });
});
