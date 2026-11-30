import { skillKey } from "@/lib/skills/normalize";
import type { CvSkill, JdSkill } from "@/lib/skills/schemas";
import { TAXONOMY, type Taxonomy } from "@/lib/skills/taxonomy";

/** Stored with every analysis; bump when the matching logic, the alias list or the taxonomy changes meaning. */
export const MATCHER_VERSION = "match.v2";

/** CV skills listed as evidence for a broad skill. */
const MAX_VIA = 3;

export type MatchedSkill = {
  name: string;
  cvName: string;
  required: boolean;
  /** Set when a broad JD skill (e.g. "Website") is covered by specific CV skills (e.g. React, HTML). */
  via?: string[];
};
export type MissingSkill = { name: string; required: boolean };
export type ExtraSkill = { name: string };

export type SkillGapResult = {
  matched: MatchedSkill[];
  missing: MissingSkill[];
  /** CV skills the JD does not ask for (neither directly nor through a broad skill). */
  extra: ExtraSkill[];
};

const requiredFirst = (a: { required: boolean }, b: { required: boolean }) => Number(b.required) - Number(a.required);

/**
 * Deterministic skill-gap (FR-3.3, FR-3.4), no LLM call at match time. A JD skill is matched when the CV has the
 * same skill (normalized key), or, for a broad skill in the taxonomy, when the CV has the broad skill itself or a
 * specific skill that covers it.
 */
export function computeSkillGap(jdSkills: JdSkill[], cvSkills: CvSkill[], taxonomy: Taxonomy = TAXONOMY): SkillGapResult {
  const cvByKey = new Map<string, CvSkill>();
  for (const skill of cvSkills) {
    const key = skillKey(skill.name);
    if (key && !cvByKey.has(key)) cvByKey.set(key, skill);
  }

  const matched: MatchedSkill[] = [];
  const missing: MissingSkill[] = [];
  const jdKeys = new Set<string>();
  const usedCvKeys = new Set<string>();

  for (const skill of jdSkills) {
    const key = skillKey(skill.name);
    if (!key || jdKeys.has(key)) continue;
    jdKeys.add(key);

    const direct = cvByKey.get(key);
    if (direct) {
      usedCvKeys.add(key);
      matched.push({ name: skill.name, cvName: direct.name, required: skill.required });
      continue;
    }

    const group = taxonomy.byName.get(key);
    const covering = group
      ? [...cvByKey.entries()].filter(([cvKey]) => {
          const cvGroup = taxonomy.byName.get(cvKey);
          return group.names.has(cvKey) || group.coveredBy.has(cvKey) || (cvGroup !== undefined && group.coveredBy.has(cvGroup.key));
        })
      : [];
    if (covering.length > 0) {
      covering.forEach(([cvKey]) => usedCvKeys.add(cvKey));
      const via = covering.slice(0, MAX_VIA).map(([, cv]) => cv.name);
      matched.push({ name: skill.name, cvName: via[0], required: skill.required, via });
    } else {
      missing.push({ name: skill.name, required: skill.required });
    }
  }

  const extra = [...cvByKey.entries()].filter(([key]) => !usedCvKeys.has(key)).map(([, skill]) => ({ name: skill.name }));

  return { matched: matched.sort(requiredFirst), missing: missing.sort(requiredFirst), extra };
}
