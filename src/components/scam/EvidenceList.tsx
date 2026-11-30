import type { Evidence } from "@/lib/scam/aggregator";
import { ruleLabel } from "@/lib/scam/riskLabels";

const SOURCE_LABELS: Record<Evidence["source"], string> = {
  rule: "Rule",
  llm: "AI analysis",
  community: "Community flags",
  blacklist: "Blacklist",
};

const SEVERITY_LABELS: Record<Evidence["severity"], string> = {
  low: "weak sign",
  medium: "moderate sign",
  high: "strong sign",
};

const SEVERITY_CLASSES: Record<Evidence["severity"], string> = {
  low: "border-border text-muted",
  medium: "border-caution text-caution",
  high: "border-danger text-danger",
};

/** Every piece of evidence behind a verdict (FR-4.5): source, reason, exact JD text, strength, AI confidence. */
export function EvidenceList({ evidence }: { evidence: Evidence[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {evidence.map((item, index) => (
        <li key={`${item.source}-${item.ruleId ?? index}`} className="flex flex-col gap-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs uppercase tracking-wider text-muted">
              {SOURCE_LABELS[item.source]}
              {item.ruleId ? ` ${[item.ruleId, ruleLabel(item.ruleId)].filter(Boolean).join(" · ")}` : ""}
            </span>
            <span className={`border px-1.5 font-mono text-xs uppercase tracking-wider ${SEVERITY_CLASSES[item.severity]}`}>
              {SEVERITY_LABELS[item.severity]}
            </span>
            {item.confidence !== undefined ? (
              <span className="font-mono text-xs text-muted">AI confidence {Math.round(item.confidence * 100)}%</span>
            ) : null}
          </p>
          <p>{item.summary}</p>
          {item.excerpt ? (
            <blockquote className="border-l-2 border-border pl-3 text-sm text-muted">
              <span className="sr-only">Text from the job description: </span>“{item.excerpt}”
            </blockquote>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
