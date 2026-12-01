import { z } from "zod";
import { JD_SUMMARY_MAX_POINTS, JD_SUMMARY_POINT_MAX_LENGTH, SKILL_NAME_MAX_LENGTH } from "@/lib/config";

// LLM output contracts (approved 2026-10-27). The same schemas validate the answer and, via
// z.toJSONSchema, tell the provider what to return. No transforms here: cleanup happens in normalize.ts.

export const skillCategorySchema = z.enum(["technical", "soft", "language"]);

const skillName = z.string().min(1).max(SKILL_NAME_MAX_LENGTH);

export const jdSkillSchema = z.object({
  name: skillName,
  category: skillCategorySchema,
  required: z.boolean(),
});

/** Prompt jd-skills.v1. Kept so extractions stored before v2 still parse. */
export const jdSkillExtractionSchema = z.object({
  skills: z.array(jdSkillSchema),
  language: z.enum(["en", "vi"]),
});

/** What the work mainly is, judged from the duties, not from the title (approved 2026-12-01). */
export const JOB_TYPES = [
  "software_development",
  "data_ai",
  "qa_testing",
  "it_support_infra",
  "design",
  "product_project",
  "sales_telesales",
  "customer_service",
  "marketing",
  "other_non_it",
  "mixed",
] as const;

export const jobTypeSchema = z.enum(JOB_TYPES);

const summarySchema = z.array(z.string().min(1).max(JD_SUMMARY_POINT_MAX_LENGTH)).min(1).max(JD_SUMMARY_MAX_POINTS);

/** Prompt jd-skills.v2: skills plus a short summary and the job type, in the same call. */
export const jdAnalysisSchema = jdSkillExtractionSchema.extend({
  summary: summarySchema,
  job_type: jobTypeSchema,
});

export const cvSkillSchema = z.object({
  name: skillName,
  category: skillCategorySchema,
});

export const cvSkillExtractionSchema = z.object({
  skills: z.array(cvSkillSchema),
});

export type SkillCategory = z.infer<typeof skillCategorySchema>;
export type JdSkill = z.infer<typeof jdSkillSchema>;
export type JdSkillExtraction = z.infer<typeof jdSkillExtractionSchema>;
export type JobType = z.infer<typeof jobTypeSchema>;
export type JdAnalysis = z.infer<typeof jdAnalysisSchema>;
export type CvSkill = z.infer<typeof cvSkillSchema>;
export type CvSkillExtraction = z.infer<typeof cvSkillExtractionSchema>;
