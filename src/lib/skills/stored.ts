import { z } from "zod";
import { cvSkillSchema, jdAnalysisSchema, jdSkillExtractionSchema } from "@/lib/skills/schemas";

// Shapes of the jsonb columns as the server writes them. Parsed on read instead of cast.

/** jd_skill_extractions.skills. Summary and job type exist only from prompt jd-skills.v2 on. */
export const storedJdSkillsSchema = jdSkillExtractionSchema.extend({
  summary: jdAnalysisSchema.shape.summary.optional(),
  job_type: jdAnalysisSchema.shape.job_type.optional(),
});

/** resume_versions.skills */
export const storedCvSkillsSchema = z.object({
  skills: z.array(cvSkillSchema),
  truncated: z.boolean().default(false),
});

const gapSkill = z.object({
  name: z.string(),
  required: z.boolean().optional(),
  cvName: z.string().optional(),
  /** match.v2: CV skills that cover a broad JD skill. */
  via: z.array(z.string()).optional(),
});

/** skill_gap_analyses.matched / missing / extra */
export const storedGapListSchema = z.array(gapSkill);
