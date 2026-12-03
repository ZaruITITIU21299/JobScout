import "server-only";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";

export const LLM_PROVIDERS = ["openrouter", "groq", "gemini"] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];

const settingSchema = z.object({ provider: z.enum(LLM_PROVIDERS) });

/** Reads the provider selected by an administrator. The setting is not exposed to user code. */
export async function getSelectedLlmProvider(): Promise<LlmProvider> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("app_settings")
    .select("llm_provider")
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) return "openrouter";
  const parsed = settingSchema.safeParse({ provider: data.llm_provider });
  return parsed.success ? parsed.data.provider : "openrouter";
}
