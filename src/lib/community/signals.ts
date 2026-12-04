import "server-only";
import { cache } from "react";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { FLAG_REASONS, type FlagReason, type FlagTargetType } from "@/lib/community/schemas";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { countsTowardWeight, isCommunityWarning, targetWeight } from "@/lib/trust/trustScore";

// Community signal (FR-5.3). Reads other users' flags and Trust Scores with the server key, but returns only
// aggregates, never reporter identities (FR-5.9). Callers pass ids from the user's own cards only.

export type CommunitySummary = {
  /** Flags that count toward the weight. */
  countedFlags: number;
  weight: number;
  /** Flags held back by anomaly checks or marked low quality, waiting for an admin. */
  heldFlags: number;
  reasons: { reason: FlagReason; count: number }[];
  warning: boolean;
};

export type CommunitySignals = { posting: CommunitySummary; company: CommunitySummary | null };

const EMPTY: CommunitySummary = { countedFlags: 0, weight: 0, heldFlags: 0, reasons: [], warning: false };

const flagRowSchema = z.object({
  reporter_id: z.string().nullable(),
  job_posting_id: z.string().nullable(),
  company_id: z.string().nullable(),
  reason: z.enum(FLAG_REASONS),
  status: z.enum(["active", "frozen", "rejected"]),
  low_quality: z.boolean(),
  evidence_strength: z.coerce.number().min(0).max(1).catch(0),
});
type FlagRow = z.infer<typeof flagRowSchema>;

async function loadFlags(postingIds: string[], companyIds: string[]) {
  const filters = [
    ...(postingIds.length > 0 ? [`job_posting_id.in.(${postingIds.join(",")})`] : []),
    ...(companyIds.length > 0 ? [`company_id.in.(${companyIds.join(",")})`] : []),
  ];
  if (filters.length === 0) return { flags: [] as FlagRow[], trust: new Map<string, number>() };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("flags")
    .select("reporter_id, job_posting_id, company_id, reason, status, low_quality, evidence_strength")
    .neq("status", "rejected")
    .or(filters.join(","));
  if (error) throw new Error(`flags read failed (${error.code})`);
  const flags = z.array(flagRowSchema).parse(data);

  const reporters = [...new Set(flags.map((f) => f.reporter_id).filter((id): id is string => id !== null))];
  const trust = new Map<string, number>();
  if (reporters.length > 0) {
    const scores = await admin.from("trust_scores").select("user_id, score").in("user_id", reporters);
    if (scores.error) throw new Error(`trust read failed (${scores.error.code})`);
    for (const row of z.array(z.object({ user_id: z.string(), score: z.coerce.number() })).parse(scores.data)) {
      trust.set(row.user_id, row.score);
    }
  }
  return { flags, trust };
}

function summarize(flags: FlagRow[], trust: Map<string, number>): CommunitySummary {
  if (flags.length === 0) return EMPTY;
  const counted = flags.filter((f) => countsTowardWeight({ status: f.status, lowQuality: f.low_quality }));
  const weight = targetWeight(
    flags.map((f) => ({
      status: f.status,
      lowQuality: f.low_quality,
      reporterTrust: f.reporter_id ? (trust.get(f.reporter_id) ?? null) : null,
      evidenceStrength: f.evidence_strength,
    })),
  );
  const reasons = FLAG_REASONS.map((reason) => ({ reason, count: counted.filter((f) => f.reason === reason).length }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count);
  return {
    countedFlags: counted.length,
    weight,
    heldFlags: flags.length - counted.length,
    reasons,
    warning: isCommunityWarning(weight),
  };
}

/** Community summary for a posting and its company (job page). Errors show as "no data", never break the page. */
export const getCommunitySignals = cache(
  async (postingId: string, companyId: string | null): Promise<CommunitySignals> => {
    try {
      const { flags, trust } = await loadFlags([postingId], companyId ? [companyId] : []);
      return {
        posting: summarize(
          flags.filter((f) => f.job_posting_id === postingId),
          trust,
        ),
        company: companyId
          ? summarize(
              flags.filter((f) => f.company_id === companyId),
              trust,
            )
          : null,
      };
    } catch (error) {
      logger.error("community.signals_failed", { message: error instanceof Error ? error.message : "unknown" });
      return { posting: EMPTY, company: companyId ? EMPTY : null };
    }
  },
);

/** Postings (from the user's own cards) whose job or company reached the community warning weight (FR-2.9). */
export async function listCommunityWarningPostings(
  cards: { postingId: string; companyId: string | null }[],
): Promise<Set<string>> {
  try {
    const postingIds = [...new Set(cards.map((c) => c.postingId))];
    const companyIds = [...new Set(cards.map((c) => c.companyId).filter((id): id is string => id !== null))];
    const { flags, trust } = await loadFlags(postingIds, companyIds);
    if (flags.length === 0) return new Set();

    const warnedPostings = new Set(
      postingIds.filter((id) => summarize(flags.filter((f) => f.job_posting_id === id), trust).warning),
    );
    const warnedCompanies = new Set(
      companyIds.filter((id) => summarize(flags.filter((f) => f.company_id === id), trust).warning),
    );
    return new Set(
      cards
        .filter((c) => warnedPostings.has(c.postingId) || (c.companyId !== null && warnedCompanies.has(c.companyId)))
        .map((c) => c.postingId),
    );
  } catch (error) {
    logger.error("community.warnings_failed", { message: error instanceof Error ? error.message : "unknown" });
    return new Set();
  }
}

export type OwnFlag = {
  targetType: FlagTargetType;
  reason: FlagReason;
  state: "counted" | "under_review" | "rejected";
  createdAt: string;
};

/** The signed-in user's own flags on this posting and its company. */
export async function getOwnFlags(userId: string, postingId: string, companyId: string | null): Promise<OwnFlag[]> {
  const supabase = await createClient();
  const filters = [`job_posting_id.eq.${postingId}`, ...(companyId ? [`company_id.eq.${companyId}`] : [])];
  const { data, error } = await supabase
    .from("flags")
    .select("target_type, reason, status, low_quality, created_at")
    .eq("reporter_id", userId)
    .or(filters.join(","));
  if (error) {
    logger.error("community.own_flags_failed", { code: error.code });
    return [];
  }
  return z
    .array(
      z.object({
        target_type: z.enum(["job_posting", "company"]),
        reason: z.enum(FLAG_REASONS),
        status: z.enum(["active", "frozen", "rejected"]),
        low_quality: z.boolean(),
        created_at: z.string(),
      }),
    )
    .parse(data)
    .map((f) => ({
      targetType: f.target_type,
      reason: f.reason,
      state: f.status === "rejected" ? "rejected" : f.status === "frozen" || f.low_quality ? "under_review" : "counted",
      createdAt: f.created_at,
    }));
}
