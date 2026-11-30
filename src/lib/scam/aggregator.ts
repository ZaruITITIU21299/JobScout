import { SCAM_LLM_MISLEADING_PROBABILITY, SCAM_LLM_SCAM_PROBABILITY } from "@/lib/config";
import type { RuleEngineResult } from "@/lib/scam/engine";
import { excerptAppearsIn } from "@/lib/scam/excerpts";
import type { ScamAnalysis } from "@/lib/scam/llmSchema";
import type { Severity } from "@/lib/scam/ruleConfig";

/** Stored with every assessment; bump when the combination logic below changes. */
export const AGGREGATOR_VERSION = "agg.v1";

export type Verdict = "genuine" | "misleading" | "scam" | "unknown";

/** Evidence shape from 40-thesis-quality.mdc. The banner lists these; no evidence means no warning. */
export type Evidence = {
  source: "rule" | "llm" | "community" | "blacklist";
  ruleId?: string;
  summary: string;
  excerpt?: string;
  severity: Severity;
  confidence?: number;
};

export type BlacklistHit = { entryType: "company" | "job_posting" | "domain"; reason: string };

/** The LLM signal as the aggregator sees it. `not_invoked` is a decision, not a failure. */
export type LlmSignal =
  | { status: "not_invoked" }
  | { status: "pending" }
  | { status: "failed"; errorCode: string }
  | { status: "succeeded"; analysis: ScamAnalysis };

export type AggregateInput = {
  jdText: string;
  rules: RuleEngineResult;
  llm: LlmSignal;
  blacklist: BlacklistHit[];
};

export type AggregateResult = { verdict: Verdict; evidence: Evidence[]; llmProbability: number | null };

export const BLACKLIST_LABELS: Record<BlacklistHit["entryType"], string> = {
  company: "This company is on the JobScout blacklist",
  job_posting: "This job post is on the JobScout blacklist",
  domain: "The website of this job post is on the JobScout blacklist",
};

/** Whether the LLM should be asked, and the reason that is stored either way (FR-4.4). */
export function llmDecision(rules: RuleEngineResult, blacklisted: boolean): { invoke: boolean; reason: string } {
  if (blacklisted) return { invoke: false, reason: "blacklisted: verdict decided by the blacklist" };
  if (rules.outcome === "inconclusive") return { invoke: true, reason: `rules_inconclusive: score ${rules.score}` };
  return { invoke: false, reason: `rules_${rules.outcome}: score ${rules.score}` };
}

export function llmProbability(analysis: ScamAnalysis): number {
  return Math.max(analysis.deceptive_probability, analysis.mlm_probability);
}

function verdictFromProbability(p: number): Verdict {
  if (p >= SCAM_LLM_SCAM_PROBABILITY) return "scam";
  if (p >= SCAM_LLM_MISLEADING_PROBABILITY) return "misleading";
  return "genuine";
}

function severityFromProbability(p: number): Severity {
  if (p >= SCAM_LLM_SCAM_PROBABILITY) return "high";
  if (p >= SCAM_LLM_MISLEADING_PROBABILITY) return "medium";
  return "low";
}

function llmEvidence(jdText: string, analysis: ScamAnalysis): Evidence[] {
  const p = llmProbability(analysis);
  const severity = severityFromProbability(p);
  return analysis.reasons.map((reason) => ({
    source: "llm" as const,
    summary: reason.summary,
    ...(excerptAppearsIn(jdText, reason.excerpt) ? { excerpt: reason.excerpt.trim() } : {}),
    severity,
    confidence: Math.round(p * 100) / 100,
  }));
}

/**
 * Combines independent signals into one verdict (agg.v1, approved 2026-10-30):
 * 1. blacklist hit -> scam;
 * 2. rules suspicious -> scam if any high-severity rule fired, otherwise misleading;
 * 3. rules clear -> genuine;
 * 4. rules inconclusive -> LLM probability decides (>= 0.7 scam, >= 0.4 misleading, else genuine);
 *    no LLM result -> unknown.
 * Every signal's evidence is kept; none overwrites another.
 */
export function aggregate({ jdText, rules, llm, blacklist }: AggregateInput): AggregateResult {
  const evidence: Evidence[] = [
    ...blacklist.map((hit) => ({
      source: "blacklist" as const,
      summary: `${BLACKLIST_LABELS[hit.entryType]}: ${hit.reason}`,
      severity: "high" as const,
    })),
    ...rules.hits.map((hit) => ({
      source: "rule" as const,
      ruleId: hit.ruleId,
      summary: hit.description,
      ...(hit.excerpts[0] ? { excerpt: hit.excerpts[0] } : {}),
      severity: hit.severity,
    })),
  ];

  const probability = llm.status === "succeeded" ? llmProbability(llm.analysis) : null;
  if (llm.status === "succeeded") evidence.push(...llmEvidence(jdText, llm.analysis));

  let verdict: Verdict;
  if (blacklist.length > 0) verdict = "scam";
  else if (rules.outcome === "suspicious") verdict = rules.hits.some((h) => h.severity === "high") ? "scam" : "misleading";
  else if (rules.outcome === "clear") verdict = "genuine";
  else verdict = probability === null ? "unknown" : verdictFromProbability(probability);

  return { verdict, evidence, llmProbability: probability };
}
