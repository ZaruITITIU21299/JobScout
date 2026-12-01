import { cache } from "react";
import { z } from "zod";
import { EXTRACTION_STALE_MS } from "@/lib/config";
import { logger } from "@/lib/logger";
import { PROMPTS } from "@/lib/llm/prompts";
import type { JdSkill, JobType } from "@/lib/skills/schemas";
import type { CvCandidate } from "@/lib/skills/cvRanking";
import { storedCvSkillsSchema, storedGapListSchema, storedJdSkillsSchema } from "@/lib/skills/stored";
import { createClient } from "@/lib/supabase/server";

// Reads run as the user: RLS limits extractions to postings on their board and analyses to their own.

export type JdSkillState =
  | { status: "none" }
  | { status: "pending" }
  | { status: "failed"; errorCode: string }
  | {
      status: "succeeded";
      extractionId: string;
      skills: JdSkill[];
      language: "en" | "vi";
      /** Prompt v2 and later only. */
      summary: string[] | null;
      jobType: JobType | null;
      /** Made with an older prompt: an update adds the summary and job type. */
      outdated: boolean;
      /** A newer extraction is running. */
      updating: boolean;
      model: string;
      promptVersion: string;
      completedAt: string | null;
    };

const extractionRowSchema = z.object({
  id: z.string(),
  status: z.enum(["pending", "succeeded", "failed"]),
  skills: z.unknown(),
  model: z.string(),
  prompt_version: z.string(),
  error_code: z.string().nullable(),
  created_at: z.string(),
  completed_at: z.string().nullable(),
});

function isRunning(row: z.infer<typeof extractionRowSchema>): boolean {
  return row.status === "pending" && Date.now() - Date.parse(row.created_at) < EXTRACTION_STALE_MS;
}

/** Newest successful extraction for the posting; otherwise the state of the newest attempt. */
export const getJdSkillState = cache(async (jobPostingId: string): Promise<JdSkillState> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("jd_skill_extractions")
    .select("id, status, skills, model, prompt_version, error_code, created_at, completed_at")
    .eq("job_posting_id", jobPostingId)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) {
    logger.error("skills.jd_state_failed", { code: error.code });
    throw new Error("Could not load extracted skills.");
  }

  const rows = z.array(extractionRowSchema).parse(data);
  const succeeded = rows.find((r) => r.status === "succeeded");
  if (succeeded) {
    const stored = storedJdSkillsSchema.safeParse(succeeded.skills);
    if (stored.success) {
      return {
        status: "succeeded",
        extractionId: succeeded.id,
        skills: stored.data.skills,
        language: stored.data.language,
        summary: stored.data.summary ?? null,
        jobType: stored.data.job_type ?? null,
        outdated: succeeded.prompt_version !== PROMPTS.jdSkills,
        updating: rows[0] !== succeeded && isRunning(rows[0]),
        model: succeeded.model,
        promptVersion: succeeded.prompt_version,
        completedAt: succeeded.completed_at,
      };
    }
    logger.error("skills.jd_stored_invalid", { extractionId: succeeded.id });
  }

  const newest = rows[0];
  if (!newest) return { status: "none" };
  if (newest.status === "pending") return isRunning(newest) ? { status: "pending" } : { status: "failed", errorCode: "stale" };
  return { status: "failed", errorCode: newest.error_code ?? "internal" };
});

const candidateRowSchema = z.object({
  id: z.string(),
  version_no: z.number(),
  skills: z.unknown(),
  resumes: z.object({ title: z.string() }),
});

/** CV versions with extracted skills, newest first, for ranking against a JD (no LLM call). */
export const listCvCandidates = cache(async (): Promise<CvCandidate[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resume_versions")
    .select("id, version_no, skills, resumes!inner(title)")
    .eq("extraction_status", "succeeded")
    .order("created_at", { ascending: false });
  if (error) {
    logger.error("skills.cv_candidates_failed", { code: error.code });
    throw new Error("Could not load CV versions.");
  }

  return z
    .array(candidateRowSchema)
    .parse(data)
    .flatMap((row) => {
      const stored = storedCvSkillsSchema.safeParse(row.skills);
      if (!stored.success) {
        logger.error("skills.cv_stored_invalid", { versionId: row.id });
        return [];
      }
      return [{ id: row.id, label: `${row.resumes.title} (v${row.version_no})`, skills: stored.data.skills }];
    });
});

export type CvVersionOption = {
  id: string;
  label: string;
  ready: boolean;
  /** Why the version cannot be used yet. */
  reason: string | null;
};

const versionOptionRowSchema = z.object({
  id: z.string(),
  version_no: z.number(),
  llm_consent: z.boolean(),
  extraction_status: z.enum(["not_requested", "pending", "succeeded", "failed"]),
  resumes: z.object({ title: z.string() }),
});

const NOT_READY_REASONS: Record<string, string> = {
  not_requested: "skills not extracted yet",
  pending: "extracting skills",
  failed: "skill extraction failed",
};

/** All of the user's CV versions; only versions with extracted skills can be analyzed (FR-3.7). */
export async function listCvVersionOptions(): Promise<CvVersionOption[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resume_versions")
    .select("id, version_no, llm_consent, extraction_status, resumes!inner(title)")
    .order("created_at", { ascending: false });
  if (error) {
    logger.error("skills.cv_options_failed", { code: error.code });
    throw new Error("Could not load CV versions.");
  }

  return z
    .array(versionOptionRowSchema)
    .parse(data)
    .map((row) => {
      const ready = row.extraction_status === "succeeded";
      return {
        id: row.id,
        label: `${row.resumes.title} (v${row.version_no})`,
        ready,
        reason: ready ? null : row.llm_consent ? NOT_READY_REASONS[row.extraction_status] : "no AI consent",
      };
    });
}

export type SkillGapView = {
  id: string;
  cvLabel: string;
  matched: { name: string; cvName: string; required: boolean; via: string[] | null }[];
  missing: { name: string; required: boolean }[];
  extra: { name: string }[];
  matcherVersion: string;
  createdAt: string;
};

const gapRowSchema = z.object({
  id: z.string(),
  matched: storedGapListSchema,
  missing: storedGapListSchema,
  extra: storedGapListSchema,
  matcher_version: z.string(),
  created_at: z.string(),
  resume_versions: z.object({ version_no: z.number(), resumes: z.object({ title: z.string() }) }),
});

/** The newest skill-gap analysis the user ran for this card, with the CV version used (FR-3.4). */
export async function getLatestSkillGap(cardId: string): Promise<SkillGapView | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("skill_gap_analyses")
    .select("id, matched, missing, extra, matcher_version, created_at, resume_versions(version_no, resumes(title))")
    .eq("job_card_id", cardId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("skills.gap_load_failed", { code: error.code });
    throw new Error("Could not load the skill-gap analysis.");
  }
  if (!data) return null;

  const row = gapRowSchema.parse(data);
  return {
    id: row.id,
    cvLabel: `${row.resume_versions.resumes.title} (v${row.resume_versions.version_no})`,
    matched: row.matched.map((s) => ({
      name: s.name,
      cvName: s.cvName ?? s.name,
      required: s.required ?? false,
      via: s.via ?? null,
    })),
    missing: row.missing.map((s) => ({ name: s.name, required: s.required ?? false })),
    extra: row.extra.map((s) => ({ name: s.name })),
    matcherVersion: row.matcher_version,
    createdAt: row.created_at,
  };
}
