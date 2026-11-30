import { z } from "zod";
import { listCommunityWarningPostings } from "@/lib/community/signals";
import { jobCardDetailRowSchema, jobCardRowSchema } from "@/lib/jobs/schemas";
import { logger } from "@/lib/logger";
import { listWarningVerdicts } from "@/lib/scam/queries";
import { createClient } from "@/lib/supabase/server";
import type { JobCard, JobCardDetail } from "@/lib/types";

// Reads run with the user-scoped client, so RLS limits results to the signed-in user's own cards.

function toJobCard(row: z.infer<typeof jobCardRowSchema>): JobCard {
  return {
    id: row.id,
    companyName: row.company_name,
    position: row.position,
    appliedAt: row.applied_at,
    stage: row.stage,
    sortOrder: row.sort_order,
  };
}

/** The user's cards in board order, each with its scam and community warnings (FR-2.9). */
export async function listJobCards(): Promise<JobCard[]> {
  const supabase = await createClient();
  const [{ data, error }, warnings] = await Promise.all([
    supabase
      .from("job_cards")
      .select("id, company_name, position, applied_at, stage, sort_order, job_posting_id, job_postings(company_id)")
      .order("stage")
      .order("sort_order")
      .order("created_at"),
    listWarningVerdicts(),
  ]);

  if (error) {
    logger.error("jobs.list_failed", { code: error.code });
    throw new Error("Could not load job cards.");
  }
  const rows = z
    .array(
      jobCardRowSchema.extend({
        job_posting_id: z.string(),
        job_postings: z.object({ company_id: z.string().nullable() }),
      }),
    )
    .parse(data);
  const community = await listCommunityWarningPostings(
    rows.map((row) => ({ postingId: row.job_posting_id, companyId: row.job_postings.company_id })),
  );
  return rows.map((row) => ({
    ...toJobCard(row),
    warning: warnings.get(row.job_posting_id) ?? null,
    communityWarning: community.has(row.job_posting_id),
  }));
}

export async function getJobCard(id: string): Promise<JobCardDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_cards")
    .select(
      "id, company_name, position, applied_at, stage, sort_order, created_at, job_posting_id, job_postings(source_url, jd_text, company_id)",
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    logger.error("jobs.get_failed", { code: error.code });
    throw new Error("Could not load the job card.");
  }
  if (!data) return null;

  const row = jobCardDetailRowSchema.parse(data);
  return {
    ...toJobCard(row),
    createdAt: row.created_at,
    jobPostingId: row.job_posting_id,
    companyId: row.job_postings.company_id,
    sourceUrl: row.job_postings.source_url,
    jdText: row.job_postings.jd_text,
  };
}
