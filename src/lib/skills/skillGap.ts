import { skillKey } from "@/lib/skills/normalize";
import type { CvSkill, JdSkill } from "@/lib/skills/schemas";

/** Stored with every analysis; bump when the matching logic or the alias list changes meaning. */
export const MATCHER_VERSION = "match.v1";

export type MatchedSkill = { name: string; cvName: string; required: boolean };
export type MissingSkill = { name: string; required: boolean };
export type ExtraSkill = { name: string };

export type SkillGapResult = {
  matched: MatchedSkill[];
  missing: MissingSkill[];
  /** CV skills the JD does not ask for. */
  extra: ExtraSkill[];
};

const requiredFirst = (a: { required: boolean }, b: { required: boolean }) => Number(b.required) - Number(a.required);

/**
 * Deterministic skill-gap (FR-3.3, FR-3.4): compares stored JD skills with stored CV skills by
 * normalized key. No LLM call at match time.
 */
export function computeSkillGap(jdSkills: JdSkill[], cvSkills: CvSkill[]): SkillGapResult {
  const cvByKey = new Map<string, CvSkill>();
  for (const skill of cvSkills) {
    const key = skillKey(skill.name);
    if (key && !cvByKey.has(key)) cvByKey.set(key, skill);
  }

  const matched: MatchedSkill[] = [];
  const missing: MissingSkill[] = [];
  const jdKeys = new Set<string>();

  for (const skill of jdSkills) {
    const key = skillKey(skill.name);
    if (!key || jdKeys.has(key)) continue;
    jdKeys.add(key);
    const cvSkill = cvByKey.get(key);
    if (cvSkill) matched.push({ name: skill.name, cvName: cvSkill.name, required: skill.required });
    else missing.push({ name: skill.name, required: skill.required });
  }

  const extra = [...cvByKey.entries()].filter(([key]) => !jdKeys.has(key)).map(([, skill]) => ({ name: skill.name }));

  return { matched: matched.sort(requiredFirst), missing: missing.sort(requiredFirst), extra };
}
