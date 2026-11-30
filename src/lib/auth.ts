import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type CurrentUser = {
  id: string;
  email: string | null;
};

/** Verifies the session token (getClaims checks the signature) and returns the user, or null. */
export const getUserOrNull = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null };
});

/** True for admins (user_roles), and for any signed-in user while running `next dev`. */
export const canUseDevTools = cache(async (): Promise<boolean> => {
  const user = await getUserOrNull();
  if (!user) return false;
  if (process.env.NODE_ENV === "development") return true;
  const supabase = await createClient();
  const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id).maybeSingle();
  return data?.role === "admin";
});

/** Role from user_roles (FR-1.1). Unlike canUseDevTools there is no development bypass. */
export const isAdmin = cache(async (): Promise<boolean> => {
  const user = await getUserOrNull();
  if (!user) return false;
  const supabase = await createClient();
  const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id).maybeSingle();
  return data?.role === "admin";
});

/** For pages: redirects to the sign-in page when there is no valid session. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getUserOrNull();
  if (!user) redirect("/login");
  return user;
}

/** For admin pages: non-admins get a 404, so the admin area is not revealed (FR-6.4). */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!(await isAdmin())) notFound();
  return user;
}

/** For admin server actions: the user, or null when the caller is not an admin. */
export async function getAdminOrNull(): Promise<CurrentUser | null> {
  const user = await getUserOrNull();
  return user && (await isAdmin()) ? user : null;
}
