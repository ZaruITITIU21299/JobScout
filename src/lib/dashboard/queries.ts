import { z } from "zod";
import type { GapAnalysisSummary } from "@/lib/dashboard/stats";
import { stageSchema } from "@/lib/jobs/schemas";
import { logger } from "@/lib/logger";
import { storedGapListSchema } from "@/lib/skills/stored";
import { createClient } from "@/lib/supabase/server";
import type { Stage } from "@/lib/types";

export type DashboardData = {
  cards: { stage: Stage; appliedAt: string }[];
  warningCount: number;
  gapAnalyses: GapAnalysisSummary[];
};

const cardRowSchema = z.object({ stage: stageSchema, applied_at: z.string() });
const assessmentRowSchema = z.object({ job_posting_id: z.string() });
const gapRowSchema = z.object({ job_card_id: z.string(), created_at: z.string(), missing: storedGapListSchema });

/** Everything the dashboard needs, read as the user (RLS scopes every query to their own data). */
export async function getDashboardData(): Promise<DashboardData> {
  const supabase = await createClient();

  const [cardsResult, warningsResult, gapsResult] = await Promise.all([
    supabase.from("job_cards").select("stage, applied_at"),
    // Postings on the user's board whose latest scam verdict is a warning. Empty until scam detection exists.
    supabase.from("latest_scam_assessments").select("job_posting_id").in("verdict", ["misleading", "scam"]),
    supabase.from("skill_gap_analyses").select("job_card_id, created_at, missing"),
  ]);

  if (cardsResult.error || warningsResult.error || gapsResult.error) {
    logger.error("dashboard.load_failed", {
      cardsCode: cardsResult.error?.code,
      warningsCode: warningsResult.error?.code,
      gapsCode: gapsResult.error?.code,
    });
    throw new Error("Could not load the dashboard.");
  }

  const cards = z
    .array(cardRowSchema)
    .parse(cardsResult.data)
    .map((row) => ({ stage: row.stage, appliedAt: row.applied_at }));
  const warnings = z.array(assessmentRowSchema).parse(warningsResult.data);
  const gapAnalyses = z
    .array(gapRowSchema)
    .parse(gapsResult.data)
    .map((row) => ({ jobCardId: row.job_card_id, createdAt: row.created_at, missing: row.missing }));

  return { cards, warningCount: new Set(warnings.map((w) => w.job_posting_id)).size, gapAnalyses };
}
