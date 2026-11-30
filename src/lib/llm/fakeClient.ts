import { LlmError, type LlmClient, type LlmErrorKind, type LlmRequest, type LlmResponse } from "@/lib/llm/types";

/** One scripted answer: raw text the "model" returns, an error it throws, or a call that never answers. */
export type FakeStep = { text: string } | { error: LlmErrorKind } | { hang: true };

/**
 * Deterministic LlmClient for tests (30-testing.mdc: never call the real LLM in automated tests).
 * Plays the scripted steps in order and records every request it received.
 */
export function createFakeLlmClient(steps: FakeStep[], model = "fake-model") {
  const requests: LlmRequest[] = [];
  let index = 0;

  const client: LlmClient = {
    model,
    async complete(request: LlmRequest): Promise<LlmResponse> {
      requests.push(request);
      const step = steps[index++];
      if (!step) throw new Error("FakeLlmClient: no scripted step left");
      if ("error" in step) throw new LlmError(step.error, `fake ${step.error}`);
      if ("hang" in step) {
        return new Promise((_resolve, reject) => {
          request.signal.addEventListener("abort", () => reject(new Error("aborted")));
        });
      }
      return { text: step.text, inputTokens: 10, outputTokens: 5 };
    },
  };

  return { client, requests };
}
