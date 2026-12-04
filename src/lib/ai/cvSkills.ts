import "server-only";
import { after } from "next/server";
import { z } from "zod";
import { getLlmClient } from "@/lib/ai/llmClient";
import { hasLlmBudget, logLlmCall } from "@/lib/ai/usage";
import { CV_BUCKET, CV_MIME_TYPES, EXTRACTION_STALE_MS } from "@/lib/config";
import { extractCvText, prepareCvText } from "@/lib/cvs/cvText";
import { PROMPTS, loadPrompt } from "@/lib/llm/prompts";
import { generateStructured } from "@/lib/llm/structured";
import type { LlmClient } from "@/lib/llm/types";
import { wrapUntrusted } from "@/lib/llm/untrusted";
import { logger } from "@/lib/logger";
import { normalizeCvSkills } from "@/lib/skills/normalize";
import { cvSkillExtractionSchema } from "@/lib/skills/schemas";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";

export type CvExtractionRequest =
  | "started"
  | "in_progress"
  | "ready"
  | "no_consent"
  | "limit_reached"
  | "unavailable"
  | "not_found";

const versionRowSchema = z.object({
  id: z.uuid(),
  storage_path: z.string(),
  mime_type: z.string(),
  llm_consent: z.boolean(),
  extraction_status: z.enum(["not_requested", "pending", "succeeded", "failed"]),
  extraction_started_at: z.string().nullable(),
  prompt_version: z.string().nullable(),
});

type VersionRow = z.infer<typeof versionRowSchema>;

function message(error: unknown) {
  return error instanceof Error ? error.message : "unknown";
}

async function runExtraction(admin: AdminClient, client: LlmClient, version: VersionRow, userId: string) {
  const finish = (fields: Record<string, unknown>) =>
    admin.from("resume_versions").update(fields).eq("id", version.id).eq("extraction_status", "pending");
  const fail = (errorCode: string) => finish({ extraction_status: "failed", extraction_error: errorCode });

  try {
    const download = await admin.storage.from(CV_BUCKET).download(version.storage_path);
    if (download.error) throw new Error("cv download failed");
    const kind = version.mime_type === CV_MIME_TYPES.pdf ? "pdf" : "docx";

    // The text lives only in memory for this call; it is never stored or logged (NFR-3).
    const prepared = prepareCvText(await extractCvText(await download.data.arrayBuffer(), kind));
    if (!prepared.text) {
      await fail("no_text");
      return;
    }
    if (prepared.truncated) {
      logger.info("cv_skills.text_truncated", { versionId: version.id, originalLength: prepared.originalLength });
    }

    const result = await generateStructured({
      client,
      schema: cvSkillExtractionSchema,
      system: await loadPrompt(PROMPTS.cvSkills),
      user: wrapUntrusted("CV_TEXT", prepared.text),
    });

    await logLlmCall(admin, {
      purpose: "cv_skill_extraction",
      userId,
      model: client.model,
      promptVersion: PROMPTS.cvSkills,
      meta: result.meta,
      errorType: result.ok ? null : result.errorType,
    });

    if (!result.ok) {
      await fail(result.errorType);
      return;
    }

    const saved = await finish({
      extraction_status: "succeeded",
      extraction_error: null,
      skills: { skills: normalizeCvSkills(result.value.skills), truncated: prepared.truncated },
      model: client.model,
      prompt_version: PROMPTS.cvSkills,
      extracted_at: new Date().toISOString(),
    });
    if (saved.error) throw new Error(`cv skills save failed (${saved.error.code})`);
  } catch (error) {
    logger.error("cv_skills.extraction_crashed", { versionId: version.id, message: message(error) });
    await fail("internal");
  }
}

/**
 * Starts CV skill extraction for one of the user's CV versions, only with consent (FR-3.7, NFR-3).
 * Returns at once; the file is parsed and sent to the LLM after the response (Next.js `after`).
 */
export async function requestCvSkillExtraction(versionId: string, userId: string): Promise<CvExtractionRequest> {
  let admin: AdminClient;
  let client: LlmClient;
  try {
    admin = createAdminClient();
    client = await getLlmClient();
  } catch (error) {
    logger.error("cv_skills.not_configured", { message: message(error) });
    return "unavailable";
  }

  try {
    const { data } = await admin
      .from("resume_versions")
      .select("id, storage_path, mime_type, llm_consent, extraction_status, extraction_started_at, prompt_version, resumes!inner(user_id)")
      .eq("id", versionId)
      .eq("resumes.user_id", userId)
      .maybeSingle();
    const parsed = versionRowSchema.safeParse(data);
    if (!parsed.success) return "not_found";
    const version = parsed.data;

    if (!version.llm_consent) return "no_consent";
    if (version.extraction_status === "succeeded" && version.prompt_version === PROMPTS.cvSkills) return "ready";

    const now = new Date();
    const staleBefore = new Date(now.getTime() - EXTRACTION_STALE_MS).toISOString();
    const startedAt = version.extraction_started_at ? Date.parse(version.extraction_started_at) : 0;
    if (version.extraction_status === "pending" && now.getTime() - startedAt < EXTRACTION_STALE_MS) return "in_progress";

    if (!(await hasLlmBudget(admin, userId))) {
      await admin
        .from("resume_versions")
        .update({ extraction_status: "failed", extraction_error: "rate_limited" })
        .eq("id", version.id)
        .neq("extraction_status", "succeeded");
      return "limit_reached";
    }

    // Conditional claim: only one request can move the row to "pending".
    const claimed = await admin
      .from("resume_versions")
      .update({ extraction_status: "pending", extraction_started_at: now.toISOString(), extraction_error: null })
      .eq("id", version.id)
      .or(
        `extraction_status.in.(not_requested,failed),and(extraction_status.eq.succeeded,prompt_version.eq.cv-skills.v1),and(extraction_status.eq.pending,extraction_started_at.lt."${staleBefore}")`,
      )
      .select("id");
    if (claimed.error) throw new Error(`cv claim failed (${claimed.error.code})`);
    if (claimed.data.length === 0) return "in_progress";

    after(() => runExtraction(admin, client, version, userId));
    return "started";
  } catch (error) {
    logger.error("cv_skills.request_failed", { versionId, message: message(error) });
    return "unavailable";
  }
}
