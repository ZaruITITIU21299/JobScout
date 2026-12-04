import { describe, expect, it } from "vitest";
import {
  anomalyPenalties,
  computeTrustScore,
  evidenceReasons,
  evidenceStrength,
  flagAccuracyScore,
  flagWeight,
  isCommunityWarning,
  targetWeight,
  type TrustInputs,
} from "@/lib/trust/trustScore";

const NOW = new Date("2026-11-19T12:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

const established: TrustInputs = {
  emailVerified: true,
  profileFieldsFilled: 4,
  profileFieldsTotal: 4,
  accountCreatedAt: daysAgo(200),
  correctFlags: 4,
  incorrectFlags: 0,
  accuracyReset: false,
  loginCount: 40,
  jdAnalyzedCount: 15,
  watchlistUntil: null,
};

describe("computeTrustScore", () => {
  it("sums the weighted components (FR-1.6)", () => {
    // 0.25 + 0.20 + 0.15 + 0.20 * 0.75 (4/0 Bayesian prior) + 0.10 * 0.8 + 0.10 * 0.75
    const result = computeTrustScore(established, NOW);
    expect(result.score).toBe(0.905);
    expect(result.caps).toEqual([]);
    expect(result.components).toEqual({
      emailVerified: 1,
      profileCompletion: 1,
      accountAge: 1,
      flagAccuracy: 0.75,
      activity: 0.8,
      contribution: 0.75,
    });
  });

  it("scores a month-old, half-complete account", () => {
    // 0.25 + 0.20 * 0.5 + 0.15 * (30/90) + 0.20 * 0.5 (default) + 0.10 * 0.2 + 0.10 * 0.25
    const result = computeTrustScore(
      { ...established, profileFieldsFilled: 2, accountCreatedAt: daysAgo(30), correctFlags: 0, loginCount: 10, jdAnalyzedCount: 5 },
      NOW,
    );
    expect(result.score).toBe(0.545);
  });

  it("caps accounts younger than 7 days at 0.15", () => {
    const result = computeTrustScore({ ...established, accountCreatedAt: daysAgo(6.9) }, NOW);
    expect(result.score).toBe(0.15);
    expect(result.caps).toEqual(["new_account"]);
    expect(result.uncapped).toBeGreaterThan(0.15);
  });

  it("does not cap a 7-day-old account", () => {
    expect(computeTrustScore({ ...established, accountCreatedAt: daysAgo(7) }, NOW).caps).toEqual([]);
  });

  it("caps watchlisted accounts at 0.05 until the watchlist ends", () => {
    expect(computeTrustScore({ ...established, watchlistUntil: daysAgo(-1) }, NOW)).toMatchObject({
      score: 0.05,
      caps: ["anomaly_watchlist"],
    });
    expect(computeTrustScore({ ...established, watchlistUntil: daysAgo(1) }, NOW).caps).toEqual([]);
  });

  it("applies both caps to a new watchlisted account", () => {
    const result = computeTrustScore({ ...established, accountCreatedAt: daysAgo(1), watchlistUntil: daysAgo(-29) }, NOW);
    expect(result.score).toBe(0.05);
    expect(result.caps).toEqual(["new_account", "anomaly_watchlist"]);
  });

  it("never exceeds 1 and never goes below 0", () => {
    const max = computeTrustScore({ ...established, loginCount: 500, jdAnalyzedCount: 500 }, NOW);
    expect(max.score).toBeLessThanOrEqual(1);
    const min = computeTrustScore(
      {
        ...established,
        emailVerified: false,
        profileFieldsFilled: 0,
        accountCreatedAt: NOW,
        accuracyReset: true,
        loginCount: 0,
        jdAnalyzedCount: 0,
      },
      NOW,
    );
    expect(min.score).toBe(0);
  });

  it("treats a missing profile field total as 0 completion", () => {
    expect(computeTrustScore({ ...established, profileFieldsTotal: 0 }, NOW).components.profileCompletion).toBe(0);
  });
});

describe("flagAccuracyScore", () => {
  it("shrinks small samples toward the Beta prior", () => {
    expect(flagAccuracyScore(0, 0, false)).toBe(0.5);
    expect(flagAccuracyScore(4, 0, false)).toBeCloseTo(6 / 8);
  });

  it("becomes more confident as reviewed evidence grows", () => {
    expect(flagAccuracyScore(20, 2, false)).toBeCloseTo(22 / 26);
    expect(flagAccuracyScore(0, 3, false)).toBeCloseTo(2 / 7);
  });
});

describe("anomalyPenalties", () => {
  const event = daysAgo(2);

  it("keeps penalties of open and confirmed events", () => {
    const result = anomalyPenalties([
      { action: "watchlisted", eventCreatedAt: event, resolution: null },
      { action: "accuracy_reset", eventCreatedAt: event, resolution: "confirmed" },
    ]);
    expect(result.accuracyReset).toBe(true);
    expect(result.watchlistUntil).toEqual(new Date(event.getTime() + 30 * DAY_MS));
  });

  it("drops penalties of false alarms", () => {
    expect(
      anomalyPenalties([
        { action: "watchlisted", eventCreatedAt: event, resolution: "false_alarm" },
        { action: "accuracy_reset", eventCreatedAt: event, resolution: "false_alarm" },
      ]),
    ).toEqual({ accuracyReset: false, watchlistUntil: null });
  });

  it("uses the latest watchlist end", () => {
    const later = daysAgo(1);
    const result = anomalyPenalties([
      { action: "watchlisted", eventCreatedAt: event, resolution: null },
      { action: "watchlisted", eventCreatedAt: later, resolution: null },
    ]);
    expect(result.watchlistUntil).toEqual(new Date(later.getTime() + 30 * DAY_MS));
  });
});

describe("flag weight (FR-5.3)", () => {
  it("is the square of the Trust Score", () => {
    expect(flagWeight(0.9)).toBeCloseTo(0.81);
    expect(flagWeight(0.1)).toBeCloseTo(0.01);
  });

  it("sums only active flags that are not low quality", () => {
    expect(
      targetWeight([
        { status: "active", lowQuality: false, reporterTrust: 0.9 },
        { status: "active", lowQuality: false, reporterTrust: 0.5 },
        { status: "frozen", lowQuality: false, reporterTrust: 1 },
        { status: "rejected", lowQuality: false, reporterTrust: 1 },
        { status: "active", lowQuality: true, reporterTrust: 1 },
        { status: "active", lowQuality: false, reporterTrust: null },
      ]),
    ).toBe(1.045);
  });

  it("warns at a total weight of 0.5", () => {
    expect(isCommunityWarning(0.5)).toBe(true);
    expect(isCommunityWarning(0.499)).toBe(false);
  });

  it("diminishes repeated reports and applies evidence strength modestly", () => {
    const bare = targetWeight(Array.from({ length: 3 }, () => ({ status: "active" as const, lowQuality: false, reporterTrust: 0.955 })));
    const evidenced = targetWeight(Array.from({ length: 3 }, () => ({ status: "active" as const, lowQuality: false, reporterTrust: 0.955, evidenceStrength: 1 })));
    expect(bare).toBeLessThan(evidenced);
  });

  it("caps evidence-adjusted target weight at the configured maximum", () => {
    const capped = targetWeight(Array.from({ length: 100 }, () => ({
      status: "active" as const,
      lowQuality: false,
      reporterTrust: 1,
      evidenceStrength: 1,
    })));
    expect(capped).toBe(3);
  });
});

describe("evidence strength and reasons", () => {
  it("combines detailed-comment and mature-card evidence", () => {
    expect(evidenceStrength("A detailed report that explains the payment request and interview behavior.", 10)).toBe(1);
    expect(evidenceReasons("A detailed report that explains the payment request and interview behavior.", 10)).toEqual(["detailed_comment", "mature_job_card"]);
    expect(evidenceStrength(null, 1)).toBe(0);
  });
});
