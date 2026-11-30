import { ANOMALY_H1, ANOMALY_H2, ANOMALY_H3, TRUST_ACCOUNT_AGE_FULL_DAYS } from "@/lib/config";
import { accountAgeScore } from "@/lib/trust/trustScore";

const MINUTE_MS = 60 * 1000;

export type Heuristic = "H1" | "H2" | "H3";

export const HEURISTIC_NAMES: Record<Heuristic, string> = {
  H1: "Spike: many flags on one target in a short time",
  H2: "New-account blast: several new accounts flag one target",
  H3: "Repetitive pattern: many flags from an account with little other use",
};

export type TargetFlag = {
  id: string;
  reporterId: string | null;
  /** Age of the reporter's account when the check runs; null for deleted accounts. */
  reporterAccountAgeDays: number | null;
  status: "active" | "frozen" | "rejected";
  createdAt: Date;
};

export type ReporterActivity = {
  userId: string;
  /** All flags the reporter has created, including the new one. */
  totalFlags: number;
  loginCount: number;
  /** Saved a JD, created a CV, or ran a skill-gap match. */
  hasActivity: boolean;
  /** The reporter's flags not yet marked low quality. */
  flagIdsNotLowQuality: string[];
};

export type AnomalySignal =
  | {
      heuristic: "H1";
      details: { flags_in_window: number; window_minutes: number; threshold: number };
      freezeFlagIds: string[];
    }
  | {
      heuristic: "H2";
      details: {
        new_accounts_in_window: number;
        window_minutes: number;
        threshold: number;
        max_account_age_days: number;
      };
      freezeFlagIds: string[];
      watchlistUserIds: string[];
    }
  | {
      heuristic: "H3";
      details: {
        total_flags: number;
        login_count: number;
        has_activity: boolean;
        min_total_flags: number;
        max_login_count: number;
      };
      lowQualityFlagIds: string[];
      accuracyResetUserId: string;
    };

export type AnomalyInput = {
  now: Date;
  /** Flags on the target of the new flag (including it), at least from the last ANOMALY_H1 window. */
  targetFlags: TargetFlag[];
  reporter: ReporterActivity;
};

function inWindow(flag: TargetFlag, now: Date, minutes: number): boolean {
  const age = now.getTime() - flag.createdAt.getTime();
  return age >= 0 && age < minutes * MINUTE_MS && flag.status !== "rejected";
}

function activeIds(flags: TargetFlag[]): string[] {
  return flags.filter((f) => f.status === "active").map((f) => f.id);
}

/** Runs the three v1 heuristics (FR-5.5) after a new flag. Pure: the caller applies the returned actions. */
export function detectAnomalies({ now, targetFlags, reporter }: AnomalyInput): AnomalySignal[] {
  const signals: AnomalySignal[] = [];

  const h1Flags = targetFlags.filter((f) => inWindow(f, now, ANOMALY_H1.windowMinutes));
  if (h1Flags.length >= ANOMALY_H1.minFlags) {
    signals.push({
      heuristic: "H1",
      details: {
        flags_in_window: h1Flags.length,
        window_minutes: ANOMALY_H1.windowMinutes,
        threshold: ANOMALY_H1.minFlags,
      },
      freezeFlagIds: activeIds(h1Flags),
    });
  }

  const h2Flags = targetFlags.filter(
    (f) =>
      inWindow(f, now, ANOMALY_H2.windowMinutes) &&
      f.reporterId !== null &&
      f.reporterAccountAgeDays !== null &&
      accountAgeScore(f.reporterAccountAgeDays) < ANOMALY_H2.maxAccountAgeScore,
  );
  const newAccounts = [...new Set(h2Flags.map((f) => f.reporterId as string))];
  if (newAccounts.length >= ANOMALY_H2.minAccounts) {
    signals.push({
      heuristic: "H2",
      details: {
        new_accounts_in_window: newAccounts.length,
        window_minutes: ANOMALY_H2.windowMinutes,
        threshold: ANOMALY_H2.minAccounts,
        max_account_age_days: ANOMALY_H2.maxAccountAgeScore * TRUST_ACCOUNT_AGE_FULL_DAYS,
      },
      freezeFlagIds: activeIds(h2Flags),
      watchlistUserIds: newAccounts,
    });
  }

  const repetitive = reporter.totalFlags > ANOMALY_H3.minTotalFlags && reporter.loginCount < ANOMALY_H3.maxLoginCount;
  if (repetitive || !reporter.hasActivity) {
    signals.push({
      heuristic: "H3",
      details: {
        total_flags: reporter.totalFlags,
        login_count: reporter.loginCount,
        has_activity: reporter.hasActivity,
        min_total_flags: ANOMALY_H3.minTotalFlags,
        max_login_count: ANOMALY_H3.maxLoginCount,
      },
      lowQualityFlagIds: reporter.flagIdsNotLowQuality,
      accuracyResetUserId: reporter.userId,
    });
  }

  return signals;
}
