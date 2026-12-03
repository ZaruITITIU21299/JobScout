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
import { AGGREGATOR_VERSION, aggregate, llmDecision, type BlacklistHit, type LlmSignal } from "@/lib/scam/aggregator";
import { evaluateRules, type RuleEngineResult } from "@/lib/scam/engine";
import { scamAnalysisSchema, type ScamAnalysis } from "@/lib/scam/llmSchema";
import { RULE_SET } from "@/lib/scam/ruleConfig";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";

export type ScamCheckRequest = "done" | "started" | "in_progress" | "ready" | "not_found" | "unavailable";

type Posting = { id: string; title: string; jdText: string; companyId: string | null; sourceUrl: string | null };

function message(error: unknown) {
  return error instanceof Error ? error.message : "unknown";
}

async function loadPostingForCard(admin: AdminClient, cardId: string, userId: string): Promise<Posting | null> {
  const { data } = await admin
    .from("job_cards")
    .select("job_postings!inner(id, title, jd_text, company_id, source_url)")
    .eq("id", cardId)
    .eq("user_id", userId)
    .maybeSingle();
  const row = z
    .object({
      job_postings: z.object({
        id: z.uuid(),
        title: z.string(),
        jd_text: z.string(),
        company_id: z.uuid().nullable(),
        source_url: z.string().nullable(),
      }),
    })
    .safeParse(data);
  if (!row.success) return null;
  const p = row.data.job_postings;
  return { id: p.id, title: p.title, jdText: p.jd_text, companyId: p.company_id, sourceUrl: p.source_url };
}

/** The host and every parent domain, so a blacklisted "example.com" also covers "jobs.example.com". */
function domainCandidates(sourceUrl: string | null): string[] {
  if (!sourceUrl) return [];
  try {
    const labels = new URL(sourceUrl).hostname.toLowerCase().replace(/^www\./, "").split(".");
    return labels.slice(0, -1).map((_, i) => labels.slice(i).join("."));
  } catch {
    return [];
  }
}

const blacklistRowSchema = z.object({ entry_type: z.enum(["company", "job_posting", "domain"]), reason: z.string() });

/** Active blacklist entries that match the posting, its company, or its website (FR-4.7). */
async function findBlacklistHits(admin: AdminClient, posting: Posting): Promise<BlacklistHit[]> {
  const filters = [`job_posting_id.eq.${posting.id}`];
  if (posting.companyId) filters.push(`company_id.eq.${posting.companyId}`);
  const domains = domainCandidates(posting.sourceUrl);
  if (domains.length > 0) filters.push(`domain.in.(${domains.map((d) => `"${d}"`).join(",")})`);

  const { data, error } = await admin
    .from("blacklist_entries")
    .select("entry_type, reason")
    .is("removed_at", null)
    .or(filters.join(","));
  if (error) throw new Error(`blacklist lookup failed (${error.code})`);
  return z
    .array(blacklistRowSchema)
    .parse(data)
    .map((row) => ({ entryType: row.entry_type, reason: row.reason }));
}

/** A previous successful LLM result for the same posting, prompt and model (cache: one request per JD). */
async function findCachedAnalysis(admin: AdminClient, postingId: string, model: string): Promise<ScamAnalysis | null> {
  const { data } = await admin
    .from("scam_assessments")
    .select("llm_result")
    .eq("job_posting_id", postingId)
    .eq("llm_status", "succeeded")
    .eq("llm_prompt_version", PROMPTS.scamAnalysis)
    .eq("llm_model", model)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const parsed = z.object({ llm_result: scamAnalysisSchema }).safeParse(data);
  return parsed.success ? parsed.data.llm_result : null;
}

const latestRowSchema = z.object({
  id: z.uuid(),
  rule_set_version: z.string(),
  aggregator_version: z.string(),
  llm_invoked: z.boolean(),
  llm_status: z.string().nullable(),
  completed_at: z.string().nullable(),
  created_at: z.string(),
});

/** Whether the newest assessment can be reused instead of running a new check. */
async function currentAssessmentState(admin: AdminClient, postingId: string): Promise<"ready" | "in_progress" | null> {
  const { data } = await admin
    .from("scam_assessments")
    .select("id, rule_set_version, aggregator_version, llm_invoked, llm_status, completed_at, created_at")
    .eq("job_posting_id", postingId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const latest = latestRowSchema.safeParse(data);
  if (!latest.success) return null;
  const row = latest.data;
  if (row.rule_set_version !== RULE_SET.version || row.aggregator_version !== AGGREGATOR_VERSION) return null;
  if (!row.completed_at) {
    return Date.now() - Date.parse(row.created_at) < EXTRACTION_STALE_MS ? "in_progress" : null;
  }
  // A finished check whose LLM part failed may be retried; anything else is final for these versions.
  return row.llm_invoked && row.llm_status !== "succeeded" ? null : "ready";
}

function assessmentRow(posting: Posting, rules: RuleEngineResult, reason: string, invoked: boolean) {
  return {
    job_posting_id: posting.id,
    rule_set_version: rules.ruleSetVersion,
    rule_hits: rules.hits,
    rule_outcome: rules.outcome,
    rule_score: rules.score,
    llm_invoked: invoked,
    llm_invocation_reason: reason,
    aggregator_version: AGGREGATOR_VERSION,
  };
}

function finalFields(posting: Posting, rules: RuleEngineResult, llm: LlmSignal, blacklist: BlacklistHit[]) {
  const result = aggregate({ jdText: posting.jdText, rules, llm, blacklist });
  logger.info("scam.aggregated", {
    postingId: posting.id,
    ruleSetVersion: rules.ruleSetVersion,
    rulesFired: rules.hits.map((h) => h.ruleId).join(","),
    ruleScore: rules.score,
    ruleOutcome: rules.outcome,
    llmStatus: llm.status,
    llmProbability: result.llmProbability,
    blacklistHits: blacklist.length,
    verdict: result.verdict,
    aggregatorVersion: AGGREGATOR_VERSION,
  });
  return { verdict: result.verdict, evidence: result.evidence, completed_at: new Date().toISOString() };
}

async function runLlmPart(
  admin: AdminClient,
  client: LlmClient,
  assessmentId: string,
  posting: Posting,
  rules: RuleEngineResult,
  userId: string,
) {
  const finish = (fields: Record<string, unknown>) =>
    admin.from("scam_assessments").update(fields).eq("id", assessmentId).is("completed_at", null);
  const fail = (errorCode: string, status: "failed" | "timeout" = "failed") =>
    finish({
      llm_status: status,
      llm_error_code: errorCode,
      ...finalFields(posting, rules, { status: "failed", errorCode }, []),
    });

  try {
    const result = await generateStructured({
      client,
      schema: scamAnalysisSchema,
      system: await loadPrompt(PROMPTS.scamAnalysis),
      user: wrapUntrusted("JOB_DESCRIPTION", posting.jdText),
    });

    await logLlmCall(admin, {
      purpose: "scam_analysis",
      userId,
      jobPostingId: posting.id,
      model: client.model,
      promptVersion: PROMPTS.scamAnalysis,
      meta: result.meta,
      errorType: result.ok ? null : result.errorType,
    });

    if (!result.ok) {
      await fail(result.errorType, result.errorType === "timeout" ? "timeout" : "failed");
      return;
    }

    const saved = await finish({
      llm_status: "succeeded",
      llm_result: result.value,
      ...finalFields(posting, rules, { status: "succeeded", analysis: result.value }, []),
    });
    if (saved.error) throw new Error(`assessment save failed (${saved.error.code})`);
  } catch (error) {
    logger.error("scam.llm_crashed", { assessmentId, message: message(error) });
    await fail("internal");
  }
}

/**
 * Evaluates rules and blacklist and stores a new assessment. With a user, an inconclusive result starts the LLM
 * part (counted against that user's budget); without one (admin-triggered re-check) no LLM call is made and a
 * cached AI result is reused if there is one.
 */
async function runCheck(admin: AdminClient, posting: Posting, userId: string | null): Promise<"done" | "started"> {
  const rules = evaluateRules({ title: posting.title, jdText: posting.jdText });
  const blacklist = await findBlacklistHits(admin, posting);
  const decision = llmDecision(rules, blacklist.length > 0);
  logger.info("scam.rules_evaluated", {
    postingId: posting.id,
    ruleSetVersion: rules.ruleSetVersion,
    rulesFired: rules.hits.map((h) => h.ruleId).join(","),
    ruleScore: rules.score,
    invokeLlm: decision.invoke,
  });

  if (!decision.invoke) {
    const { error } = await admin.from("scam_assessments").insert({
      ...assessmentRow(posting, rules, decision.reason, false),
      ...finalFields(posting, rules, { status: "not_invoked" }, blacklist),
    });
    if (error) throw new Error(`assessment insert failed (${error.code})`);
    return "done";
  }

  let client: LlmClient | null = null;
  try {
    client = await getLlmClient();
  } catch (error) {
    logger.error("scam.llm_not_configured", { message: message(error) });
  }

  // Final rows for cases where no LLM call is made now: cached result, not configured, or daily limit reached.
  const finishWithoutCall = async (llm: LlmSignal, reason: string) => {
    const llmFields =
      llm.status === "succeeded"
        ? { llm_status: "succeeded", llm_result: llm.analysis, llm_model: client?.model, llm_prompt_version: PROMPTS.scamAnalysis }
        : { llm_status: "failed", llm_error_code: llm.status === "failed" ? llm.errorCode : "internal" };
    const { error } = await admin.from("scam_assessments").insert({
      ...assessmentRow(posting, rules, reason, true),
      ...llmFields,
      ...finalFields(posting, rules, llm, blacklist),
    });
    if (error) throw new Error(`assessment insert failed (${error.code})`);
    return "done" as const;
  };

  if (!client) return finishWithoutCall({ status: "failed", errorCode: "not_configured" }, decision.reason);

  const cached = await findCachedAnalysis(admin, posting.id, client.model);
  if (cached) {
    return finishWithoutCall({ status: "succeeded", analysis: cached }, `${decision.reason}; reused cached AI result`);
  }
  if (!userId) {
    return finishWithoutCall({ status: "failed", errorCode: "deferred" }, `${decision.reason}; re-checked after a blacklist change`);
  }
  if (!(await hasLlmBudget(admin, userId))) {
    return finishWithoutCall({ status: "failed", errorCode: "rate_limited" }, decision.reason);
  }

  const inserted = await admin
    .from("scam_assessments")
    .insert({
      ...assessmentRow(posting, rules, decision.reason, true),
      llm_model: client.model,
      llm_prompt_version: PROMPTS.scamAnalysis,
      verdict: "unknown",
      evidence: aggregate({ jdText: posting.jdText, rules, llm: { status: "pending" }, blacklist }).evidence,
    })
    .select("id")
    .single();
  if (inserted.error) throw new Error(`assessment insert failed (${inserted.error.code})`);
  const assessmentId = z.object({ id: z.uuid() }).parse(inserted.data).id;

  const llmClient = client;
  const llmUserId = userId;
  after(() => runLlmPart(admin, llmClient, assessmentId, posting, rules, llmUserId));
  return "started";
}

/**
 * Runs the scam check for the posting behind one of the user's cards (module 4).
 * Rules (and the blacklist) are evaluated and stored right away; if the rules are inconclusive, the LLM part
 * runs after the response (Next.js `after`). Assessments are shared by every user tracking the same posting.
 */
export async function requestScamCheck(cardId: string, userId: string): Promise<ScamCheckRequest> {
  let admin: AdminClient;
  try {
    admin = createAdminClient();
  } catch (error) {
    logger.error("scam.not_configured", { message: message(error) });
    return "unavailable";
  }

  try {
    const posting = await loadPostingForCard(admin, cardId, userId);
    if (!posting) return "not_found";

    const existing = await currentAssessmentState(admin, posting.id);
    if (existing) return existing;

    return await runCheck(admin, posting, userId);
  } catch (error) {
    logger.error("scam.request_failed", { cardId, message: message(error) });
    return "unavailable";
  }
}

const postingRowSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  jd_text: z.string(),
  company_id: z.uuid().nullable(),
  source_url: z.string().nullable(),
});

export type BlacklistTarget =
  | { entryType: "job_posting"; jobPostingId: string }
  | { entryType: "company"; companyId: string }
  | { entryType: "domain"; domain: string };

/** Postings a blacklist entry applies to (FR-4.7). */
async function postingsForEntry(admin: AdminClient, target: BlacklistTarget): Promise<Posting[]> {
  const columns = "id, title, jd_text, company_id, source_url";
  const query = admin.from("job_postings").select(columns).limit(500);
  const { data, error } =
    target.entryType === "job_posting"
      ? await query.eq("id", target.jobPostingId)
      : target.entryType === "company"
        ? await query.eq("company_id", target.companyId)
        : await query.ilike("source_url", `%${target.domain}%`);
  if (error) throw new Error(`postings read failed (${error.code})`);
  return z
    .array(postingRowSchema)
    .parse(data)
    .filter((p) => target.entryType !== "domain" || domainCandidates(p.source_url).includes(target.domain))
    .map((p) => ({ id: p.id, title: p.title, jdText: p.jd_text, companyId: p.company_id, sourceUrl: p.source_url }));
}

/**
 * After an admin adds or removes a blacklist entry, stores a fresh assessment for every affected posting so the
 * change shows up immediately. Returns the number of postings re-checked.
 */
export async function recheckAfterBlacklistChange(target: BlacklistTarget): Promise<number> {
  try {
    const admin = createAdminClient();
    const postings = await postingsForEntry(admin, target);
    for (const posting of postings) await runCheck(admin, posting, null);
    logger.info("scam.blacklist_recheck", { entryType: target.entryType, postings: postings.length });
    return postings.length;
  } catch (error) {
    logger.error("scam.blacklist_recheck_failed", { entryType: target.entryType, message: message(error) });
    return 0;
  }
}
