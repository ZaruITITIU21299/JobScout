"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { fail, fromDatabaseError, ok, UNAUTHENTICATED, validationFailure } from "@/lib/actionResult";
import { requestJdSkillExtraction, type JdExtractionRequest } from "@/lib/ai/jdSkills";
import { requestScamCheck, type ScamCheckRequest } from "@/lib/ai/scamCheck";
import { getUserOrNull } from "@/lib/auth";
import { submitFlag, type FlagOutcome } from "@/lib/community/flags";
import { flagFormSchema } from "@/lib/community/schemas";
import { FLAG_RATE_PER_DAY, FLAG_RATE_PER_HOUR } from "@/lib/config";
import { fetchJobPosting, type FetchJobFailure } from "@/lib/jobs/fetchJobPosting";
import {
  createJobCardSchema,
  httpUrlSchema,
  moveJobCardSchema,
  runSkillGapSchema,
  updateJobCardSchema,
} from "@/lib/jobs/schemas";
import { logger } from "@/lib/logger";
import { runSkillGapAnalysis, type SkillGapOutcome } from "@/lib/skills/analysis";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult, JobPrefill, Stage } from "@/lib/types";

const FETCH_FAILURE_MESSAGES: Record<FetchJobFailure, string> = {
  INVALID_URL: "This link is not valid.",
  BLOCKED_HOST: "This link points to an address JobScout is not allowed to open.",
  UNREACHABLE: "The page could not be opened. The site may block automated access.",
  NOT_HTML: "The link does not lead to a web page.",
  TOO_LARGE: "The page is too large to read.",
  TIMEOUT: "The page took too long to respond.",
};

/** Best-effort prefill from a JD link (FR-2.2). The user always reviews the result before saving. */
export async function fetchJobFromLink(rawUrl: string): Promise<ActionResult<JobPrefill>> {
  if (!(await getUserOrNull())) return { error: UNAUTHENTICATED };

  const parsed = httpUrlSchema.safeParse(rawUrl.trim());
  if (!parsed.success) return validationFailure(parsed.error);

  const result = await fetchJobPosting(parsed.data);
  if (!result.ok) {
    logger.info("jobs.link_fetch_failed", { reason: result.reason });
    return fail("UPSTREAM_ERROR", `${FETCH_FAILURE_MESSAGES[result.reason]} Please paste the job description manually.`);
  }

  return ok({ ...result.job, sourceUrl: result.finalUrl });
}

export async function createJobCard(
  _prev: ActionResult<null> | null,
  formData: FormData,
): Promise<ActionResult<null>> {
  const user = await getUserOrNull();
  if (!user) return { error: UNAUTHENTICATED };

  const parsed = createJobCardSchema.safeParse({
    companyName: formData.get("companyName"),
    position: formData.get("position"),
    appliedAt: formData.get("appliedAt"),
    jdText: formData.get("jdText"),
    sourceUrl: formData.get("sourceUrl") ?? "",
  });
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_job_card", {
    p_company_name: parsed.data.companyName,
    p_position: parsed.data.position,
    p_jd_text: parsed.data.jdText,
    p_applied_at: parsed.data.appliedAt,
    p_source_url: parsed.data.sourceUrl || null,
  });

  if (error) {
    logger.warn("jobs.create_failed", { code: error.code });
    return { error: fromDatabaseError(error, "This job description is already on your board.") };
  }

  // FR-3.1 and module 4: skill extraction and the scam check start on save. Neither can block or fail
  // card creation (NFR-8): both catch their own errors and run the LLM part after the response.
  const cardId = z.uuid().safeParse(data);
  if (cardId.success) {
    await Promise.all([requestJdSkillExtraction(cardId.data, user.id), requestScamCheck(cardId.data, user.id)]);
  }

  revalidatePath("/board", "page");
  revalidatePath("/dashboard", "page");
  redirect("/board");
}

const JD_EXTRACTION_MESSAGES: Record<JdExtractionRequest, ActionResult<string>> = {
  started: ok("Skill extraction started."),
  in_progress: ok("Skill extraction is already running."),
  ready: ok("Skills are already extracted."),
  limit_reached: fail("RATE_LIMITED", "You reached today's AI analysis limit. Please try again later."),
  unavailable: fail("UPSTREAM_ERROR", "AI analysis is unavailable right now. Please try again later."),
  not_found: fail("NOT_FOUND", "This job card no longer exists."),
};

/** Retry after a failed or stuck extraction (NFR-8a). */
export async function retryJdSkillExtraction(cardId: string): Promise<ActionResult<string>> {
  const user = await getUserOrNull();
  if (!user) return { error: UNAUTHENTICATED };

  const id = z.uuid().safeParse(cardId);
  if (!id.success) return fail("VALIDATION_ERROR", "This job card is not valid.");

  const result = await requestJdSkillExtraction(id.data, user.id);
  revalidatePath(`/jobs/${id.data}`);
  return JD_EXTRACTION_MESSAGES[result];
}

const SCAM_CHECK_MESSAGES: Record<ScamCheckRequest, ActionResult<string>> = {
  done: ok("Scam check finished."),
  started: ok("Scam check started. The AI part takes a few seconds."),
  in_progress: ok("The scam check is already running."),
  ready: ok("This job is already checked with the current rules."),
  not_found: fail("NOT_FOUND", "This job card no longer exists."),
  unavailable: fail("UPSTREAM_ERROR", "The scam check is unavailable right now. Please try again later."),
};

/** Runs the scam check for older cards, re-checks after a rule-set update, or retries a failed AI part. */
export async function runScamCheck(cardId: string): Promise<ActionResult<string>> {
  const user = await getUserOrNull();
  if (!user) return { error: UNAUTHENTICATED };

  const id = z.uuid().safeParse(cardId);
  if (!id.success) return fail("VALIDATION_ERROR", "This job card is not valid.");

  const result = await requestScamCheck(id.data, user.id);
  revalidatePath(`/jobs/${id.data}`);
  revalidatePath("/board");
  revalidatePath("/dashboard");
  return SCAM_CHECK_MESSAGES[result];
}

const FLAG_MESSAGES: Record<FlagOutcome, ActionResult<string>> = {
  counted: ok("Thank you. Your report was added."),
  held_for_review: ok("Thank you. Your report was received and will count after an admin reviews it."),
  duplicate: fail("CONFLICT", "You have already reported this."),
  rate_limited_hour: fail("RATE_LIMITED", `You can send at most ${FLAG_RATE_PER_HOUR} reports per hour. Please try later.`),
  rate_limited_day: fail("RATE_LIMITED", `You can send at most ${FLAG_RATE_PER_DAY} reports per day. Please try tomorrow.`),
  not_found: fail("NOT_FOUND", "This job or company can no longer be reported from this card."),
  unavailable: fail("INTERNAL_ERROR", "Your report could not be saved. Please try again."),
};

/** Flags the job posting or company behind one of the user's cards (UC-08). */
export async function reportJob(_prev: ActionResult<string> | null, formData: FormData): Promise<ActionResult<string>> {
  const user = await getUserOrNull();
  if (!user) return { error: UNAUTHENTICATED };

  const parsed = flagFormSchema.safeParse({
    cardId: formData.get("cardId"),
    targetType: formData.get("targetType"),
    reason: formData.get("reason"),
    comment: formData.get("comment") ?? "",
  });
  if (!parsed.success) return validationFailure(parsed.error);

  const outcome = await submitFlag(parsed.data, user.id);
  if (outcome === "counted" || outcome === "held_for_review") {
    revalidatePath(`/jobs/${parsed.data.cardId}`);
    revalidatePath("/board");
  }
  return FLAG_MESSAGES[outcome];
}

const SKILL_GAP_MESSAGES: Record<Exclude<SkillGapOutcome, "saved">, ActionResult<null>> = {
  not_found: fail("NOT_FOUND", "This job card or CV version no longer exists."),
  jd_skills_missing: fail("VALIDATION_ERROR", "This job has no extracted skills yet, so it cannot be compared."),
  cv_skills_missing: fail("VALIDATION_ERROR", "This CV version has no extracted skills yet. Extract them on the CVs page."),
  error: fail("INTERNAL_ERROR", "The analysis could not be saved. Please try again."),
};

export async function runSkillGap(_prev: ActionResult<null> | null, formData: FormData): Promise<ActionResult<null>> {
  const user = await getUserOrNull();
  if (!user) return { error: UNAUTHENTICATED };

  const parsed = runSkillGapSchema.safeParse({
    cardId: formData.get("cardId"),
    versionId: formData.get("versionId"),
  });
  if (!parsed.success) return validationFailure(parsed.error);

  const outcome = await runSkillGapAnalysis(parsed.data.cardId, parsed.data.versionId, user.id);
  if (outcome !== "saved") return SKILL_GAP_MESSAGES[outcome];

  revalidatePath(`/jobs/${parsed.data.cardId}`);
  revalidatePath("/dashboard");
  return ok(null);
}

export async function moveJobCard(cardId: string, toStage: Stage, toIndex: number): Promise<ActionResult<null>> {
  if (!(await getUserOrNull())) return { error: UNAUTHENTICATED };

  const parsed = moveJobCardSchema.safeParse({ cardId, toStage, toIndex });
  if (!parsed.success) return fail("VALIDATION_ERROR", "This move is not valid.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("move_job_card", {
    p_card_id: parsed.data.cardId,
    p_to_stage: parsed.data.toStage,
    p_to_index: parsed.data.toIndex,
  });

  if (error) {
    logger.warn("jobs.move_failed", { code: error.code });
    return { error: fromDatabaseError(error) };
  }
  return ok(null);
}

export async function updateJobCard(
  _prev: ActionResult<null> | null,
  formData: FormData,
): Promise<ActionResult<null>> {
  if (!(await getUserOrNull())) return { error: UNAUTHENTICATED };

  const parsed = updateJobCardSchema.safeParse({
    id: formData.get("id"),
    companyName: formData.get("companyName"),
    position: formData.get("position"),
    appliedAt: formData.get("appliedAt"),
  });
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_cards")
    .update({
      company_name: parsed.data.companyName,
      position: parsed.data.position,
      applied_at: parsed.data.appliedAt,
    })
    .eq("id", parsed.data.id)
    .select("id");

  if (error) {
    logger.warn("jobs.update_failed", { code: error.code });
    return { error: fromDatabaseError(error) };
  }
  // RLS turns another user's card into "0 rows updated", which is reported as not found.
  if (data.length === 0) return fail("NOT_FOUND", "This job card no longer exists.");

  revalidatePath(`/jobs/${parsed.data.id}`);
  return ok(null);
}

export async function deleteJobCard(cardId: string): Promise<ActionResult<null>> {
  if (!(await getUserOrNull())) return { error: UNAUTHENTICATED };

  const id = z.uuid().safeParse(cardId);
  if (!id.success) return fail("VALIDATION_ERROR", "This job card is not valid.");

  const supabase = await createClient();
  const { data, error } = await supabase.from("job_cards").delete().eq("id", id.data).select("id");

  if (error) {
    logger.warn("jobs.delete_failed", { code: error.code });
    return { error: fromDatabaseError(error) };
  }
  if (data.length === 0) return fail("NOT_FOUND", "This job card no longer exists.");

  revalidatePath("/board");
  redirect("/board");
}
