"use server";

import { revalidatePath } from "next/cache";
import { fail, fromDatabaseError, ok, UNAUTHENTICATED, validationFailure } from "@/lib/actionResult";
import { getUserOrNull } from "@/lib/auth";
import { refreshTrustAfterProfileUpdate } from "@/lib/community/trust";
import { profileFormSchema } from "@/lib/community/schemas";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

export async function updateProfile(_prev: ActionResult<null> | null, formData: FormData): Promise<ActionResult<null>> {
  const user = await getUserOrNull();
  if (!user) return { error: UNAUTHENTICATED };

  const parsed = profileFormSchema.safeParse({
    displayName: formData.get("displayName") ?? "",
    headline: formData.get("headline") ?? "",
    location: formData.get("location") ?? "",
    desiredPosition: formData.get("desiredPosition") ?? "",
  });
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({
      display_name: parsed.data.displayName,
      headline: parsed.data.headline,
      location: parsed.data.location,
      desired_position: parsed.data.desiredPosition,
    })
    .eq("user_id", user.id)
    .select("user_id");
  if (error) {
    logger.warn("profile.update_failed", { code: error.code });
    return { error: fromDatabaseError(error) };
  }
  if (data.length === 0) return fail("NOT_FOUND", "Your profile could not be found.");

  await refreshTrustAfterProfileUpdate(user.id);
  revalidatePath("/profile");
  return ok(null);
}
