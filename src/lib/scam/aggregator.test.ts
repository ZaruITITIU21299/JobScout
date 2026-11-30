import { describe, expect, it } from "vitest";
import { aggregate, llmDecision, type LlmSignal } from "@/lib/scam/aggregator";
import type { RuleEngineResult, RuleHit } from "@/lib/scam/engine";
import type { ScamAnalysis } from "@/lib/scam/llmSchema";

const JD = "Ứng viên cần đóng phí đào tạo. Thu nhập thụ động cực tốt.";

const hit = (ruleId: string, severity: RuleHit["severity"]): RuleHit => ({
  ruleId,
  name: ruleId,
  description: `${ruleId} description`,
  severity,
  excerpts: [`${ruleId} excerpt`],
});

const rules = (outcome: RuleEngineResult["outcome"], hits: RuleHit[] = []): RuleEngineResult => ({
  ruleSetVersion: "rules.v1",
  hits,
  score: hits.length,
  outcome,
});

const analysis = (deceptive: number, mlm = 0, excerpt = "đóng phí đào tạo"): ScamAnalysis => ({
  deceptive_probability: deceptive,
  mlm_probability: mlm,
  reasons: [{ summary: "Asks for a fee.", excerpt }],
});

const llm = (a: ScamAnalysis): LlmSignal => ({ status: "succeeded", analysis: a });
const notInvoked: LlmSignal = { status: "not_invoked" };

describe("aggregate", () => {
  it("blacklist_hit_means_scam_even_when_rules_are_clear", () => {
    const result = aggregate({
      jdText: JD,
      rules: rules("clear"),
      llm: notInvoked,
      blacklist: [{ entryType: "company", reason: "Reported fake company" }],
    });
    expect(result.verdict).toBe("scam");
    expect(result.evidence[0]).toMatchObject({ source: "blacklist", severity: "high" });
    expect(result.evidence[0].summary).toContain("Reported fake company");
  });

  it("suspicious_rules_with_a_high_hit_mean_scam", () => {
    const result = aggregate({ jdText: JD, rules: rules("suspicious", [hit("R01", "high")]), llm: notInvoked, blacklist: [] });
    expect(result.verdict).toBe("scam");
    expect(result.evidence).toEqual([
      { source: "rule", ruleId: "R01", summary: "R01 description", excerpt: "R01 excerpt", severity: "high" },
    ]);
  });

  it("suspicious_rules_without_a_high_hit_mean_misleading", () => {
    const result = aggregate({
      jdText: JD,
      rules: rules("suspicious", [hit("R03", "medium"), hit("R11", "low")]),
      llm: notInvoked,
      blacklist: [],
    });
    expect(result.verdict).toBe("misleading");
  });

  it("clear_rules_mean_genuine_with_no_evidence", () => {
    const result = aggregate({ jdText: JD, rules: rules("clear"), llm: notInvoked, blacklist: [] });
    expect(result).toEqual({ verdict: "genuine", evidence: [], llmProbability: null });
  });

  it.each([
    [0.7, 0, "scam"],
    [0.2, 0.85, "scam"],
    [0.4, 0, "misleading"],
    [0.69, 0, "misleading"],
    [0.39, 0.1, "genuine"],
  ])("inconclusive_rules_use_ai_probability_%f_%f_to_give_%s", (deceptive, mlm, verdict) => {
    const result = aggregate({ jdText: JD, rules: rules("inconclusive", [hit("R12", "low")]), llm: llm(analysis(deceptive, mlm)), blacklist: [] });
    expect(result.verdict).toBe(verdict);
    expect(result.llmProbability).toBe(Math.max(deceptive, mlm));
  });

  it("inconclusive_rules_without_an_ai_result_mean_unknown_and_keep_rule_evidence", () => {
    for (const signal of [{ status: "failed", errorCode: "timeout" }, { status: "pending" }] as LlmSignal[]) {
      const result = aggregate({ jdText: JD, rules: rules("inconclusive", [hit("R12", "low")]), llm: signal, blacklist: [] });
      expect(result.verdict).toBe("unknown");
      expect(result.evidence.map((e) => e.source)).toEqual(["rule"]);
    }
  });

  it("keeps_ai_evidence_next_to_rule_evidence_with_its_confidence", () => {
    const result = aggregate({ jdText: JD, rules: rules("inconclusive", [hit("R12", "low")]), llm: llm(analysis(0.82)), blacklist: [] });
    expect(result.evidence.map((e) => e.source)).toEqual(["rule", "llm"]);
    expect(result.evidence[1]).toMatchObject({ severity: "high", confidence: 0.82, excerpt: "đóng phí đào tạo" });
  });

  it("drops_ai_excerpts_that_do_not_appear_in_the_jd", () => {
    const result = aggregate({
      jdText: JD,
      rules: rules("inconclusive", [hit("R12", "low")]),
      llm: llm(analysis(0.5, 0, "Pay 2 million to start")),
      blacklist: [],
    });
    const aiEvidence = result.evidence.find((e) => e.source === "llm");
    expect(aiEvidence?.summary).toBe("Asks for a fee.");
    expect(aiEvidence).not.toHaveProperty("excerpt");
  });
});

describe("llmDecision", () => {
  it("asks_the_ai_only_when_rules_are_inconclusive", () => {
    expect(llmDecision(rules("inconclusive", [hit("R12", "low")]), false).invoke).toBe(true);
    expect(llmDecision(rules("clear"), false)).toEqual({ invoke: false, reason: "rules_clear: score 0" });
    expect(llmDecision(rules("suspicious", [hit("R01", "high")]), false).invoke).toBe(false);
  });

  it("does_not_ask_the_ai_for_blacklisted_posts", () => {
    expect(llmDecision(rules("inconclusive", [hit("R12", "low")]), true)).toEqual({
      invoke: false,
      reason: "blacklisted: verdict decided by the blacklist",
    });
  });
});
