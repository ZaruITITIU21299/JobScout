import { describe, expect, it } from "vitest";
import { allScenarios, formatReport } from "@/lib/trust/scenarios";
import { runScenario, type ScenarioResult } from "@/lib/trust/simulation";

// Simulated attacks (thesis evidence). Expected values follow from the approved thresholds:
// H1 >= 5 flags / 10 min, H2 >= 3 accounts younger than 9 days / 5 min, H3 > 10 flags and < 5 logins,
// 5 flags per hour, 20 per day, warning at weight 0.5.

const results = new Map<string, ScenarioResult>(allScenarios().map((s) => [s.name, runScenario(s)]));
const result = (name: string) => {
  const r = results.get(name);
  if (!r) throw new Error(`missing scenario ${name}`);
  return r;
};

describe("attack scenarios", () => {
  it("freezes a sybil burst completely and watchlists every account", () => {
    const r = result("Sybil burst");
    expect(r.outcomes).toMatchObject({ counted: 0, frozen: 12 });
    expect(r.events.map((e) => e.heuristic)).toEqual(["H2", "H1"]);
    expect(r.targets[0]).toMatchObject({ weight: 0, warning: false });
    expect(r.watchlisted).toHaveLength(12);
    expect(Object.values(r.trust).every((t) => t === 0.05)).toBe(true);
  });

  it("rate-limits rapid-fire flagging and marks the account's flags low quality", () => {
    const r = result("Rapid-fire flagging");
    expect(r.outcomes).toMatchObject({ counted: 0, low_quality: 20, rate_limited: 20 });
    expect(r.events.map((e) => e.heuristic)).toEqual(["H3"]);
    expect(r.targets.every((t) => t.weight === 0)).toBe(true);
  });

  it("keeps only one flag per account and target", () => {
    const r = result("Repeated flags on one job");
    expect(r.outcomes).toMatchObject({ counted: 1, duplicate: 9 });
    expect(r.targets[0].warning).toBe(false);
  });

  it("does not catch a slow attack by month-old accounts (known limitation, needs admin review)", () => {
    const r = result("Coordinated slow attack");
    expect(r.events).toEqual([]);
    expect(r.outcomes.counted).toBe(6);
    // 6 month-old accounts at Trust 0.545 and diminishing exponent 0.75.
    expect(r.targets[0]).toMatchObject({ weight: 1.542, warning: true });
  });
});

describe("control scenarios", () => {
  it("lets honest reports from established users raise a warning", () => {
    const r = result("Honest reports (control)");
    expect(r.events).toEqual([]);
    // 3 established users at Bayesian Trust 0.905, after diminishing aggregation.
    expect(r.targets[0]).toMatchObject({ counted: 3, weight: 1.963, warning: true });
  });

  it("freezes an honest burst for admin review (false positive of H1)", () => {
    const r = result("Honest burst (false-positive check)");
    expect(r.events.map((e) => e.heuristic)).toEqual(["H1"]);
    expect(r.targets[0]).toMatchObject({ counted: 0, frozen: 6, warning: false });
    expect(r.watchlisted).toEqual([]);
  });
});

it("formats one table row per scenario", () => {
  const table = formatReport([...results.values()]);
  expect(table.split("\n")).toHaveLength(2 + results.size);
  expect(table).toContain("| Sybil burst | 12 | 0 | 12 |");
});
