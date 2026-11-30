import { describe, expect, it } from "vitest";
import { detectAnomalies, type ReporterActivity, type TargetFlag } from "@/lib/trust/anomaly";
import { countFlags, flagRateDecision } from "@/lib/trust/rateLimit";

const NOW = new Date("2026-11-19T12:00:00Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

function flag(id: string, minutes: number, ageDays: number | null = 100, extra: Partial<TargetFlag> = {}): TargetFlag {
  return { id, reporterId: `u-${id}`, reporterAccountAgeDays: ageDays, status: "active", createdAt: minutesAgo(minutes), ...extra };
}

const activeReporter: ReporterActivity = {
  userId: "u-new",
  totalFlags: 1,
  loginCount: 20,
  hasActivity: true,
  flagIdsNotLowQuality: ["new"],
};

const heuristics = (flags: TargetFlag[], reporter = activeReporter) =>
  detectAnomalies({ now: NOW, targetFlags: flags, reporter }).map((s) => s.heuristic);

describe("H1 spike detection", () => {
  it("does not fire for 4 flags in 10 minutes", () => {
    expect(heuristics([flag("a", 9), flag("b", 5), flag("c", 1), flag("new", 0)])).toEqual([]);
  });

  it("fires for 5 flags in 10 minutes and freezes the active ones", () => {
    const flags = [flag("a", 9), flag("b", 7, 100, { status: "frozen" }), flag("c", 5), flag("d", 1), flag("new", 0)];
    const [signal] = detectAnomalies({ now: NOW, targetFlags: flags, reporter: activeReporter });
    expect(signal).toEqual({
      heuristic: "H1",
      details: { flags_in_window: 5, window_minutes: 10, threshold: 5 },
      freezeFlagIds: ["a", "c", "d", "new"],
    });
  });

  it("ignores flags older than the window and rejected flags", () => {
    const flags = [flag("old", 10), flag("r", 3, 100, { status: "rejected" }), flag("b", 5), flag("c", 1), flag("new", 0)];
    expect(heuristics(flags)).toEqual([]);
  });
});

describe("H2 new-account blast", () => {
  it("fires when 3 accounts younger than 9 days flag within 5 minutes", () => {
    const flags = [flag("a", 4, 1), flag("b", 2, 8.9), flag("new", 0, 0.1)];
    const [signal] = detectAnomalies({ now: NOW, targetFlags: flags, reporter: activeReporter });
    expect(signal).toEqual({
      heuristic: "H2",
      details: { new_accounts_in_window: 3, window_minutes: 5, threshold: 3, max_account_age_days: 9 },
      freezeFlagIds: ["a", "b", "new"],
      watchlistUserIds: ["u-a", "u-b", "u-new"],
    });
  });

  it("does not count a 9-day-old account as new", () => {
    expect(heuristics([flag("a", 4, 1), flag("b", 2, 9), flag("new", 0, 1)])).toEqual([]);
  });

  it("does not count flags outside 5 minutes or from deleted accounts", () => {
    const flags = [flag("a", 6, 1), flag("b", 2, null, { reporterId: null }), flag("c", 1, 1), flag("new", 0, 1)];
    expect(heuristics(flags)).toEqual([]);
  });
});

describe("H3 repetitive pattern", () => {
  it("fires for more than 10 flags with fewer than 5 logins", () => {
    const reporter = { ...activeReporter, totalFlags: 11, loginCount: 4, flagIdsNotLowQuality: ["x", "new"] };
    const [signal] = detectAnomalies({ now: NOW, targetFlags: [flag("new", 0)], reporter });
    expect(signal).toEqual({
      heuristic: "H3",
      details: { total_flags: 11, login_count: 4, has_activity: true, min_total_flags: 10, max_login_count: 5 },
      lowQualityFlagIds: ["x", "new"],
      accuracyResetUserId: "u-new",
    });
  });

  it("does not fire at exactly 10 flags or at 5 logins", () => {
    expect(heuristics([flag("new", 0)], { ...activeReporter, totalFlags: 10, loginCount: 1 })).toEqual([]);
    expect(heuristics([flag("new", 0)], { ...activeReporter, totalFlags: 50, loginCount: 5 })).toEqual([]);
  });

  it("fires for an account with no other activity", () => {
    expect(heuristics([flag("new", 0)], { ...activeReporter, hasActivity: false })).toEqual(["H3"]);
  });
});

it("reports nothing for a single honest flag", () => {
  expect(heuristics([flag("new", 0)])).toEqual([]);
});

describe("flag rate limit (FR-5.4)", () => {
  it("allows up to 5 flags per hour and 20 per day", () => {
    expect(flagRateDecision({ lastHour: 4, lastDay: 19 })).toEqual({ allowed: true });
    expect(flagRateDecision({ lastHour: 5, lastDay: 5 })).toEqual({ allowed: false, window: "hour", limit: 5 });
    expect(flagRateDecision({ lastHour: 0, lastDay: 20 })).toEqual({ allowed: false, window: "day", limit: 20 });
  });

  it("counts rolling windows (a flag exactly 1 hour old has left the hour window)", () => {
    const times = [minutesAgo(60), minutesAgo(59), minutesAgo(23 * 60), minutesAgo(24 * 60)];
    expect(countFlags(times, NOW)).toEqual({ lastHour: 1, lastDay: 3 });
  });
});
