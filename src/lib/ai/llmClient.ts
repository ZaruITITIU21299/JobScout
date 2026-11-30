import "server-only";
import { createGeminiClient } from "@/lib/llm/gemini";
import type { LlmClient } from "@/lib/llm/types";
import { getGeminiSettings } from "@/lib/serverEnv";

/** The configured provider. Swapping providers means changing only this function (NFR-9). */
export function getLlmClient(): LlmClient {
  return createGeminiClient(getGeminiSettings());
}
