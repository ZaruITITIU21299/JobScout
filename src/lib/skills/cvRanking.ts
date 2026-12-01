import type { CvSkill, JdSkill } from "@/lib/skills/schemas";
import { computeSkillGap } from "@/lib/skills/skillGap";
import { TAXONOMY, type Taxonomy } from "@/lib/skills/taxonomy";

// Ranks the user's CV versions against one JD (approved 2026-12-01). Deterministic: the same skill-gap
// matching (match.v2) for every version, then plain counts. No weights, no LLM.

export type CvCandidate = { id: string; label: string; skills: CvSkill[] };

export type CvRank = {
  id: string;
  label: string;
  requiredMatched: number;
  requiredTotal: number;
  matched: number;
  total: number;
};

/** Sorted best first: most required skills matched, then most skills matched, then input order (newest first). */
export function rankCvVersions(jdSkills: JdSkill[], candidates: CvCandidate[], taxonomy: Taxonomy = TAXONOMY): CvRank[] {
  return candidates
    .map((candidate) => {
      const gap = computeSkillGap(jdSkills, candidate.skills, taxonomy);
      const requiredMatched = gap.matched.filter((s) => s.required).length;
      return {
        id: candidate.id,
        label: candidate.label,
        requiredMatched,
        requiredTotal: requiredMatched + gap.missing.filter((s) => s.required).length,
        matched: gap.matched.length,
        total: gap.matched.length + gap.missing.length,
      };
    })
    .sort((a, b) => b.requiredMatched - a.requiredMatched || b.matched - a.matched);
}

/** Share of required skills covered; all skills when the JD marks none as required; null for a JD without skills. */
export function requiredCoverage(rank: CvRank): number | null {
  if (rank.requiredTotal > 0) return rank.requiredMatched / rank.requiredTotal;
  return rank.total > 0 ? rank.matched / rank.total : null;
}
