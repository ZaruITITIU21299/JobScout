import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/env";
import { getSupabaseSecretKey } from "@/lib/serverEnv";

/**
 * Server-only client with the secret key: it bypasses RLS and column grants.
 * Use it only to write server-owned AI results (skills, analyses, LLM logs), after checking
 * ownership with the user-scoped client or an explicit user_id filter. Never pass it user-chosen filters blindly.
 */
export function createAdminClient() {
  return createClient(SUPABASE_URL, getSupabaseSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export type AdminClient = ReturnType<typeof createAdminClient>;
