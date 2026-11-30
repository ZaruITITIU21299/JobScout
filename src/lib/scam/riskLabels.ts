import { BLACKLIST_LABELS, type Evidence } from "@/lib/scam/aggregator";
import type { ScamAnalysis } from "@/lib/scam/llmSchema";
import { RULE_SET, type Severity } from "@/lib/scam/ruleConfig";

// Names the specific risk behind a warning ("Possible upfront fee") instead of a generic "possible scam".
// Labels are looked up from the current rule set, so older assessments get them too.

const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
const SOURCE_RANK: Record<Evidence["source"], number> = { blacklist: 0, rule: 1, community: 2, llm: 3 };

const BLACKLIST_RISK_LABELS: Record<keyof typeof BLACKLIST_LABELS, string> = {
  company: "Blacklisted company",
  job_posting: "Blacklisted job post",
  domain: "Blacklisted website",
};

const RULE_LABELS = new Map(RULE_SET.rules.map((rule) => [rule.id, rule.label]));

/** Short rule label, e.g. "Upfront fee", or null for a rule that is no longer in the rule set. */
export function ruleLabel(ruleId: string): string | null {
  return RULE_LABELS.get(ruleId) ?? null;
}

/** "Upfront fee" -> "Possible upfront fee"; acronyms such as "MLM recruiting" keep their case. */
function possible(label: string): string {
  return `Possible ${/^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1)}`;
}

function blacklistLabel(summary: string): string {
  const entry = (Object.keys(BLACKLIST_LABELS) as (keyof typeof BLACKLIST_LABELS)[]).find((key) =>
    summary.startsWith(BLACKLIST_LABELS[key]),
  );
  return entry ? BLACKLIST_RISK_LABELS[entry] : "Blacklisted";
}

function llmLabel(llmResult: ScamAnalysis | null): string {
  if (llmResult && llmResult.mlm_probability >= llmResult.deceptive_probability) return possible("MLM recruiting");
  return possible("Deceptive job post");
}

function labelFor(item: Evidence, llmResult: ScamAnalysis | null): string {
  switch (item.source) {
    case "blacklist":
      return blacklistLabel(item.summary);
    case "rule": {
      const label = item.ruleId ? ruleLabel(item.ruleId) : null;
      return label ? possible(label) : "Possible warning sign";
    }
    case "llm":
      return llmLabel(llmResult);
    case "community":
      return "Reported by users";
  }
}

/** De-duplicated risk labels behind a verdict, strongest first. */
export function riskLabels(evidence: Evidence[], llmResult: ScamAnalysis | null): string[] {
  const ordered = [...evidence].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || SOURCE_RANK[a.source] - SOURCE_RANK[b.source],
  );
  return [...new Set(ordered.map((item) => labelFor(item, llmResult)))];
}
