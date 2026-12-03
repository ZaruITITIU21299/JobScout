import { afterEach, describe, expect, it, vi } from "vitest";
import { createOpenRouterClient } from "@/lib/llm/openrouter";

afterEach(() => vi.unstubAllGlobals());

describe("createOpenRouterClient", () => {
  it("sends an OpenAI-compatible structured chat request", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({
        choices: [{ message: { content: '{"skills":[]}' } }],
        usage: { prompt_tokens: 12, completion_tokens: 4 },
      }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = createOpenRouterClient({
      apiKey: "test-key",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "google/test-model",
    });
    const result = await client.complete({
      system: "Return JSON",
      user: "<<<JOB_DESCRIPTION\nTest\nJOB_DESCRIPTION>>>",
      jsonSchema: { type: "object", properties: { skills: { type: "array" } } },
      signal: new AbortController().signal,
    });

    expect(result.text).toBe('{"skills":[]}');
    expect(result.inputTokens).toBe(12);
    expect(result.outputTokens).toBe(4);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(init.headers).toMatchObject({ Authorization: "Bearer test-key" });
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: "google/test-model",
      temperature: 0,
      response_format: { type: "json_schema", json_schema: { strict: true } },
    });
  });

  it("maps provider rate limits to a retryable LlmError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("rate limited", { status: 429 })));
    const client = createOpenRouterClient({ apiKey: "test-key", baseUrl: "https://openrouter.ai/api/v1", model: "test" });

    await expect(client.complete({
      system: "Return JSON",
      user: "text",
      jsonSchema: { type: "object" },
      signal: new AbortController().signal,
    })).rejects.toMatchObject({ kind: "rate_limited", transient: true });
  });
});
