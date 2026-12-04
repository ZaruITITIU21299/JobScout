import "server-only";
import { z } from "zod";
import { TRUST_FORMULA_VERSION } from "@/lib/config";
import { logger } from "@/lib/logger";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";
import { PROFILE_FIELDS, PROFILE_FIELD_COUNT, filledProfileFields } from "@/lib/trust/profile";
import { anomalyPenalties, computeTrustScore, type AnomalyMembership } from "@/lib/trust/trustScore";

// Trust Scores are server-owned (users cannot write their own inputs). Every change is logged (FR-1.8, NFR-6).

function message(error: unknown) {
  return error instanceof Error ? error.message : "unknown";
}

const membershipSchema = z.object({
  action: z.enum(["watchlisted", "accuracy_reset"]),
  anomaly_events: z.object({ created_at: z.string(), resolution: z.enum(["confirmed", "false_alarm"]).nullable() }),
});

type RecomputeOptions = { moderationDecisionId?: string; now?: Date };

/** Recomputes and stores a user's Trust Score (formula trust.v2). Returns the new score, or null on failure. */
export async function recomputeTrustScore(
  admin: AdminClient,
  userId: string,
  reason: string,
  { moderationDecisionId, now = new Date() }: RecomputeOptions = {},
): Promise<number | null> {
  try {
    const [authUser, profile, stats, reviewed, cards, memberships, current] = await Promise.all([
      admin.auth.admin.getUserById(userId),
      admin.from("profiles").select(PROFILE_FIELDS.join(", ")).eq("user_id", userId).maybeSingle(),
      admin.from("user_stats").select("login_count").eq("user_id", userId).maybeSingle(),
      admin.from("flags").select("accuracy").eq("reporter_id", userId).not("accuracy", "is", null),
      admin.from("job_cards").select("id", { count: "exact", head: true }).eq("user_id", userId),
      admin
        .from("anomaly_event_users")
        .select("action, anomaly_events!inner(created_at, resolution)")
        .eq("user_id", userId),
      admin.from("trust_scores").select("score").eq("user_id", userId).maybeSingle(),
    ]);
    const user = authUser.data.user;
    if (authUser.error || !user) throw new Error("user not found");
    for (const r of [profile, stats, reviewed, cards, memberships, current]) {
      if (r.error) throw new Error(`trust input read failed (${r.error.code})`);
    }

    const accuracy = z.array(z.object({ accuracy: z.enum(["correct", "incorrect"]) })).parse(reviewed.data);
    const penalties = anomalyPenalties(
      z
        .array(membershipSchema)
        .parse(memberships.data)
        .map(
          (m): AnomalyMembership => ({
            action: m.action,
            eventCreatedAt: new Date(m.anomaly_events.created_at),
            resolution: m.anomaly_events.resolution,
          }),
        ),
    );

    const result = computeTrustScore(
      {
        emailVerified: Boolean(user.email_confirmed_at),
        profileFieldsFilled: filledProfileFields(profile.data as Record<string, string | null> | null),
        profileFieldsTotal: PROFILE_FIELD_COUNT,
        accountCreatedAt: new Date(user.created_at),
        correctFlags: accuracy.filter((a) => a.accuracy === "correct").length,
        incorrectFlags: accuracy.filter((a) => a.accuracy === "incorrect").length,
        accuracyReset: penalties.accuracyReset,
        loginCount: z.object({ login_count: z.number() }).nullable().parse(stats.data)?.login_count ?? 0,
        jdAnalyzedCount: cards.count ?? 0,
        watchlistUntil: penalties.watchlistUntil,
      },
      now,
    );
    const oldScore = z.object({ score: z.coerce.number() }).nullable().parse(current.data)?.score ?? null;
    const components = { ...result.components, uncapped: result.uncapped, caps: result.caps };

    const saved = await admin.from("trust_scores").upsert({
      user_id: userId,
      score: result.score,
      components,
      formula_version: TRUST_FORMULA_VERSION,
      anomaly_cap_until: penalties.watchlistUntil?.toISOString() ?? null,
      computed_at: now.toISOString(),
    });
    if (saved.error) throw new Error(`trust save failed (${saved.error.code})`);

    if (oldScore !== result.score) {
      const event = await admin.from("trust_score_events").insert({
        user_id: userId,
        old_score: oldScore,
        new_score: result.score,
        components,
        reason,
        moderation_decision_id: moderationDecisionId ?? null,
      });
      if (event.error) throw new Error(`trust event failed (${event.error.code})`);
      logger.info("trust.changed", {
        userId,
        oldScore,
        newScore: result.score,
        reason,
        caps: result.caps.join(","),
        formulaVersion: TRUST_FORMULA_VERSION,
      });
    }
    return result.score;
  } catch (error) {
    logger.error("trust.recompute_failed", { userId, reason, message: message(error) });
    return null;
  }
}

/** Recomputes several users once each (e.g. after an admin decision touching many flags). */
export async function recomputeTrustScores(
  admin: AdminClient,
  userIds: Iterable<string>,
  reason: string,
  options?: RecomputeOptions,
): Promise<void> {
  for (const userId of new Set(userIds)) await recomputeTrustScore(admin, userId, reason, options);
}

/** Counts a sign-in (Activity_Score) and refreshes the Trust Score. Never blocks or fails the sign-in. */
export async function recordSignIn(userId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.rpc("record_login", { p_user_id: userId });
    if (error) throw new Error(`record_login failed (${error.code})`);
    await recomputeTrustScore(admin, userId, "sign_in");
  } catch (error) {
    logger.error("trust.sign_in_record_failed", { userId, message: message(error) });
  }
}

/** Refreshes the Trust Score after the user edits their profile (Profile_Completion). */
export async function refreshTrustAfterProfileUpdate(userId: string): Promise<void> {
  try {
    await recomputeTrustScore(createAdminClient(), userId, "profile_updated");
  } catch (error) {
    logger.error("trust.profile_refresh_failed", { userId, message: message(error) });
  }
}
