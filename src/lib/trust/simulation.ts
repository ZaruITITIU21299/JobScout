import { PROFILE_FIELD_COUNT } from "@/lib/trust/profile";
import { detectAnomalies, type AnomalySignal, type Heuristic, type TargetFlag } from "@/lib/trust/anomaly";
import { countFlags, flagRateDecision } from "@/lib/trust/rateLimit";
import {
  accountAgeDays,
  anomalyPenalties,
  computeTrustScore,
  isCommunityWarning,
  targetWeight,
  type AnomalyMembership,
} from "@/lib/trust/trustScore";

// In-memory model of the flag pipeline (rate limit, one flag per target, H1-H3, Trust Score, weight).
// It calls the same pure functions as the server code; only storage is replaced by arrays.

export type SimAccount = {
  id: string;
  createdAt: Date;
  emailVerified: boolean;
  profileFieldsFilled: number;
  loginCount: number;
  jdAnalyzedCount: number;
  correctFlags: number;
  incorrectFlags: number;
};

export type SimAttempt = { accountId: string; target: string; at: Date };

export type Scenario = {
  name: string;
  description: string;
  accounts: SimAccount[];
  attempts: SimAttempt[];
  /** Targets whose final weight is reported (e.g. the attacked JD). */
  watchTargets: string[];
};

export type SimOutcome = "counted" | "frozen" | "low_quality" | "duplicate" | "rate_limited";

export type SimEvent = { heuristic: Heuristic; at: Date; details: AnomalySignal["details"] };

export type TargetReport = { target: string; weight: number; warning: boolean; counted: number; frozen: number };

export type ScenarioResult = {
  name: string;
  attempts: number;
  outcomes: Record<SimOutcome, number>;
  events: SimEvent[];
  targets: TargetReport[];
  watchlisted: string[];
  trust: Record<string, number>;
};

type SimFlag = {
  id: string;
  reporterId: string;
  target: string;
  status: "active" | "frozen" | "rejected";
  lowQuality: boolean;
  createdAt: Date;
};

type OpenEvent = { heuristic: Heuristic; key: string };

export function runScenario(scenario: Scenario): ScenarioResult {
  const accounts = new Map(scenario.accounts.map((a) => [a.id, a]));
  const flags: SimFlag[] = [];
  const events: SimEvent[] = [];
  const openEvents: OpenEvent[] = [];
  const memberships = new Map<string, AnomalyMembership[]>();
  const rejected: Record<"duplicate" | "rate_limited", number> = { duplicate: 0, rate_limited: 0 };

  const addMembership = (userId: string, action: AnomalyMembership["action"], at: Date) => {
    const list = memberships.get(userId) ?? [];
    list.push({ action, eventCreatedAt: at, resolution: null });
    memberships.set(userId, list);
  };

  // Like the server: an open event of the same heuristic and target (or user, for H3) absorbs new flags.
  const recordEvent = (signal: AnomalySignal, key: string, at: Date): boolean => {
    if (openEvents.some((e) => e.heuristic === signal.heuristic && e.key === key)) return false;
    openEvents.push({ heuristic: signal.heuristic, key });
    events.push({ heuristic: signal.heuristic, at, details: signal.details });
    return true;
  };

  const attempts = [...scenario.attempts].sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const [index, attempt] of attempts.entries()) {
    const account = accounts.get(attempt.accountId);
    if (!account) throw new Error(`unknown account ${attempt.accountId}`);
    const own = flags.filter((f) => f.reporterId === account.id);

    if (!flagRateDecision(countFlags(own.map((f) => f.createdAt), attempt.at)).allowed) {
      rejected.rate_limited++;
      continue;
    }
    if (own.some((f) => f.target === attempt.target)) {
      rejected.duplicate++;
      continue;
    }

    flags.push({
      id: `f${index}`,
      reporterId: account.id,
      target: attempt.target,
      status: "active",
      lowQuality: false,
      createdAt: attempt.at,
    });

    const targetFlags: TargetFlag[] = flags
      .filter((f) => f.target === attempt.target)
      .map((f) => ({
        id: f.id,
        reporterId: f.reporterId,
        reporterAccountAgeDays: accountAgeDays(accounts.get(f.reporterId)!.createdAt, attempt.at),
        status: f.status,
        createdAt: f.createdAt,
      }));
    const ownNow = flags.filter((f) => f.reporterId === account.id);
    const signals = detectAnomalies({
      now: attempt.at,
      targetFlags,
      reporter: {
        userId: account.id,
        totalFlags: ownNow.length,
        loginCount: account.loginCount,
        hasActivity: account.jdAnalyzedCount > 0,
        flagIdsNotLowQuality: ownNow.filter((f) => !f.lowQuality).map((f) => f.id),
      },
    });

    for (const signal of signals) {
      if (signal.heuristic === "H3") {
        const created = recordEvent(signal, signal.accuracyResetUserId, attempt.at);
        if (created) addMembership(signal.accuracyResetUserId, "accuracy_reset", attempt.at);
        for (const f of flags) if (signal.lowQualityFlagIds.includes(f.id)) f.lowQuality = true;
        continue;
      }
      const created = recordEvent(signal, attempt.target, attempt.at);
      for (const f of flags) if (signal.freezeFlagIds.includes(f.id)) f.status = "frozen";
      if (signal.heuristic === "H2" && created) {
        for (const userId of signal.watchlistUserIds) addMembership(userId, "watchlisted", attempt.at);
      } else if (signal.heuristic === "H2") {
        // later flags in an open H2 event: watchlist reporters not yet on it
        for (const userId of signal.watchlistUserIds) {
          if (!(memberships.get(userId) ?? []).some((m) => m.action === "watchlisted")) {
            addMembership(userId, "watchlisted", attempt.at);
          }
        }
      }
    }
  }

  const end = attempts.length > 0 ? attempts[attempts.length - 1].at : new Date();
  const trust: Record<string, number> = {};
  for (const account of scenario.accounts) {
    const penalties = anomalyPenalties(memberships.get(account.id) ?? []);
    trust[account.id] = computeTrustScore(
      {
        emailVerified: account.emailVerified,
        profileFieldsFilled: account.profileFieldsFilled,
        profileFieldsTotal: PROFILE_FIELD_COUNT,
        accountCreatedAt: account.createdAt,
        correctFlags: account.correctFlags,
        incorrectFlags: account.incorrectFlags,
        accuracyReset: penalties.accuracyReset,
        loginCount: account.loginCount,
        jdAnalyzedCount: account.jdAnalyzedCount,
        watchlistUntil: penalties.watchlistUntil,
      },
      end,
    ).score;
  }

  const outcomes: Record<SimOutcome, number> = { counted: 0, frozen: 0, low_quality: 0, ...rejected };
  for (const f of flags) {
    if (f.status === "frozen") outcomes.frozen++;
    else if (f.lowQuality) outcomes.low_quality++;
    else outcomes.counted++;
  }

  const targets = scenario.watchTargets.map((target) => {
    const onTarget = flags.filter((f) => f.target === target);
    const weight = targetWeight(
      onTarget.map((f) => ({ status: f.status, lowQuality: f.lowQuality, reporterTrust: trust[f.reporterId] })),
    );
    return {
      target,
      weight,
      warning: isCommunityWarning(weight),
      counted: onTarget.filter((f) => f.status === "active" && !f.lowQuality).length,
      frozen: onTarget.filter((f) => f.status === "frozen").length,
    };
  });

  const watchlisted = [...memberships.entries()]
    .filter(([, list]) => list.some((m) => m.action === "watchlisted"))
    .map(([userId]) => userId);

  return { name: scenario.name, attempts: attempts.length, outcomes, events, targets, watchlisted, trust };
}
