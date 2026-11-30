import "server-only";
import { LLM_DAILY_WARNING_THRESHOLD, LLM_USER_DAILY_LIMIT } from "@/lib/config";
import type { StructuredFailure, StructuredMeta } from "@/lib/llm/structured";
import { logger } from "@/lib/logger";
import type { AdminClient } from "@/lib/supabase/admin";

const DAY_MS = 24 * 60 * 60 * 1000;

type Purpose = "skill_extraction" | "cv_skill_extraction" | "scam_analysis";

/**
 * Per-user cap on LLM calls in a rolling 24 hours, counted from llm_call_logs (approved 2026-10-27;
 * Upstash may replace this later). Fails closed: if the count cannot be read, no call is made.
 */
export async function hasLlmBudget(admin: AdminClient, userId: string, now = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - DAY_MS).toISOString();
  const { count, error } = await admin
    .from("llm_call_logs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", since);
  if (error || count === null) {
    logger.error("llm.budget_check_failed", { code: error?.code });
    return false;
  }
  return count < LLM_USER_DAILY_LIMIT;
}

type LogInput = {
  purpose: Purpose;
  userId: string;
  jobPostingId?: string | null;
  model: string;
  promptVersion: string;
  meta: StructuredMeta;
  errorType: StructuredFailure | null;
};

/** Writes usage metadata only (never JD/CV text) and warns when the daily total nears the free tier (NFR-9a). */
export async function logLlmCall(admin: AdminClient, input: LogInput, now = new Date()): Promise<void> {
  const { error } = await admin.from("llm_call_logs").insert({
    purpose: input.purpose,
    user_id: input.userId,
    job_posting_id: input.jobPostingId ?? null,
    model: input.model,
    prompt_version: input.promptVersion,
    latency_ms: input.meta.latencyMs,
    input_tokens: input.meta.inputTokens,
    output_tokens: input.meta.outputTokens,
    schema_valid: input.meta.schemaValid,
    retry_count: input.meta.retryCount,
    error_type: input.errorType,
  });
  if (error) logger.error("llm.log_failed", { code: error.code, purpose: input.purpose });

  logger.info("llm.call", {
    purpose: input.purpose,
    model: input.model,
    promptVersion: input.promptVersion,
    latencyMs: input.meta.latencyMs,
    retryCount: input.meta.retryCount,
    schemaValid: input.meta.schemaValid,
    errorType: input.errorType,
  });

  const since = new Date(now.getTime() - DAY_MS).toISOString();
  const { count } = await admin
    .from("llm_call_logs")
    .select("id", { count: "exact", head: true })
    .gte("created_at", since);
  if (count !== null && count >= LLM_DAILY_WARNING_THRESHOLD) {
    logger.warn("llm.daily_volume_high", { callsLast24h: count, threshold: LLM_DAILY_WARNING_THRESHOLD });
  }
}
