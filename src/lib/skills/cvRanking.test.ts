import { describe, expect, it } from "vitest";
import { rankCvVersions, requiredCoverage, type CvCandidate } from "@/lib/skills/cvRanking";
import type { JdSkill } from "@/lib/skills/schemas";

const jd = (name: string, required = true): JdSkill => ({ name, category: "technical", required });
const cvVersion = (id: string, skills: string[]): CvCandidate => ({
  id,
  label: id,
  skills: skills.map((name) => ({ name, category: "technical" })),
});

describe("rankCvVersions", () => {
  const jdSkills = [jd("React"), jd("TypeScript"), jd("SQL"), jd("Docker", false)];

  it("puts_the_cv_with_most_required_skills_first", () => {
    const ranks = rankCvVersions(jdSkills, [
      cvVersion("backend", ["SQL", "Docker"]),
      cvVersion("frontend", ["React", "TypeScript"]),
    ]);
    expect(ranks.map((r) => r.id)).toEqual(["frontend", "backend"]);
    expect(ranks[0]).toMatchObject({ requiredMatched: 2, requiredTotal: 3, matched: 2, total: 4 });
  });

  it("breaks_a_tie_on_required_skills_with_all_skills", () => {
    const ranks = rankCvVersions(jdSkills, [cvVersion("a", ["React"]), cvVersion("b", ["React", "Docker"])]);
    expect(ranks.map((r) => r.id)).toEqual(["b", "a"]);
  });

  it("keeps_input_order_newest_first_on_a_full_tie", () => {
    const ranks = rankCvVersions(jdSkills, [cvVersion("v3", ["React"]), cvVersion("v2", ["React"])]);
    expect(ranks.map((r) => r.id)).toEqual(["v3", "v2"]);
  });

  it("uses_broad_skill_coverage_from_the_matcher", () => {
    const ranks = rankCvVersions([jd("Website")], [cvVersion("none", ["Excel"]), cvVersion("web", ["HTML", "CSS"])]);
    expect(ranks[0]).toMatchObject({ id: "web", requiredMatched: 1 });
  });

  it("returns_nothing_without_cv_versions", () => {
    expect(rankCvVersions(jdSkills, [])).toEqual([]);
  });
});

describe("requiredCoverage", () => {
  it("uses_required_skills_when_the_jd_marks_some", () => {
    expect(requiredCoverage({ id: "a", label: "a", requiredMatched: 1, requiredTotal: 4, matched: 3, total: 6 })).toBe(0.25);
  });

  it("falls_back_to_all_skills_when_none_are_required", () => {
    expect(requiredCoverage({ id: "a", label: "a", requiredMatched: 0, requiredTotal: 0, matched: 1, total: 2 })).toBe(0.5);
  });

  it("is_null_for_a_jd_without_skills", () => {
    expect(requiredCoverage({ id: "a", label: "a", requiredMatched: 0, requiredTotal: 0, matched: 0, total: 0 })).toBeNull();
  });
});
