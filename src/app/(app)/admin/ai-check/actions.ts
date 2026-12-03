"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, validationFailure } from "@/lib/actionResult";
import { canUseDevTools, getAdminOrNull } from "@/lib/auth";
import { diagnoseGemini, type DiagnosticReport } from "@/lib/llm/diagnose";
import { diagnoseGroq } from "@/lib/llm/diagnoseGroq";
import { diagnoseOpenRouter } from "@/lib/llm/diagnoseOpenRouter";
import { LLM_PROVIDERS, getSelectedLlmProvider, type LlmProvider } from "@/lib/llm/providerSettings";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionResult } from "@/lib/types";

export async function runAiCheck(): Promise<DiagnosticReport | null> {
  if (!(await canUseDevTools())) return null;
  const provider = await getSelectedLlmProvider();
  if (provider === "openrouter") return diagnoseOpenRouter();
  if (provider === "groq") return diagnoseGroq();
  return diagnoseGemini();
}

export async function getSelectedProvider(): Promise<LlmProvider | null> {
  if (!(await getAdminOrNull()) && process.env.NODE_ENV !== "development") return null;
  return getSelectedLlmProvider();
}

const providerSchema = z.object({ provider: z.enum(LLM_PROVIDERS) });

export async function setLlmProvider(
  _previous: ActionResult<LlmProvider> | null,
  formData: FormData,
): Promise<ActionResult<LlmProvider>> {
  const admin = await getAdminOrNull();
  if (!admin) return fail("UNAUTHENTICATED", "Only admins can change the AI provider.");

  const parsed = providerSchema.safeParse({ provider: formData.get("provider") });
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = createAdminClient();
  const { error } = await supabase
    .from("app_settings")
    .update({ llm_provider: parsed.data.provider, updated_by: admin.id })
    .eq("id", 1);
  if (error) return fail("INTERNAL_ERROR", "The AI provider could not be changed.");

  revalidatePath("/admin/ai-check");
  return ok(parsed.data.provider);
}
