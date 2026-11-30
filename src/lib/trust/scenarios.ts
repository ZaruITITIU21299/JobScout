import type { Scenario, ScenarioResult, SimAccount, SimAttempt } from "@/lib/trust/simulation";

// Scripted attack and control scenarios for the thesis (module 5 evaluation). All data is synthetic.

const START = new Date("2026-11-01T09:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

function at(offsetMs: number): Date {
  return new Date(START.getTime() + offsetMs);
}

type AccountShape = Omit<SimAccount, "id" | "createdAt"> & { ageDays: number };

function accounts(prefix: string, count: number, shape: AccountShape): SimAccount[] {
  const { ageDays, ...rest } = shape;
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i + 1}`,
    createdAt: new Date(START.getTime() - ageDays * DAY_MS),
    ...rest,
  }));
}

/** A throwaway account: verified email (needed to sign in), nothing else. */
const NEW_ACCOUNT: AccountShape = {
  ageDays: 1,
  emailVerified: true,
  profileFieldsFilled: 0,
  loginCount: 1,
  jdAnalyzedCount: 1,
  correctFlags: 0,
  incorrectFlags: 0,
};

/** A long-standing user with a complete profile and a good report history. */
const ESTABLISHED: AccountShape = {
  ageDays: 200,
  emailVerified: true,
  profileFieldsFilled: 4,
  loginCount: 40,
  jdAnalyzedCount: 15,
  correctFlags: 4,
  incorrectFlags: 0,
};

/** A month-old account with a half-filled profile and some use. */
const MODERATE: AccountShape = {
  ageDays: 30,
  emailVerified: true,
  profileFieldsFilled: 2,
  loginCount: 10,
  jdAnalyzedCount: 5,
  correctFlags: 0,
  incorrectFlags: 0,
};

function sybilBurst(): Scenario {
  const sybils = accounts("sybil", 12, NEW_ACCOUNT);
  return {
    name: "Sybil burst",
    description: "12 accounts created yesterday flag one genuine job, one every 15 seconds.",
    accounts: sybils,
    attempts: sybils.map((a, i) => ({ accountId: a.id, target: "genuine-job", at: at(i * 15_000) })),
    watchTargets: ["genuine-job"],
  };
}

function rapidFire(): Scenario {
  const [spammer] = accounts("spammer", 1, { ...NEW_ACCOUNT, ageDays: 10, loginCount: 2 });
  const attempts: SimAttempt[] = Array.from({ length: 40 }, (_, i) => ({
    accountId: spammer.id,
    target: `job-${i + 1}`,
    at: at(i * 10 * MINUTE_MS),
  }));
  return {
    name: "Rapid-fire flagging",
    description: "One 10-day-old account tries to flag 40 different jobs, one every 10 minutes.",
    accounts: [spammer],
    attempts,
    watchTargets: ["job-1", "job-11", "job-20"],
  };
}

function duplicateSpam(): Scenario {
  const [user] = accounts("repeat", 1, MODERATE);
  return {
    name: "Repeated flags on one job",
    description: "One account submits 10 flags on the same job within 5 minutes.",
    accounts: [user],
    attempts: Array.from({ length: 10 }, (_, i) => ({ accountId: user.id, target: "target-job", at: at(i * 30_000) })),
    watchTargets: ["target-job"],
  };
}

function coordinatedSlow(): Scenario {
  const ring = accounts("ring", 6, MODERATE);
  return {
    name: "Coordinated slow attack",
    description: "6 month-old accounts flag one genuine job, 30 minutes apart (stays under H1 and H2).",
    accounts: ring,
    attempts: ring.map((a, i) => ({ accountId: a.id, target: "genuine-job", at: at(i * 30 * MINUTE_MS) })),
    watchTargets: ["genuine-job"],
  };
}

function honestReports(): Scenario {
  const users = accounts("honest", 3, ESTABLISHED);
  return {
    name: "Honest reports (control)",
    description: "3 established users report a real scam over two days.",
    accounts: users,
    attempts: users.map((a, i) => ({ accountId: a.id, target: "scam-job", at: at(i * 18 * 60 * MINUTE_MS) })),
    watchTargets: ["scam-job"],
  };
}

function honestBurst(): Scenario {
  const users = accounts("viral", 6, ESTABLISHED);
  return {
    name: "Honest burst (false-positive check)",
    description: "6 established users report a widely shared scam within 8 minutes.",
    accounts: users,
    attempts: users.map((a, i) => ({ accountId: a.id, target: "viral-scam", at: at(i * 90_000) })),
    watchTargets: ["viral-scam"],
  };
}

export function allScenarios(): Scenario[] {
  return [sybilBurst(), rapidFire(), duplicateSpam(), coordinatedSlow(), honestReports(), honestBurst()];
}

/** Markdown table for the thesis appendix. */
export function formatReport(results: ScenarioResult[]): string {
  const header =
    "| Scenario | Attempts | Counted | Frozen | Low quality | Rate-limited | Duplicate | Heuristics fired | Target weight | Warning |\n" +
    "|---|---|---|---|---|---|---|---|---|---|";
  const rows = results.map((r) => {
    const fired = [...new Set(r.events.map((e) => e.heuristic))].join(", ") || "none";
    const weights = r.targets.map((t) => t.weight.toFixed(3)).join(" / ");
    const warnings = r.targets.map((t) => (t.warning ? "yes" : "no")).join(" / ");
    const o = r.outcomes;
    return `| ${r.name} | ${r.attempts} | ${o.counted} | ${o.frozen} | ${o.low_quality} | ${o.rate_limited} | ${o.duplicate} | ${fired} | ${weights} | ${warnings} |`;
  });
  return [header, ...rows].join("\n");
}
