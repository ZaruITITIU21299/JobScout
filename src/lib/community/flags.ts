import "server-only";
import { z } from "zod";
import { ANOMALY_H1, ANOMALY_H2 } from "@/lib/config";
import { recomputeTrustScore, recomputeTrustScores } from "@/lib/community/trust";
import { logger } from "@/lib/logger";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";
import { detectAnomalies, type AnomalySignal, type TargetFlag } from "@/lib/trust/anomaly";
import { DAY_MS, HOUR_MS, flagRateDecision, type FlagRateLimiter, type RateLimitDecision } from "@/lib/trust/rateLimit";
import { accountAgeDays, evidenceReasons, evidenceStrength } from "@/lib/trust/trustScore";
import type { FlagReason, FlagTargetType } from "@/lib/community/schemas";

export type FlagSubmission = {
  cardId: string;
  targetType: FlagTargetType;
  reason: FlagReason;
  comment: string | null;
};

export type FlagOutcome =
  | "counted"
  | "held_for_review"
  | "duplicate"
  | "rate_limited_hour"
  | "rate_limited_day"
  | "not_found"
  | "unavailable";

type Target = { type: FlagTargetType; id: string; column: "job_posting_id" | "company_id" };

function message(error: unknown) {
  return error instanceof Error ? error.message : "unknown";
}

/** FR-5.4, counted from the flags table (no extra service). */
export class PostgresFlagRateLimiter implements FlagRateLimiter {
  constructor(private readonly admin: AdminClient) {}

  async check(userId: string, now: Date): Promise<RateLimitDecision> {
    const count = async (windowMs: number) => {
      const { count, error } = await this.admin
        .from("flags")
        .select("id", { count: "exact", head: true })
        .eq("reporter_id", userId)
        .gt("created_at", new Date(now.getTime() - windowMs).toISOString());
      if (error || count === null) throw new Error(`flag count failed (${error?.code})`);
      return count;
    };
    const [lastHour, lastDay] = await Promise.all([count(HOUR_MS), count(DAY_MS)]);
    return flagRateDecision({ lastHour, lastDay });
  }
}

/** The posting or company behind one of the user's own cards (users flag only what they track). */
async function resolveTarget(admin: AdminClient, input: FlagSubmission, userId: string): Promise<Target | null> {
  const { data } = await admin
    .from("job_cards")
    .select("job_posting_id, job_postings!inner(company_id)")
    .eq("id", input.cardId)
    .eq("user_id", userId)
    .maybeSingle();
  const row = z
    .object({ job_posting_id: z.uuid(), job_postings: z.object({ company_id: z.uuid().nullable() }) })
    .safeParse(data);
  if (!row.success) return null;
  if (input.targetType === "job_posting") {
    return { type: "job_posting", id: row.data.job_posting_id, column: "job_posting_id" };
  }
  const companyId = row.data.job_postings.company_id;
  return companyId ? { type: "company", id: companyId, column: "company_id" } : null;
}

const targetFlagRowSchema = z.object({
  id: z.uuid(),
  reporter_id: z.uuid().nullable(),
  status: z.enum(["active", "frozen", "rejected"]),
  created_at: z.string(),
});

async function loadTargetFlags(admin: AdminClient, target: Target, now: Date): Promise<TargetFlag[]> {
  const windowMs = Math.max(ANOMALY_H1.windowMinutes, ANOMALY_H2.windowMinutes) * 60 * 1000;
  const { data, error } = await admin
    .from("flags")
    .select("id, reporter_id, status, created_at")
    .eq(target.column, target.id)
    .gte("created_at", new Date(now.getTime() - windowMs).toISOString());
  if (error) throw new Error(`target flags read failed (${error.code})`);
  const rows = z.array(targetFlagRowSchema).parse(data);

  const reporters = [...new Set(rows.map((r) => r.reporter_id).filter((id): id is string => id !== null))];
  const ages = new Map<string, number>();
  await Promise.all(
    reporters.map(async (id) => {
      const { data: auth } = await admin.auth.admin.getUserById(id);
      if (auth.user) ages.set(id, accountAgeDays(new Date(auth.user.created_at), now));
    }),
  );

  return rows.map((r) => ({
    id: r.id,
    reporterId: r.reporter_id,
    reporterAccountAgeDays: r.reporter_id ? (ages.get(r.reporter_id) ?? null) : null,
    status: r.status,
    createdAt: new Date(r.created_at),
  }));
}

async function loadReporterActivity(admin: AdminClient, userId: string) {
  const head = { count: "exact" as const, head: true };
  const [total, stats, cards, resumes, analyses, open] = await Promise.all([
    admin.from("flags").select("id", head).eq("reporter_id", userId),
    admin.from("user_stats").select("login_count").eq("user_id", userId).maybeSingle(),
    admin.from("job_cards").select("id", head).eq("user_id", userId),
    admin.from("resumes").select("id", head).eq("user_id", userId),
    admin.from("skill_gap_analyses").select("id", head).eq("user_id", userId),
    admin.from("flags").select("id").eq("reporter_id", userId).eq("low_quality", false).neq("status", "rejected"),
  ]);
  for (const r of [total, stats, cards, resumes, analyses, open]) {
    if (r.error) throw new Error(`reporter activity read failed (${r.error.code})`);
  }
  return {
    userId,
    totalFlags: total.count ?? 0,
    loginCount: z.object({ login_count: z.number() }).nullable().parse(stats.data)?.login_count ?? 0,
    hasActivity: (cards.count ?? 0) + (resumes.count ?? 0) + (analyses.count ?? 0) > 0,
    flagIdsNotLowQuality: z.array(z.object({ id: z.uuid() })).parse(open.data).map((r) => r.id),
  };
}

/** An unresolved event of the same heuristic for the same target absorbs new flags instead of a new event. */
async function openTargetEvent(admin: AdminClient, heuristic: "H1" | "H2", target: Target): Promise<string | null> {
  const { data, error } = await admin
    .from("anomaly_events")
    .select("id")
    .eq("heuristic", heuristic)
    .eq(target.column, target.id)
    .is("resolved_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`open event read failed (${error.code})`);
  return z.object({ id: z.uuid() }).nullable().parse(data)?.id ?? null;
}

async function openUserH3Event(admin: AdminClient, userId: string): Promise<string | null> {
  const { data, error } = await admin
    .from("anomaly_event_users")
    .select("anomaly_event_id, anomaly_events!inner(heuristic, resolved_at)")
    .eq("user_id", userId)
    .eq("action", "accuracy_reset")
    .eq("anomaly_events.heuristic", "H3")
    .is("anomaly_events.resolved_at", null)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`open H3 event read failed (${error.code})`);
  return z.object({ anomaly_event_id: z.uuid() }).nullable().parse(data)?.anomaly_event_id ?? null;
}

async function createEvent(admin: AdminClient, signal: AnomalySignal, target: Target | null): Promise<string> {
  const { data, error } = await admin
    .from("anomaly_events")
    .insert({ heuristic: signal.heuristic, details: signal.details, ...(target ? { [target.column]: target.id } : {}) })
    .select("id")
    .single();
  if (error) throw new Error(`anomaly event insert failed (${error.code})`);
  return z.object({ id: z.uuid() }).parse(data).id;
}

async function check(result: PromiseLike<{ error: { code?: string } | null }>, what: string) {
  const { error } = await result;
  if (error) throw new Error(`${what} failed (${error.code})`);
}

/** Applies the actions of the fired heuristics (freeze, watchlist, low quality) and records the events. */
async function applySignals(admin: AdminClient, signals: AnomalySignal[], target: Target, reporterId: string) {
  const affectedUsers = new Set<string>();
  for (const signal of signals) {
    if (signal.heuristic === "H3") {
      const existing = await openUserH3Event(admin, reporterId);
      const eventId = existing ?? (await createEvent(admin, signal, null));
      if (!existing) {
        await check(
          admin.from("anomaly_event_users").insert({ anomaly_event_id: eventId, user_id: reporterId, action: "accuracy_reset" }),
          "anomaly user insert",
        );
      }
      if (signal.lowQualityFlagIds.length > 0) {
        await check(admin.from("flags").update({ low_quality: true }).in("id", signal.lowQualityFlagIds), "low-quality update");
        await check(
          admin.from("anomaly_event_flags").upsert(
            signal.lowQualityFlagIds.map((id) => ({ anomaly_event_id: eventId, flag_id: id, action: "marked_low_quality" })),
            { onConflict: "anomaly_event_id,flag_id", ignoreDuplicates: true },
          ),
          "anomaly flag link",
        );
      }
      affectedUsers.add(reporterId);
    } else {
      const eventId = (await openTargetEvent(admin, signal.heuristic, target)) ?? (await createEvent(admin, signal, target));
      if (signal.freezeFlagIds.length > 0) {
        await check(
          admin.from("flags").update({ status: "frozen" }).in("id", signal.freezeFlagIds).eq("status", "active"),
          "freeze update",
        );
        await check(
          admin.from("anomaly_event_flags").upsert(
            signal.freezeFlagIds.map((id) => ({ anomaly_event_id: eventId, flag_id: id, action: "frozen" })),
            { onConflict: "anomaly_event_id,flag_id", ignoreDuplicates: true },
          ),
          "anomaly flag link",
        );
      }
      if (signal.heuristic === "H2") {
        await check(
          admin.from("anomaly_event_users").upsert(
            signal.watchlistUserIds.map((id) => ({ anomaly_event_id: eventId, user_id: id, action: "watchlisted" })),
            { onConflict: "anomaly_event_id,user_id", ignoreDuplicates: true },
          ),
          "watchlist insert",
        );
        signal.watchlistUserIds.forEach((id) => affectedUsers.add(id));
      }
    }
    logger.warn("flags.anomaly_detected", {
      heuristic: signal.heuristic,
      targetType: target.type,
      targetId: target.id,
      details: JSON.stringify(signal.details),
    });
  }
  await recomputeTrustScores(admin, affectedUsers, "anomaly_detected");
}

/**
 * Creates a community flag (UC-08): one per user and target (FR-5.2), rate-limited (FR-5.4), then checked by
 * the anti-abuse heuristics (FR-5.5). Flags caught by a heuristic are held for admin review (FR-5.6).
 */
export async function submitFlag(input: FlagSubmission, userId: string, now = new Date()): Promise<FlagOutcome> {
  let admin: AdminClient;
  try {
    admin = createAdminClient();
  } catch (error) {
    logger.error("flags.not_configured", { message: message(error) });
    return "unavailable";
  }

  let flagId: string;
  let target: Target;
  try {
    const resolved = await resolveTarget(admin, input, userId);
    if (!resolved) return "not_found";
    target = resolved;

    const limit = await new PostgresFlagRateLimiter(admin).check(userId, now);
    if (!limit.allowed) {
      logger.info("flags.rate_limited", { userId, window: limit.window });
      return limit.window === "hour" ? "rate_limited_hour" : "rate_limited_day";
    }

    const cardContext = await admin
      .from("job_cards")
      .select("created_at")
      .eq("id", input.cardId)
      .eq("user_id", userId)
      .maybeSingle();
    if (cardContext.error) throw new Error(`flag card context failed (${cardContext.error.code})`);
    const cardCreatedAt = z.object({ created_at: z.string() }).nullable().parse(cardContext.data);
    const cardAgeDays = cardCreatedAt
      ? Math.max(0, (now.getTime() - new Date(cardCreatedAt.created_at).getTime()) / (24 * 60 * 60 * 1000))
      : 0;

    const { data, error } = await admin
      .from("flags")
      .insert({
        reporter_id: userId,
        target_type: target.type,
        [target.column]: target.id,
        reason: input.reason,
        comment: input.comment,
        evidence_strength: evidenceStrength(input.comment, cardAgeDays),
        evidence_reasons: evidenceReasons(input.comment, cardAgeDays),
      })
      .select("id")
      .single();
    if (error?.code === "23505") return "duplicate";
    if (error) throw new Error(`flag insert failed (${error.code})`);
    flagId = z.object({ id: z.uuid() }).parse(data).id;
  } catch (error) {
    logger.error("flags.submit_failed", { userId, message: message(error) });
    return "unavailable";
  }

  try {
    await recomputeTrustScore(admin, userId, "flag_created", { now });
    const [targetFlags, reporter] = await Promise.all([loadTargetFlags(admin, target, now), loadReporterActivity(admin, userId)]);
    const signals = detectAnomalies({ now, targetFlags, reporter });
    if (signals.length > 0) await applySignals(admin, signals, target, userId);
  } catch (error) {
    // If the checks cannot run, the flag waits for an admin instead of counting unchecked.
    logger.error("flags.anomaly_check_failed", { flagId, message: message(error) });
    await admin.from("flags").update({ status: "frozen" }).eq("id", flagId);
    return "held_for_review";
  }

  const { data: final } = await admin.from("flags").select("status, low_quality").eq("id", flagId).single();
  const state = z.object({ status: z.string(), low_quality: z.boolean() }).safeParse(final);
  const counted = state.success && state.data.status === "active" && !state.data.low_quality;
  logger.info("flags.created", { flagId, targetType: target.type, reason: input.reason, counted });
  return counted ? "counted" : "held_for_review";
}
