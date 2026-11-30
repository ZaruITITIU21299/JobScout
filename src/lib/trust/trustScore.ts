import {
  COMMUNITY_WARNING_WEIGHT,
  TRUST_ACCOUNT_AGE_FULL_DAYS,
  TRUST_ACCURACY_DEFAULT,
  TRUST_ACCURACY_MIN_REVIEWED,
  TRUST_ACTIVITY_FULL_LOGINS,
  TRUST_ANOMALY_CAP,
  TRUST_CONTRIBUTION_FULL_JDS,
  TRUST_NEW_ACCOUNT_CAP,
  TRUST_NEW_ACCOUNT_DAYS,
  TRUST_WATCHLIST_DAYS,
  TRUST_WEIGHTS,
} from "@/lib/config";

const DAY_MS = 24 * 60 * 60 * 1000;

export type TrustInputs = {
  emailVerified: boolean;
  profileFieldsFilled: number;
  profileFieldsTotal: number;
  accountCreatedAt: Date;
  /** Flags an admin assessed as correct / incorrect. Unreviewed flags do not affect accuracy. */
  correctFlags: number;
  incorrectFlags: number;
  /** H3 fired for this user (and was not dismissed as a false alarm): accuracy is 0. */
  accuracyReset: boolean;
  loginCount: number;
  jdAnalyzedCount: number;
  /** H2 watchlist end; the anomaly cap applies until then. */
  watchlistUntil: Date | null;
};

export type TrustComponents = {
  emailVerified: number;
  profileCompletion: number;
  accountAge: number;
  flagAccuracy: number;
  activity: number;
  contribution: number;
};

export type TrustCap = "new_account" | "anomaly_watchlist";

export type TrustResult = {
  score: number;
  /** Score before caps, so the cap's effect is visible. */
  uncapped: number;
  components: TrustComponents;
  caps: TrustCap[];
};

/** Trust scores are stored as numeric(4, 3). */
export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function accountAgeDays(createdAt: Date, now: Date): number {
  return Math.max(0, (now.getTime() - createdAt.getTime()) / DAY_MS);
}

export function accountAgeScore(days: number): number {
  return clamp01(days / TRUST_ACCOUNT_AGE_FULL_DAYS);
}

export function flagAccuracyScore(correct: number, incorrect: number, reset: boolean): number {
  if (reset) return 0;
  const reviewed = correct + incorrect;
  return reviewed < TRUST_ACCURACY_MIN_REVIEWED ? TRUST_ACCURACY_DEFAULT : correct / reviewed;
}

/** Trust Score formula trust.v1 (FR-1.6): weighted sum of six components in 0..1, capped at 1, then hard caps. */
export function computeTrustScore(inputs: TrustInputs, now: Date): TrustResult {
  const ageDays = accountAgeDays(inputs.accountCreatedAt, now);
  const components: TrustComponents = {
    emailVerified: inputs.emailVerified ? 1 : 0,
    profileCompletion: inputs.profileFieldsTotal > 0 ? clamp01(inputs.profileFieldsFilled / inputs.profileFieldsTotal) : 0,
    accountAge: accountAgeScore(ageDays),
    flagAccuracy: flagAccuracyScore(inputs.correctFlags, inputs.incorrectFlags, inputs.accuracyReset),
    activity: clamp01(inputs.loginCount / TRUST_ACTIVITY_FULL_LOGINS),
    contribution: clamp01(inputs.jdAnalyzedCount / TRUST_CONTRIBUTION_FULL_JDS),
  };

  const weighted = (Object.keys(TRUST_WEIGHTS) as (keyof TrustComponents)[]).reduce(
    (sum, key) => sum + TRUST_WEIGHTS[key] * components[key],
    0,
  );
  const uncapped = Math.min(1, weighted);

  let score = uncapped;
  const caps: TrustCap[] = [];
  if (ageDays < TRUST_NEW_ACCOUNT_DAYS && score > TRUST_NEW_ACCOUNT_CAP) {
    score = TRUST_NEW_ACCOUNT_CAP;
    caps.push("new_account");
  }
  if (inputs.watchlistUntil && inputs.watchlistUntil > now && score > TRUST_ANOMALY_CAP) {
    score = TRUST_ANOMALY_CAP;
    caps.push("anomaly_watchlist");
  }

  return { score: round3(score), uncapped: round3(uncapped), components, caps };
}

export type AnomalyMembership = {
  action: "watchlisted" | "accuracy_reset";
  eventCreatedAt: Date;
  /** null while the event is open. */
  resolution: "confirmed" | "false_alarm" | null;
};

/**
 * Penalties from anomaly events: an open or confirmed event keeps its penalty, a false alarm removes it.
 * The H2 watchlist lasts TRUST_WATCHLIST_DAYS from the event.
 */
export function anomalyPenalties(memberships: AnomalyMembership[]): { accuracyReset: boolean; watchlistUntil: Date | null } {
  const active = memberships.filter((m) => m.resolution !== "false_alarm");
  const watchlistEnds = active
    .filter((m) => m.action === "watchlisted")
    .map((m) => m.eventCreatedAt.getTime() + TRUST_WATCHLIST_DAYS * DAY_MS);
  return {
    accuracyReset: active.some((m) => m.action === "accuracy_reset"),
    watchlistUntil: watchlistEnds.length > 0 ? new Date(Math.max(...watchlistEnds)) : null,
  };
}

/** Flag weight = Trust_Score^2 (FR-5.3). */
export function flagWeight(trustScore: number): number {
  return clamp01(trustScore) ** 2;
}

export type WeightedFlag = {
  status: "active" | "frozen" | "rejected";
  lowQuality: boolean;
  /** Current Trust Score of the reporter; null when the account was deleted or never scored. */
  reporterTrust: number | null;
};

/** Only active flags that are not marked low quality count (FR-5.7, H3). */
export function countsTowardWeight(flag: Pick<WeightedFlag, "status" | "lowQuality">): boolean {
  return flag.status === "active" && !flag.lowQuality;
}

/** Warning weight of a target: the sum of its counted flags' weights (FR-5.3). */
export function targetWeight(flags: WeightedFlag[]): number {
  return round3(flags.filter(countsTowardWeight).reduce((sum, f) => sum + flagWeight(f.reporterTrust ?? 0), 0));
}

export function isCommunityWarning(weight: number): boolean {
  return weight >= COMMUNITY_WARNING_WEIGHT;
}
