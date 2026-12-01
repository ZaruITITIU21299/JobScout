import { describe, expect, it } from "vitest";
import { parseModelOutput } from "@/lib/llm/structured";
import { JD_SUMMARY_MAX_POINTS } from "@/lib/config";
import { cvSkillExtractionSchema, jdAnalysisSchema, jdSkillExtractionSchema } from "@/lib/skills/schemas";
import { storedJdSkillsSchema } from "@/lib/skills/stored";

describe("JD skill extraction output", () => {
  it("accepts_a_valid_answer", () => {
    const text = JSON.stringify({
      skills: [
        { name: "React", category: "technical", required: true },
        { name: "Teamwork", category: "soft", required: false },
        { name: "English", category: "language", required: true },
      ],
      language: "en",
    });
    expect(parseModelOutput(text, jdSkillExtractionSchema).ok).toBe(true);
  });

  it("accepts_an_empty_skill_list", () => {
    expect(parseModelOutput('{"skills":[],"language":"vi"}', jdSkillExtractionSchema).ok).toBe(true);
  });

  it("rejects_malformed_json", () => {
    const outcome = parseModelOutput('{"skills": [', jdSkillExtractionSchema);
    expect(outcome).toEqual({ ok: false, problem: "The answer was not valid JSON." });
  });

  it("rejects_json_wrapped_in_markdown", () => {
    expect(parseModelOutput('```json\n{"skills":[],"language":"en"}\n```', jdSkillExtractionSchema).ok).toBe(false);
  });

  it("rejects_a_missing_required_flag", () => {
    const text = JSON.stringify({ skills: [{ name: "React", category: "technical" }], language: "en" });
    const outcome = parseModelOutput(text, jdSkillExtractionSchema);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.problem).toContain("required");
  });

  it("rejects_a_missing_language", () => {
    expect(parseModelOutput('{"skills":[]}', jdSkillExtractionSchema).ok).toBe(false);
  });

  it("rejects_an_unknown_category", () => {
    const text = JSON.stringify({ skills: [{ name: "React", category: "framework", required: true }], language: "en" });
    expect(parseModelOutput(text, jdSkillExtractionSchema).ok).toBe(false);
  });

  it("rejects_an_empty_or_overlong_skill_name", () => {
    const empty = JSON.stringify({ skills: [{ name: "", category: "technical", required: true }], language: "en" });
    const long = JSON.stringify({ skills: [{ name: "x".repeat(81), category: "technical", required: true }], language: "en" });
    expect(parseModelOutput(empty, jdSkillExtractionSchema).ok).toBe(false);
    expect(parseModelOutput(long, jdSkillExtractionSchema).ok).toBe(false);
  });

  it("strips_extra_fields", () => {
    const text = JSON.stringify({
      skills: [{ name: "Go", category: "technical", required: true, years: 3 }],
      language: "en",
      confidence: 1,
    });
    const outcome = parseModelOutput(text, jdSkillExtractionSchema);
    expect(outcome).toEqual({
      ok: true,
      value: { skills: [{ name: "Go", category: "technical", required: true }], language: "en" },
    });
  });
});

describe("CV skill extraction output", () => {
  it("accepts_skills_without_a_required_flag", () => {
    const text = JSON.stringify({ skills: [{ name: "Python", category: "technical" }] });
    expect(parseModelOutput(text, cvSkillExtractionSchema).ok).toBe(true);
  });

  it("rejects_a_non_array_skill_list", () => {
    expect(parseModelOutput('{"skills":"Python, SQL"}', cvSkillExtractionSchema).ok).toBe(false);
  });
});

describe("JD analysis output (prompt jd-skills.v2)", () => {
  const valid = {
    skills: [{ name: "React", category: "technical", required: true }],
    language: "vi",
    summary: ["Xây dựng giao diện web bằng React.", "Làm việc toàn thời gian tại Hà Nội."],
    job_type: "software_development",
  };

  it("accepts_a_valid_answer", () => {
    expect(parseModelOutput(JSON.stringify(valid), jdAnalysisSchema).ok).toBe(true);
  });

  it("rejects_an_answer_without_summary_or_job_type", () => {
    expect(parseModelOutput(JSON.stringify({ ...valid, summary: [] }), jdAnalysisSchema).ok).toBe(false);
    expect(parseModelOutput(JSON.stringify({ ...valid, job_type: "telesales" }), jdAnalysisSchema).ok).toBe(false);
  });

  it("rejects_more_summary_points_than_allowed", () => {
    const summary = Array.from({ length: JD_SUMMARY_MAX_POINTS + 1 }, (_, i) => `Point ${i}`);
    expect(parseModelOutput(JSON.stringify({ ...valid, summary }), jdAnalysisSchema).ok).toBe(false);
  });
});

describe("stored JD skills", () => {
  it("still_reads_extractions_made_with_prompt_v1", () => {
    const parsed = storedJdSkillsSchema.parse({ skills: [], language: "en" });
    expect(parsed.summary).toBeUndefined();
    expect(parsed.job_type).toBeUndefined();
  });
});
