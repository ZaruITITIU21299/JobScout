import { describe, expect, it } from "vitest";
import type { Evidence } from "@/lib/scam/aggregator";
import type { ScamAnalysis } from "@/lib/scam/llmSchema";
import { riskLabels, ruleLabel } from "@/lib/scam/riskLabels";

const rule = (ruleId: string, severity: Evidence["severity"]): Evidence => ({
  source: "rule",
  ruleId,
  summary: `${ruleId} description`,
  severity,
});

const llmEvidence: Evidence = { source: "llm", summary: "Vague duties.", severity: "high", confidence: 0.8 };

const analysis = (deceptive: number, mlm: number): ScamAnalysis => ({
  deceptive_probability: deceptive,
  mlm_probability: mlm,
  reasons: [],
});

describe("riskLabels", () => {
  it("names each rule's risk, strongest first", () => {
    expect(riskLabels([rule("R11", "low"), rule("R03", "medium"), rule("R01", "high")], null)).toEqual([
      "Possible upfront fee",
      "Possible bait-and-switch",
      "Possible pressure tactics",
    ]);
  });

  it("keeps acronyms in upper case", () => {
    expect(riskLabels([rule("R04", "high")], null)).toEqual(["Possible MLM recruiting"]);
  });

  it("lists a label once even when several pieces of evidence give it", () => {
    expect(riskLabels([llmEvidence, { ...llmEvidence, summary: "Other reason." }], analysis(0.8, 0.1))).toEqual([
      "Possible deceptive job post",
    ]);
  });

  it("puts a blacklist hit before rules of the same strength and states it as a fact", () => {
    const blacklist: Evidence = {
      source: "blacklist",
      summary: "This company is on the JobScout blacklist: Reported fake company",
      severity: "high",
    };
    expect(riskLabels([rule("R01", "high"), blacklist], null)).toEqual(["Blacklisted company", "Possible upfront fee"]);
  });

  it("uses the AI's stronger signal when only the AI found something", () => {
    expect(riskLabels([llmEvidence], analysis(0.3, 0.9))).toEqual(["Possible MLM recruiting"]);
    expect(riskLabels([llmEvidence], analysis(0.9, 0.3))).toEqual(["Possible deceptive job post"]);
  });

  it("falls back to a neutral label for a rule that is no longer in the rule set", () => {
    expect(riskLabels([rule("R99", "high")], null)).toEqual(["Possible warning sign"]);
    expect(ruleLabel("R99")).toBeNull();
  });
});
