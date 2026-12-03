import "server-only";
import { after } from "next/server";
import { z } from "zod";
import { getLlmClient } from "@/lib/ai/llmClient";
import { hasLlmBudget, logLlmCall } from "@/lib/ai/usage";
import { EXTRACTION_STALE_MS } from "@/lib/config";
import { PROMPTS, loadPrompt } from "@/lib/llm/prompts";
import { generateStructured } from "@/lib/llm/structured";
import type { LlmClient } from "@/lib/llm/types";
import { wrapUntrusted } from "@/lib/llm/untrusted";
import { logger } from "@/lib/logger";
import { normalizeJdSkills } from "@/lib/skills/normalize";
import { jdAnalysisSchema } from "@/lib/skills/schemas";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";

export type JdExtractionRequest = "started" | "in_progress" | "ready" | "limit_reached" | "unavailable" | "not_found";

const activeRowSchema = z.object({ id: z.uuid(), status: z.enum(["pending", "succeeded"]), created_at: z.string() });

/**
 * Claims the extraction of one shared posting for the current prompt version and model (FR-3.1, NFR-9a).
 * The partial unique index allows only one pending/succeeded row per (posting, prompt, model), so the same JD
 * is never sent twice, even when several users save it at once. Failed rows are kept as history.
 */
async function claimExtraction(
  admin: AdminClient,
  jobPostingId: string,
  userId: string,
  model: string,
): Promise<{ status: Exclude<JdExtractionRequest, "started" | "not_found" | "unavailable"> } | { status: "started"; id: string }> {
  const { data, error } = await admin
    .from("jd_skill_extractions")
    .select("id, status, created_at")
    .eq("job_posting_id", jobPostingId)
    .eq("prompt_version", PROMPTS.jdSkills)
    .eq("model", model)
    .in("status", ["pending", "succeeded"])
    .maybeSingle();
  if (error) throw new Error(`extraction lookup failed (${error.code})`);

  const active = data ? activeRowSchema.parse(data) : null;
  if (active?.status === "succeeded") return { status: "ready" };
  if (active) {
    if (Date.now() - Date.parse(active.created_at) < EXTRACTION_STALE_MS) return { status: "in_progress" };
    await admin
      .from("jd_skill_extractions")
      .update({ status: "failed", error_code: "stale", completed_at: new Date().toISOString() })
      .eq("id", active.id)
      .eq("status", "pending");
  }

  if (!(await hasLlmBudget(admin, userId))) {
    await admin.from("jd_skill_extractions").insert({
      job_posting_id: jobPostingId,
      status: "failed",
      model,
      prompt_version: PROMPTS.jdSkills,
      error_code: "rate_limited",
      completed_at: new Date().toISOString(),
    });
    return { status: "limit_reached" };
  }

  const inserted = await admin
    .from("jd_skill_extractions")
    .insert({ job_posting_id: jobPostingId, status: "pending", model, prompt_version: PROMPTS.jdSkills })
    .select("id")
    .single();
  if (inserted.error) {
    // 23505: another request claimed it between our lookup and insert.
    if (inserted.error.code === "23505") return { status: "in_progress" };
    throw new Error(`extraction claim failed (${inserted.error.code})`);
  }
  return { status: "started", id: z.object({ id: z.uuid() }).parse(inserted.data).id };
}

async function runExtraction(
  admin: AdminClient,
  client: LlmClient,
  extractionId: string,
  jobPostingId: string,
  userId: string,
): Promise<void> {
  const fail = (errorCode: string) =>
    admin
      .from("jd_skill_extractions")
      .update({ status: "failed", error_code: errorCode, completed_at: new Date().toISOString() })
      .eq("id", extractionId)
      .eq("status", "pending");

  try {
    const { data, error } = await admin.from("job_postings").select("jd_text").eq("id", jobPostingId).single();
    if (error) throw new Error(`posting read failed (${error.code})`);
    const { jd_text: jdText } = z.object({ jd_text: z.string() }).parse(data);

    const result = await generateStructured({
      client,
      schema: jdAnalysisSchema,
      system: await loadPrompt(PROMPTS.jdSkills),
      user: wrapUntrusted("JOB_DESCRIPTION", jdText),
    });

    await logLlmCall(admin, {
      purpose: "skill_extraction",
      userId,
      jobPostingId,
      model: client.model,
      promptVersion: PROMPTS.jdSkills,
      meta: result.meta,
      errorType: result.ok ? null : result.errorType,
    });

    if (!result.ok) {
      await fail(result.errorType);
      return;
    }

    const skills = {
      skills: normalizeJdSkills(result.value.skills),
      language: result.value.language,
      summary: result.value.summary.map((point) => point.trim()),
      job_type: result.value.job_type,
    };
    const saved = await admin
      .from("jd_skill_extractions")
      .update({ status: "succeeded", skills, completed_at: new Date().toISOString() })
      .eq("id", extractionId)
      .eq("status", "pending");
    if (saved.error) throw new Error(`extraction save failed (${saved.error.code})`);
  } catch (error) {
    logger.error("jd_skills.extraction_crashed", { extractionId, message: error instanceof Error ? error.message : "unknown" });
    await fail("internal");
  }
}

/**
 * Starts skill extraction for the posting behind one of the user's cards. Returns at once; the LLM call runs
 * after the response is sent (Next.js `after`), so saving a card never waits for or fails because of the LLM (NFR-8).
 */
export async function requestJdSkillExtraction(cardId: string, userId: string): Promise<JdExtractionRequest> {
  let admin: AdminClient;
  let client: LlmClient;
  try {
    admin = createAdminClient();
    client = await getLlmClient();
  } catch (error) {
    logger.error("jd_skills.not_configured", { message: error instanceof Error ? error.message : "unknown" });
    return "unavailable";
  }

  try {
    const { data } = await admin
      .from("job_cards")
      .select("job_posting_id")
      .eq("id", cardId)
      .eq("user_id", userId)
      .maybeSingle();
    const card = z.object({ job_posting_id: z.uuid() }).safeParse(data);
    if (!card.success) return "not_found";
    const jobPostingId = card.data.job_posting_id;

    const claim = await claimExtraction(admin, jobPostingId, userId, client.model);
    if (claim.status !== "started") return claim.status;

    after(() => runExtraction(admin, client, claim.id, jobPostingId, userId));
    return "started";
  } catch (error) {
    logger.error("jd_skills.request_failed", { cardId, message: error instanceof Error ? error.message : "unknown" });
    return "unavailable";
  }
}
