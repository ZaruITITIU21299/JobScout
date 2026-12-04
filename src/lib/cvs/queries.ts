import { z } from "zod";
import { EXTRACTION_STALE_MS } from "@/lib/config";
import { logger } from "@/lib/logger";
import { storedCvSkillsSchema } from "@/lib/skills/stored";
import { createClient } from "@/lib/supabase/server";
import type { CvExtractionState, Resume } from "@/lib/types";

const versionRowSchema = z.object({
  id: z.string(),
  version_no: z.number(),
  file_name: z.string(),
  mime_type: z.string(),
  file_size_bytes: z.number(),
  llm_consent: z.boolean(),
  extraction_status: z.enum(["not_requested", "pending", "succeeded", "failed"]),
  extraction_error: z.string().nullable(),
  extraction_started_at: z.string().nullable(),
  skills: z.unknown(),
  model: z.string().nullable(),
  prompt_version: z.string().nullable(),
  created_at: z.string(),
});

const resumeRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  created_at: z.string(),
  resume_versions: z.array(versionRowSchema),
});

const VERSION_COLUMNS =
  "id, version_no, file_name, mime_type, file_size_bytes, llm_consent, extraction_status, extraction_error, extraction_started_at, skills, model, prompt_version, created_at";

/** A "pending" row whose worker stopped long ago is shown as failed, so the user can retry. */
export function toExtractionState(row: z.infer<typeof versionRowSchema>, now = Date.now()): CvExtractionState {
  const stored = storedCvSkillsSchema.safeParse(row.skills);
  const startedAt = row.extraction_started_at ? Date.parse(row.extraction_started_at) : 0;
  const stale = row.extraction_status === "pending" && now - startedAt >= EXTRACTION_STALE_MS;
  return {
    status: stale ? "failed" : row.extraction_status,
    errorCode: stale ? "stale" : row.extraction_error,
    skills: stored.success ? stored.data.skills : [],
    truncated: stored.success ? stored.data.truncated : false,
    model: row.model,
    promptVersion: row.prompt_version,
    outdated: row.extraction_status === "succeeded" && row.prompt_version === "cv-skills.v1",
  };
}

/** The signed-in user's CVs with their versions, newest version first. RLS limits rows to the owner. */
export async function listResumes(): Promise<Resume[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resumes")
    .select(`id, title, created_at, resume_versions(${VERSION_COLUMNS})`)
    .order("created_at", { ascending: false });

  if (error) {
    logger.error("cvs.list_failed", { code: error.code });
    throw new Error("Could not load CVs.");
  }

  return z
    .array(resumeRowSchema)
    .parse(data)
    .map((row) => ({
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      versions: row.resume_versions
        .map((v) => ({
          id: v.id,
          versionNo: v.version_no,
          fileName: v.file_name,
          mimeType: v.mime_type,
          fileSizeBytes: v.file_size_bytes,
          llmConsent: v.llm_consent,
          extraction: toExtractionState(v),
          createdAt: v.created_at,
        }))
        .sort((a, b) => b.versionNo - a.versionNo),
    }));
}
