import { describe, expect, it } from "vitest";
import { parseModelOutput } from "@/lib/llm/structured";
import { excerptAppearsIn } from "@/lib/scam/excerpts";
import { scamAnalysisSchema } from "@/lib/scam/llmSchema";

const valid = {
  deceptive_probability: 0.8,
  mlm_probability: 0.1,
  reasons: [{ summary: "Asks for a fee.", excerpt: "đóng phí" }],
};

describe("scam analysis output", () => {
  it("accepts_a_valid_answer", () => {
    expect(parseModelOutput(JSON.stringify(valid), scamAnalysisSchema).ok).toBe(true);
  });

  it("accepts_no_reasons", () => {
    const text = JSON.stringify({ deceptive_probability: 0.05, mlm_probability: 0, reasons: [] });
    expect(parseModelOutput(text, scamAnalysisSchema).ok).toBe(true);
  });

  it("rejects_malformed_json", () => {
    expect(parseModelOutput("{deceptive_probability: 0.8}", scamAnalysisSchema).ok).toBe(false);
  });

  it("rejects_a_missing_probability", () => {
    const missing = { deceptive_probability: valid.deceptive_probability, reasons: valid.reasons };
    expect(parseModelOutput(JSON.stringify(missing), scamAnalysisSchema).ok).toBe(false);
  });

  it("rejects_probabilities_outside_0_to_1", () => {
    expect(parseModelOutput(JSON.stringify({ ...valid, deceptive_probability: 80 }), scamAnalysisSchema).ok).toBe(false);
    expect(parseModelOutput(JSON.stringify({ ...valid, mlm_probability: -0.1 }), scamAnalysisSchema).ok).toBe(false);
  });

  it("rejects_more_than_five_reasons", () => {
    const reasons = Array.from({ length: 6 }, () => valid.reasons[0]);
    expect(parseModelOutput(JSON.stringify({ ...valid, reasons }), scamAnalysisSchema).ok).toBe(false);
  });

  it("strips_extra_fields", () => {
    const outcome = parseModelOutput(JSON.stringify({ ...valid, verdict: "scam" }), scamAnalysisSchema);
    expect(outcome).toEqual({ ok: true, value: valid });
  });
});

describe("excerptAppearsIn", () => {
  const jd = "Ứng viên cần   đóng phí đào tạo\ntrước khi nhận việc.";

  it("finds_quotes_ignoring_case_accents_spacing_and_quote_marks", () => {
    expect(excerptAppearsIn(jd, "đóng phí đào tạo trước")).toBe(true);
    expect(excerptAppearsIn(jd, "“DONG PHI dao tao”")).toBe(true);
  });

  it("rejects_paraphrases_and_empty_quotes", () => {
    expect(excerptAppearsIn(jd, "phải trả phí đào tạo")).toBe(false);
    expect(excerptAppearsIn(jd, "")).toBe(false);
  });
});
