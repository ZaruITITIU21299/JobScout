import { SCAM_EXCERPT_CONTEXT_CHARS, SCAM_EXCERPTS_PER_RULE, SCAM_SEVERITY_POINTS, SCAM_SUSPICIOUS_SCORE } from "@/lib/config";
import { fold, foldPattern } from "@/lib/scam/fold";
import { RULE_SET, type Rule, type RuleSet, type Severity } from "@/lib/scam/ruleConfig";
import { findSalaryMentions } from "@/lib/scam/salary";

// Deterministic rule engine (FR-4.1). Pure: no I/O, no clock, no LLM. Same input + same rule set = same result.

export type RuleOutcome = "clear" | "inconclusive" | "suspicious";

export type RuleHit = {
  ruleId: string;
  name: string;
  description: string;
  severity: Severity;
  /** Exact JD text around each match (whitespace collapsed). */
  excerpts: string[];
};

export type RuleEngineResult = {
  ruleSetVersion: string;
  hits: RuleHit[];
  score: number;
  outcome: RuleOutcome;
};

export type JobText = { title: string; jdText: string };

type Span = { start: number; end: number };

const compiled = new Map<string, RegExp>();

function regex(pattern: string): RegExp {
  let re = compiled.get(pattern);
  if (!re) {
    re = new RegExp(foldPattern(pattern), "gi");
    compiled.set(pattern, re);
  }
  return re;
}

function matches(folded: string, pattern: string): Span[] {
  return [...folded.matchAll(regex(pattern))]
    .filter((m) => m[0].length > 0)
    .map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

function firstMatch(folded: string, patterns: string[]): Span | null {
  const all = patterns.flatMap((p) => matches(folded, p)).sort((a, b) => a.start - b.start);
  return all[0] ?? null;
}

/** The original text around a match, cut at word boundaries. Always a substring of the JD (modulo spacing). */
export function excerptAround(original: string, span: Span, context = SCAM_EXCERPT_CONTEXT_CHARS): string {
  let start = Math.max(0, span.start - context);
  let end = Math.min(original.length, span.end + context);
  if (start > 0) {
    const space = original.slice(start, span.start).search(/\s/);
    if (space >= 0) start += space + 1;
  }
  if (end < original.length) {
    const tail = original.slice(span.end, end);
    const lastSpace = Math.max(tail.lastIndexOf(" "), tail.lastIndexOf("\n"));
    if (lastSpace >= 0) end = span.end + lastSpace;
  }
  return original.slice(start, end).replace(/\s+/g, " ").trim();
}

function excerpts(original: string, spans: Span[]): string[] {
  const unique: string[] = [];
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const text = excerptAround(original, span);
    if (text && !unique.includes(text)) unique.push(text);
    if (unique.length === SCAM_EXCERPTS_PER_RULE) break;
  }
  return unique;
}

/** Spans that make the rule fire, or null if it does not fire. */
function evaluateRule(rule: Rule, body: string, title: string): Span[] | null {
  switch (rule.type) {
    case "any_pattern": {
      const spans = rule.patterns.flatMap((p) => matches(body, p));
      return spans.length > 0 ? spans : null;
    }
    case "all_groups": {
      const firsts = rule.groups.map((group) => firstMatch(body, group));
      return firsts.every((s): s is Span => s !== null) ? firsts : null;
    }
    case "title_mismatch": {
      if (rule.titleExcludePatterns.some((p) => matches(title, p).length > 0)) return null;
      const matched = rule.bodyPatterns.map((p) => matches(body, p)[0]).filter((s): s is Span => Boolean(s));
      return matched.length >= rule.minBodyMatches ? matched : null;
    }
    case "salary_without_experience": {
      const noExperience = firstMatch(body, rule.noExperiencePatterns);
      if (!noExperience) return null;

      const highSalary = findSalaryMentions(body).find((mention) => {
        const minimum = mention.currency === "vnd" ? rule.minMonthlyVnd : rule.minMonthlyUsd;
        if (mention.amount < minimum) return false;
        const before = body.slice(Math.max(0, mention.start - rule.salaryContextChars), mention.start);
        return rule.salaryContextPatterns.some((p) => matches(before, p).length > 0);
      });
      const hype = firstMatch(body, rule.hypePatterns);
      const salarySpan = highSalary ?? hype;
      return salarySpan ? [salarySpan, noExperience] : null;
    }
  }
}

export function outcomeForScore(score: number): RuleOutcome {
  if (score === 0) return "clear";
  return score >= SCAM_SUSPICIOUS_SCORE ? "suspicious" : "inconclusive";
}

/** Runs every enabled rule on the JD. Each rule fires at most once; the score is the sum of severity points. */
export function evaluateRules(job: JobText, ruleSet: RuleSet = RULE_SET): RuleEngineResult {
  const original = job.jdText.normalize("NFC");
  const body = fold(original);
  const title = fold(job.title.normalize("NFC"));

  const hits: RuleHit[] = [];
  for (const rule of ruleSet.rules) {
    if (!rule.enabled) continue;
    const spans = evaluateRule(rule, body, title);
    if (!spans) continue;
    hits.push({
      ruleId: rule.id,
      name: rule.name,
      description: rule.description,
      severity: rule.severity,
      excerpts: excerpts(original, spans),
    });
  }

  const score = hits.reduce((sum, hit) => sum + SCAM_SEVERITY_POINTS[hit.severity], 0);
  return { ruleSetVersion: ruleSet.version, hits, score, outcome: outcomeForScore(score) };
}
