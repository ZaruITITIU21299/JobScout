import { z } from "zod";
import { SKILL_NAME_MAX_LENGTH } from "@/lib/config";

// LLM output contracts (approved 2026-10-27). The same schemas validate the answer and, via
// z.toJSONSchema, tell the provider what to return. No transforms here: cleanup happens in normalize.ts.

export const skillCategorySchema = z.enum(["technical", "soft", "language"]);

const skillName = z.string().min(1).max(SKILL_NAME_MAX_LENGTH);

export const jdSkillSchema = z.object({
  name: skillName,
  category: skillCategorySchema,
  required: z.boolean(),
});

export const jdSkillExtractionSchema = z.object({
  skills: z.array(jdSkillSchema),
  language: z.enum(["en", "vi"]),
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
export type CvSkill = z.infer<typeof cvSkillSchema>;
export type CvSkillExtraction = z.infer<typeof cvSkillExtractionSchema>;
