import { FLAG_RATE_PER_DAY, FLAG_RATE_PER_HOUR } from "@/lib/config";

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

export type RateLimitDecision = { allowed: true } | { allowed: false; window: "hour" | "day"; limit: number };

/** Flags the user already created in the last hour and the last 24 hours. */
export type FlagCounts = { lastHour: number; lastDay: number };

/** FR-5.4: a new flag is allowed only while both rolling windows are below their limit. */
export function flagRateDecision(counts: FlagCounts): RateLimitDecision {
  if (counts.lastHour >= FLAG_RATE_PER_HOUR) return { allowed: false, window: "hour", limit: FLAG_RATE_PER_HOUR };
  if (counts.lastDay >= FLAG_RATE_PER_DAY) return { allowed: false, window: "day", limit: FLAG_RATE_PER_DAY };
  return { allowed: true };
}

/** Counts flags per window. Implemented with Postgres today; a Redis counter could replace it. */
export interface FlagRateLimiter {
  check(userId: string, now: Date): Promise<RateLimitDecision>;
}

/** Counts from a list of the user's flag times (used by the simulation and tests). */
export function countFlags(createdAt: Date[], now: Date): FlagCounts {
  const t = now.getTime();
  return {
    lastHour: createdAt.filter((d) => t - d.getTime() < HOUR_MS).length,
    lastDay: createdAt.filter((d) => t - d.getTime() < DAY_MS).length,
  };
}
