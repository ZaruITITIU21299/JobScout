import "server-only";
import { createGeminiClient } from "@/lib/llm/gemini";
import { createGroqClient } from "@/lib/llm/groq";
import { createOpenRouterClient } from "@/lib/llm/openrouter";
import { getSelectedLlmProvider } from "@/lib/llm/providerSettings";
import type { LlmClient } from "@/lib/llm/types";
import { getGeminiSettings, getGroqSettings, getOpenRouterSettings } from "@/lib/serverEnv";

/** The configured provider. Every implementation uses the provider-neutral LlmClient interface. */
export async function getLlmClient(): Promise<LlmClient> {
  const provider = await getSelectedLlmProvider();
  if (provider === "openrouter") return createOpenRouterClient(getOpenRouterSettings());
  if (provider === "groq") return createGroqClient(getGroqSettings());
  return createGeminiClient(getGeminiSettings());
}
