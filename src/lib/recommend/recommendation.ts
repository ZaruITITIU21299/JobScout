import { RECOMMEND_MIN_REQUIRED_COVERAGE } from "@/lib/config";
import type { Verdict } from "@/lib/scam/aggregator";
import { JOB_TYPE_LABELS, NON_IT_JOB_TYPES } from "@/lib/skills/jobTypes";
import type { JobType } from "@/lib/skills/schemas";

// One piece of advice per job (approved 2026-12-01), combined from signals the system already has.
// Pure rules: every result lists its reasons, and wording states likelihood, never certainty (FR-4.6).

export const RECOMMENDATION_VERSION = "advice.v1";

export type Advice = "apply" | "think_twice" | "not_recommended" | "not_enough_data";

export type RecommendationInput = {
  /** Only a finished scam check counts. */
  scam: { status: "none" | "pending" } | { status: "done"; verdict: Verdict; blacklisted: boolean; labels: string[] };
  communityWarning: boolean;
  /** Null until the JD is analyzed with prompt v2 or later. */
  jobType: JobType | null;
  jdSkillsReady: boolean;
  /** Best-ranked CV version; null when the user has no CV with extracted skills. */
  bestCv: { label: string; requiredMatched: number; requiredTotal: number; coverage: number | null } | null;
};

export type Recommendation = {
  advice: Advice;
  reasons: string[];
  /** What is still unknown; shown so the user knows what would complete the picture. */
  missingData: string[];
};

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function coverageText(cv: NonNullable<RecommendationInput["bestCv"]>): string {
  return cv.requiredTotal > 0
    ? `${cv.requiredMatched} of ${cv.requiredTotal} required skills`
    : `${percent(cv.coverage ?? 0)} of the listed skills`;
}

export function recommend(input: RecommendationInput): Recommendation {
  const { scam, communityWarning, jobType, jdSkillsReady, bestCv } = input;

  const missingData: string[] = [];
  if (scam.status === "none") missingData.push("The scam check has not run yet.");
  if (scam.status === "pending") missingData.push("The scam check is still running.");
  if (scam.status === "done" && scam.verdict === "unknown") missingData.push("The scam check could not reach a verdict.");
  if (!jdSkillsReady) missingData.push("The JD has not been analyzed yet.");
  else if (jobType === null) missingData.push("The job type is unknown: update the JD analysis.");
  if (bestCv === null) missingData.push("No CV with extracted skills to compare.");

  if (scam.status === "done" && (scam.verdict === "scam" || scam.blacklisted)) {
    return {
      advice: "not_recommended",
      reasons: [
        scam.blacklisted ? "This job or company is on the JobScout blacklist." : "The scam check found strong warning signs.",
        ...scam.labels,
      ],
      missingData: [],
    };
  }

  const concerns: string[] = [];
  if (scam.status === "done" && scam.verdict === "misleading") {
    concerns.push(
      scam.labels.length > 0
        ? `The JD shows signs of being misleading: ${scam.labels.join(", ")}.`
        : "The JD shows signs of being misleading.",
    );
  }
  if (communityWarning) concerns.push("Other users reported this job or company.");
  if (jobType && NON_IT_JOB_TYPES.has(jobType)) {
    concerns.push(`The duties look like ${JOB_TYPE_LABELS[jobType].toLowerCase()} work, not an IT role.`);
  }
  if (jobType === "mixed") concerns.push("The duties seem split between IT and non-IT work; check how much is IT.");
  if (bestCv && bestCv.coverage !== null && bestCv.coverage < RECOMMEND_MIN_REQUIRED_COVERAGE) {
    concerns.push(
      `Your best CV (${bestCv.label}) covers only ${coverageText(bestCv)} (below ${percent(RECOMMEND_MIN_REQUIRED_COVERAGE)}).`,
    );
  }
  if (concerns.length > 0) return { advice: "think_twice", reasons: concerns, missingData };

  if (missingData.length > 0) return { advice: "not_enough_data", reasons: [], missingData };

  const reasons = ["The scam check found no strong warning signs."];
  if (jobType) reasons.push(`Job type: ${JOB_TYPE_LABELS[jobType]}.`);
  if (bestCv) {
    reasons.push(
      bestCv.coverage === null
        ? `The JD lists no specific skills; ${bestCv.label} is your newest CV.`
        : `Your best CV (${bestCv.label}) covers ${coverageText(bestCv)}.`,
    );
  }
  return { advice: "apply", reasons, missingData: [] };
}
