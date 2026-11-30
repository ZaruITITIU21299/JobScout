import "server-only";
import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { LlmError, type LlmClient, type LlmRequest, type LlmResponse } from "@/lib/llm/types";

type GeminiOptions = { apiKey: string; model: string; thinkingLevel?: string };

const THINKING_LEVELS: Record<string, ThinkingLevel> = {
  minimal: ThinkingLevel.MINIMAL,
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};

function toLlmError(error: unknown, signal: AbortSignal): LlmError {
  if (signal.aborted) return new LlmError("timeout", "The model did not answer in time.");
  if (error instanceof ApiError) {
    if (error.status === 429) return new LlmError("rate_limited", "The model provider is rate limiting requests.");
    if (error.status >= 500) return new LlmError("upstream", `The model provider failed (${error.status}).`);
    return new LlmError("bad_request", `The model provider rejected the request (${error.status}).`);
  }
  return new LlmError("upstream", "The model provider could not be reached.");
}

export function createGeminiClient({ apiKey, model, thinkingLevel }: GeminiOptions): LlmClient {
  const ai = new GoogleGenAI({ apiKey });
  const level = thinkingLevel ? THINKING_LEVELS[thinkingLevel.toLowerCase()] : undefined;

  return {
    model,
    async complete({ system, user, jsonSchema, signal }: LlmRequest): Promise<LlmResponse> {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: user,
          config: {
            systemInstruction: system,
            temperature: 0,
            responseMimeType: "application/json",
            responseJsonSchema: jsonSchema,
            abortSignal: signal,
            ...(level ? { thinkingConfig: { thinkingLevel: level } } : {}),
          },
        });
        return {
          text: response.text ?? "",
          inputTokens: response.usageMetadata?.promptTokenCount ?? null,
          outputTokens: response.usageMetadata?.candidatesTokenCount ?? null,
        };
      } catch (error) {
        throw toLlmError(error, signal);
      }
    },
  };
}
