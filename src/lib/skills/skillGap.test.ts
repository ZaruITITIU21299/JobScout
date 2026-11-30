import { describe, expect, it } from "vitest";
import { computeSkillGap } from "@/lib/skills/skillGap";
import type { CvSkill, JdSkill } from "@/lib/skills/schemas";
import { TAXONOMY, buildTaxonomy } from "@/lib/skills/taxonomy";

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

describe("broad skills (taxonomy.v1)", () => {
  // The skills Gemini extracted from a real CV (the student's own), used as the regression case.
  const studentCv = [
    "React", "Next.js", "Node.js", "TypeScript", "JavaScript", "Tailwind CSS", "Supabase", "Vite", "SQL",
    "RESTful API", "HTML", "CSS", "Java", "C++", "JDBC", "Zustand", "JWT", "Vercel", "Gemini API",
    "Full-Stack Development",
  ].map(cv);
  const studentSoft: CvSkill[] = ["Làm việc nhóm", "Tư duy logic", "Giải quyết vấn đề", "Tự học"].map((name) => ({
    name,
    category: "soft",
  }));

  it("covers_website_with_specific_web_skills", () => {
    const result = computeSkillGap([jd("Website")], studentCv);
    expect(result.missing).toEqual([]);
    expect(result.matched[0]).toMatchObject({ name: "Website", via: ["React", "Next.js", "Node.js"] });
  });

  it("covers_the_broad_skills_a_web_job_usually_lists", () => {
    const broad = ["Web development", "Front-end", "Backend", "Database", "API", "Cloud", "OOP", "State management", "Authentication", "LLM"];
    const result = computeSkillGap(broad.map((n) => jd(n)), studentCv);
    expect(result.missing).toEqual([]);
  });

  it("does_not_mark_skills_used_for_coverage_as_extra", () => {
    const result = computeSkillGap([jd("Database")], [cv("Supabase"), cv("Figma")]);
    expect(result.extra).toEqual([{ name: "Figma" }]);
  });

  it("lets_a_broad_cv_skill_cover_related_broad_skills", () => {
    const result = computeSkillGap([jd("Frontend"), jd("Website")], [cv("Fullstack")]);
    expect(result.missing).toEqual([]);
  });

  it("still_reports_a_broad_skill_missing_without_covering_skills", () => {
    const result = computeSkillGap([jd("Version control"), jd("Database")], [cv("Figma")]);
    expect(result.missing.map((m) => m.name)).toEqual(["Version control", "Database"]);
  });

  it("does_not_cover_a_specific_skill_with_a_broad_one", () => {
    // having "Web development" does not prove React
    const result = computeSkillGap([jd("React")], [cv("Web development")]);
    expect(result.missing).toEqual([{ name: "React", required: true }]);
  });

  it("matches_vietnamese_soft_skills_with_english_ones", () => {
    const soft = ["Teamwork", "Logical thinking", "Problem-solving", "Self-learning", "Critical thinking", "Leadership"];
    const result = computeSkillGap(
      soft.map((name) => ({ name, category: "soft", required: false })),
      studentSoft,
    );
    expect(result.missing.map((m) => m.name)).toEqual(["Leadership"]);
    expect(result.matched.find((m) => m.name === "Critical thinking")?.via).toEqual(["Tư duy logic", "Giải quyết vấn đề"]);
  });
});

describe("taxonomy config", () => {
  it("rejects a skill name listed under two broad skills", () => {
    expect(() =>
      buildTaxonomy({
        version: "t",
        groups: [
          { key: "a", names: ["web"], coveredBy: [] },
          { key: "b", names: ["Web"], coveredBy: [] },
        ],
      }),
    ).toThrow();
  });

  it("loads the shipped taxonomy", () => {
    expect(TAXONOMY.version).toBe("taxonomy.v1");
    expect(TAXONOMY.byName.get("website")?.key).toBe("web development");
  });
});
