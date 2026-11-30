import { z } from "zod";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";

// Reads run as the user: RLS returns only their own profile and Trust Score.

export type Profile = {
  displayName: string | null;
  headline: string | null;
  location: string | null;
  desiredPosition: string | null;
};

export type OwnTrust = {
  score: number;
  components: {
    emailVerified: number;
    profileCompletion: number;
    accountAge: number;
    flagAccuracy: number;
    activity: number;
    contribution: number;
  };
  caps: ("new_account" | "anomaly_watchlist")[];
  formulaVersion: string;
  computedAt: string;
};

const profileRowSchema = z.object({
  display_name: z.string().nullable(),
  headline: z.string().nullable(),
  location: z.string().nullable(),
  desired_position: z.string().nullable(),
});

const trustRowSchema = z.object({
  score: z.coerce.number(),
  components: z.object({
    emailVerified: z.number(),
    profileCompletion: z.number(),
    accountAge: z.number(),
    flagAccuracy: z.number(),
    activity: z.number(),
    contribution: z.number(),
    caps: z.array(z.enum(["new_account", "anomaly_watchlist"])).default([]),
  }),
  formula_version: z.string(),
  computed_at: z.string(),
});

export async function getProfile(userId: string): Promise<{ profile: Profile; trust: OwnTrust | null; emailVerified: boolean }> {
  const supabase = await createClient();
  const [profile, trust, auth] = await Promise.all([
    supabase.from("profiles").select("display_name, headline, location, desired_position").eq("user_id", userId).maybeSingle(),
    supabase.from("trust_scores").select("score, components, formula_version, computed_at").eq("user_id", userId).maybeSingle(),
    supabase.auth.getUser(),
  ]);
  if (profile.error) {
    logger.error("profile.get_failed", { code: profile.error.code });
    throw new Error("Could not load your profile.");
  }

  const p = profileRowSchema.nullable().parse(profile.data);
  const t = trustRowSchema.safeParse(trust.data);
  const { caps, ...components } = t.success ? t.data.components : { caps: [] };
  return {
    profile: {
      displayName: p?.display_name ?? null,
      headline: p?.headline ?? null,
      location: p?.location ?? null,
      desiredPosition: p?.desired_position ?? null,
    },
    trust: t.success
      ? {
          score: t.data.score,
          components: components as OwnTrust["components"],
          caps,
          formulaVersion: t.data.formula_version,
          computedAt: t.data.computed_at,
        }
      : null,
    emailVerified: Boolean(auth.data.user?.email_confirmed_at),
  };
}
