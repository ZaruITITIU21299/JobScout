import "server-only";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { computeSkillGap, MATCHER_VERSION } from "@/lib/skills/skillGap";
import { storedCvSkillsSchema, storedJdSkillsSchema } from "@/lib/skills/stored";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type SkillGapOutcome = "saved" | "not_found" | "jd_skills_missing" | "cv_skills_missing" | "error";

/**
 * Runs a skill-gap analysis (FR-3.3, UC-07). Ownership is checked by reading the card and the CV version
 * with the user's own client (RLS); only then is the result written with the server-only client.
 * Uses stored skills only: the CV is not sent to the LLM again (NFR-3).
 */
export async function runSkillGapAnalysis(cardId: string, versionId: string, userId: string): Promise<SkillGapOutcome> {
  const supabase = await createClient();

  const [cardResult, versionResult] = await Promise.all([
    supabase.from("job_cards").select("id, job_posting_id").eq("id", cardId).maybeSingle(),
    supabase.from("resume_versions").select("id, extraction_status, skills").eq("id", versionId).maybeSingle(),
  ]);
  const card = z.object({ id: z.uuid(), job_posting_id: z.uuid() }).safeParse(cardResult.data);
  const version = z
    .object({ id: z.uuid(), extraction_status: z.string(), skills: z.unknown() })
    .safeParse(versionResult.data);
  if (!card.success || !version.success) return "not_found";

  const cvSkills = storedCvSkillsSchema.safeParse(version.data.skills);
  if (version.data.extraction_status !== "succeeded" || !cvSkills.success) return "cv_skills_missing";

  const { data: extractionRow } = await supabase
    .from("jd_skill_extractions")
    .select("id, skills")
    .eq("job_posting_id", card.data.job_posting_id)
    .eq("status", "succeeded")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const extraction = z.object({ id: z.uuid(), skills: storedJdSkillsSchema }).safeParse(extractionRow);
  if (!extraction.success) return "jd_skills_missing";

  const gap = computeSkillGap(extraction.data.skills.skills, cvSkills.data.skills);

  try {
    const admin = createAdminClient();
    const { error } = await admin.from("skill_gap_analyses").insert({
      user_id: userId,
      job_card_id: card.data.id,
      resume_version_id: version.data.id,
      jd_skill_extraction_id: extraction.data.id,
      matched: gap.matched,
      missing: gap.missing,
      extra: gap.extra,
      matcher_version: MATCHER_VERSION,
    });
    if (error) {
      logger.error("skills.gap_save_failed", { code: error.code });
      return "error";
    }
  } catch (error) {
    logger.error("skills.gap_not_configured", { message: error instanceof Error ? error.message : "unknown" });
    return "error";
  }
  return "saved";
}
