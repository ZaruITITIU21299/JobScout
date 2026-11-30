import { describe, expect, it } from "vitest";
import { computeSkillGap } from "@/lib/skills/skillGap";
import type { CvSkill, JdSkill } from "@/lib/skills/schemas";

const jd = (name: string, required = true): JdSkill => ({ name, category: "technical", required });
const cv = (name: string): CvSkill => ({ name, category: "technical" });

describe("computeSkillGap", () => {
  it("splits_jd_skills_into_matched_and_missing", () => {
    const result = computeSkillGap([jd("React"), jd("Docker")], [cv("React"), cv("Figma")]);
    expect(result.matched).toEqual([{ name: "React", cvName: "React", required: true }]);
    expect(result.missing).toEqual([{ name: "Docker", required: true }]);
    expect(result.extra).toEqual([{ name: "Figma" }]);
  });

  it("matches_synonyms_and_different_spellings", () => {
    const result = computeSkillGap([jd("JavaScript"), jd("PostgreSQL")], [cv("JS"), cv("postgres")]);
    expect(result.missing).toEqual([]);
    expect(result.matched.map((m) => m.cvName)).toEqual(["JS", "postgres"]);
  });

  it("lists_required_skills_before_nice_to_have_ones", () => {
    const result = computeSkillGap([jd("Kafka", false), jd("Go", true), jd("Rust", false)], []);
    expect(result.missing.map((m) => m.name)).toEqual(["Go", "Kafka", "Rust"]);
  });

  it("reports_every_jd_skill_missing_for_an_empty_cv", () => {
    const result = computeSkillGap([jd("SQL"), jd("Excel", false)], []);
    expect(result.matched).toEqual([]);
    expect(result.missing).toHaveLength(2);
    expect(result.extra).toEqual([]);
  });

  it("reports_nothing_missing_for_an_empty_jd", () => {
    const result = computeSkillGap([], [cv("SQL")]);
    expect(result.matched).toEqual([]);
    expect(result.missing).toEqual([]);
    expect(result.extra).toEqual([{ name: "SQL" }]);
  });

  it("counts_a_duplicated_jd_skill_once", () => {
    const result = computeSkillGap([jd("React"), jd("ReactJS")], []);
    expect(result.missing).toHaveLength(1);
  });

  it("does_not_treat_similar_but_different_skills_as_a_match", () => {
    const result = computeSkillGap([jd("Java")], [cv("JavaScript")]);
    expect(result.matched).toEqual([]);
    expect(result.missing).toEqual([{ name: "Java", required: true }]);
  });
});
