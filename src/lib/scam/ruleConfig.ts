import { z } from "zod";
import rawRuleSet from "@/lib/scam/rules.v2.json";

// Scam rules are data (FR-4.2): adding, changing, enabling or disabling a rule means editing the JSON file
// and bumping its "version". The engine only knows the four rule types below.

export const severitySchema = z.enum(["low", "medium", "high"]);

const pattern = z.string().min(1);

const ruleBase = {
  id: z.string().regex(/^R\d{2}$/),
  name: z.string().min(1),
  /** Short user-facing risk name for badges and titles, e.g. "Upfront fee". Not used for detection. */
  label: z.string().min(1),
  /** User-facing reason shown as evidence. */
  description: z.string().min(1),
  severity: severitySchema,
  enabled: z.boolean(),
};

const anyPatternRule = z.object({ ...ruleBase, type: z.literal("any_pattern"), patterns: z.array(pattern).min(1) });

const allGroupsRule = z.object({
  ...ruleBase,
  type: z.literal("all_groups"),
  groups: z.array(z.array(pattern).min(1)).min(2),
});

const titleMismatchRule = z.object({
  ...ruleBase,
  type: z.literal("title_mismatch"),
  titleExcludePatterns: z.array(pattern).min(1),
  bodyPatterns: z.array(pattern).min(1),
  minBodyMatches: z.number().int().min(1),
});

const salaryRule = z.object({
  ...ruleBase,
  type: z.literal("salary_without_experience"),
  minMonthlyVnd: z.number().positive(),
  minMonthlyUsd: z.number().positive(),
  salaryContextPatterns: z.array(pattern).min(1),
  salaryContextChars: z.number().int().min(0),
  hypePatterns: z.array(pattern),
  noExperiencePatterns: z.array(pattern).min(1),
});

export const ruleSchema = z.discriminatedUnion("type", [anyPatternRule, allGroupsRule, titleMismatchRule, salaryRule]);

export const ruleSetSchema = z
  .object({ version: z.string().min(1), rules: z.array(ruleSchema).min(1) })
  .refine((set) => new Set(set.rules.map((r) => r.id)).size === set.rules.length, "Rule ids must be unique.");

export type Severity = z.infer<typeof severitySchema>;
export type Rule = z.infer<typeof ruleSchema>;
export type RuleSet = z.infer<typeof ruleSetSchema>;

/** The active rule set. An invalid file fails loudly at startup instead of silently skipping rules. */
export const RULE_SET: RuleSet = ruleSetSchema.parse(rawRuleSet);
