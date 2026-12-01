import { cache } from "react";
import { z } from "zod";
import { EXTRACTION_STALE_MS } from "@/lib/config";
import { logger } from "@/lib/logger";
import { AGGREGATOR_VERSION, type Evidence, type Verdict } from "@/lib/scam/aggregator";
import { scamAnalysisSchema } from "@/lib/scam/llmSchema";
import { riskLabels } from "@/lib/scam/riskLabels";
import { RULE_SET, severitySchema } from "@/lib/scam/ruleConfig";
import { createClient } from "@/lib/supabase/server";
import type { ScamWarning } from "@/lib/types";

// Reads run as the user: RLS only returns assessments of postings on their own board.

export const evidenceSchema = z.object({
  source: z.enum(["rule", "llm", "community", "blacklist"]),
  ruleId: z.string().optional(),
  summary: z.string(),
  excerpt: z.string().optional(),
  severity: severitySchema,
  confidence: z.number().min(0).max(1).optional(),
});

/** Only used to pick between AI labels, so an unreadable stored result just falls back to the default label. */
const llmResultSchema = scamAnalysisSchema.nullable().catch(null);

export type ScamState =
  | { status: "none" }
  | {
      status: "pending" | "done";
      verdict: Verdict;
      evidence: Evidence[];
      /** Specific risks behind the verdict, strongest first, e.g. "Possible upfront fee". */
      labels: string[];
      llmInvoked: boolean;
      llmInvocationReason: string | null;
      /** Set when the AI part was needed but did not succeed. */
      llmErrorCode: string | null;
      llmModel: string | null;
      ruleSetVersion: string;
      aggregatorVersion: string;
      /** Checked with an older rule set or aggregator: a re-check may give a different result. */
      outdated: boolean;
      checkedAt: string;
    };

const assessmentRowSchema = z.object({
  verdict: z.enum(["genuine", "misleading", "scam", "unknown"]),
  evidence: z.array(evidenceSchema),
  llm_invoked: z.boolean(),
  llm_invocation_reason: z.string().nullable(),
  llm_status: z.string().nullable(),
  llm_error_code: z.string().nullable(),
  llm_model: z.string().nullable(),
  llm_result: llmResultSchema,
  rule_set_version: z.string(),
  aggregator_version: z.string(),
  completed_at: z.string().nullable(),
  created_at: z.string(),
});

/** Newest scam assessment for a posting. A check whose AI part stopped long ago is shown as failed. */
export const getScamState = cache(async (jobPostingId: string, now = Date.now()): Promise<ScamState> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("latest_scam_assessments")
    .select(
      "verdict, evidence, llm_invoked, llm_invocation_reason, llm_status, llm_error_code, llm_model, llm_result, rule_set_version, aggregator_version, completed_at, created_at",
    )
    .eq("job_posting_id", jobPostingId)
    .maybeSingle();
  if (error) {
    logger.error("scam.state_failed", { code: error.code });
    throw new Error("Could not load the scam check.");
  }
  if (!data) return { status: "none" };

  const row = assessmentRowSchema.parse(data);
  const pending = row.completed_at === null;
  const stale = pending && now - Date.parse(row.created_at) >= EXTRACTION_STALE_MS;
  const llmFailed = row.llm_invoked && !pending && row.llm_status !== "succeeded";

  return {
    status: pending && !stale ? "pending" : "done",
    verdict: row.verdict,
    evidence: row.evidence,
    labels: riskLabels(row.evidence, row.llm_result),
    llmInvoked: row.llm_invoked,
    llmInvocationReason: row.llm_invocation_reason,
    llmErrorCode: stale ? "stale" : llmFailed ? (row.llm_error_code ?? "internal") : null,
    llmModel: row.llm_model,
    ruleSetVersion: row.rule_set_version,
    aggregatorVersion: row.aggregator_version,
    outdated: row.rule_set_version !== RULE_SET.version || row.aggregator_version !== AGGREGATOR_VERSION,
    checkedAt: row.completed_at ?? row.created_at,
  };
});

const warningRowSchema = z.object({
  job_posting_id: z.string(),
  verdict: z.enum(["misleading", "scam"]),
  evidence: z.array(evidenceSchema),
  llm_result: llmResultSchema,
});

/** Postings on the user's board whose newest verdict is a warning, with the risks behind it (FR-2.9). */
export async function listWarningVerdicts(): Promise<Map<string, ScamWarning>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("latest_scam_assessments")
    .select("job_posting_id, verdict, evidence, llm_result")
    .in("verdict", ["misleading", "scam"]);
  if (error) {
    logger.error("scam.warnings_failed", { code: error.code });
    return new Map();
  }
  return new Map(
    z
      .array(warningRowSchema)
      .parse(data)
      .map((row) => [row.job_posting_id, { verdict: row.verdict, labels: riskLabels(row.evidence, row.llm_result) }]),
  );
}
