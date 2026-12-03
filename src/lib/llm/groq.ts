import "server-only";
import { z } from "zod";
import { LlmError, type LlmClient, type LlmRequest, type LlmResponse } from "@/lib/llm/types";

export type GroqOptions = { apiKey: string; model: string };

const groqResponseSchema = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.unknown().optional() }) }))
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number().nullish(),
      completion_tokens: z.number().nullish(),
    })
    .optional(),
});

function toLlmError(error: unknown, signal: AbortSignal): LlmError {
  if (signal.aborted) return new LlmError("timeout", "The model did not answer in time.");
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = Number(error.status);
    if (status === 429) return new LlmError("rate_limited", "The model provider is rate limiting requests.");
    if (status >= 500) return new LlmError("upstream", `The model provider failed (${status}).`);
    return new LlmError("bad_request", `The model provider rejected the request (${status}).`);
  }
  return new LlmError("upstream", "The model provider could not be reached.");
}

/** Groq OpenAI-compatible chat completions API. */
export function createGroqClient({ apiKey, model }: GroqOptions): LlmClient {
  return {
    model,
    async complete({ system, user, jsonSchema, signal }: LlmRequest): Promise<LlmResponse> {
      try {
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            temperature: 0,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
            response_format: {
              type: "json_schema",
              json_schema: {
                name: "jobscout_output",
                strict: true,
                schema: jsonSchema,
              },
            },
          }),
          signal,
        });

        if (!response.ok) {
          throw Object.assign(new Error(`Groq returned HTTP ${response.status}`), { status: response.status });
        }

        const parsed = groqResponseSchema.safeParse(await response.json());
        if (!parsed.success) throw new LlmError("bad_request", "Groq returned an unexpected response shape.");
        const content = parsed.data.choices[0]?.message.content;
        const text = typeof content === "string" ? content : JSON.stringify(content);
        return {
          text,
          inputTokens: parsed.data.usage?.prompt_tokens ?? null,
          outputTokens: parsed.data.usage?.completion_tokens ?? null,
        };
      } catch (error) {
        if (error instanceof LlmError) throw error;
        throw toLlmError(error, signal);
      }
    },
  };
}
