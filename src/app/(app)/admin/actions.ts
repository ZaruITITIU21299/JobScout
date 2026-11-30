"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, fromDatabaseError, ok, validationFailure } from "@/lib/actionResult";
import { recheckAfterBlacklistChange, type BlacklistTarget } from "@/lib/ai/scamCheck";
import { getAdminOrNull } from "@/lib/auth";
import {
  blacklistAddSchema,
  blacklistUpdateSchema,
  moderationFormSchema,
  normalizeCompanyName,
  reopenFormSchema,
  resolveEventFormSchema,
} from "@/lib/community/schemas";
import { recomputeTrustScore, recomputeTrustScores } from "@/lib/community/trust";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { ActionError, ActionResult } from "@/lib/types";

// Every action checks the admin role on the server; the database checks it again through RLS (FR-6.4).

const NOT_ADMIN: ActionError = { code: "UNAUTHENTICATED", message: "Only admins can do this." };

function revalidateCommunityViews() {
  revalidatePath("/admin/review");
  revalidatePath("/admin/history");
  revalidatePath("/board");
}

/** Release or reject one flag and/or assess its accuracy; the reporter's Trust Score follows (FR-1.8, FR-5.8). */
export async function decideFlag(_prev: ActionResult<string> | null, formData: FormData): Promise<ActionResult<string>> {
  const adminUser = await getAdminOrNull();
  if (!adminUser) return { error: NOT_ADMIN };

  const parsed = moderationFormSchema.safeParse({
    flagId: formData.get("flagId"),
    action: formData.get("action"),
    accuracy: formData.get("accuracy"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("moderate_flag", {
    p_flag_id: parsed.data.flagId,
    p_action: parsed.data.action,
    p_accuracy: parsed.data.accuracy,
    p_reason: parsed.data.reason,
  });
  if (error) {
    logger.warn("admin.decide_failed", { code: error.code });
    return { error: fromDatabaseError(error) };
  }
  const [row] = z.array(z.object({ decision_id: z.uuid(), reporter_id: z.uuid().nullable() })).parse(data);
  logger.info("moderation.flag_decided", {
    adminId: adminUser.id,
    flagId: parsed.data.flagId,
    action: parsed.data.action,
    accuracy: parsed.data.accuracy,
  });
  if (row?.reporter_id) {
    await recomputeTrustScore(createAdminClient(), row.reporter_id, "moderation_decision", {
      moderationDecisionId: row.decision_id,
    });
  }

  revalidateCommunityViews();
  return ok("Decision saved.");
}

/** Sends a reviewed flag back to the review queue (wrong review or test reset); logged as a "reopen" decision. */
export async function reopenFlag(_prev: ActionResult<string> | null, formData: FormData): Promise<ActionResult<string>> {
  const adminUser = await getAdminOrNull();
  if (!adminUser) return { error: NOT_ADMIN };

  const parsed = reopenFormSchema.safeParse({ flagId: formData.get("flagId"), reason: formData.get("reason") });
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reopen_flag", {
    p_flag_id: parsed.data.flagId,
    p_reason: parsed.data.reason,
  });
  if (error) {
    logger.warn("admin.reopen_failed", { code: error.code });
    return { error: fromDatabaseError(error) };
  }
  const [row] = z.array(z.object({ decision_id: z.uuid(), reporter_id: z.uuid().nullable() })).parse(data);
  logger.info("moderation.flag_reopened", { adminId: adminUser.id, flagId: parsed.data.flagId });
  if (row?.reporter_id) {
    await recomputeTrustScore(createAdminClient(), row.reporter_id, "moderation_reopened", {
      moderationDecisionId: row.decision_id,
    });
  }

  revalidateCommunityViews();
  return ok("Reopened. The report is back in the review queue and does not count until you decide again.");
}

/** Close an anomaly event as confirmed abuse or a false alarm, applying the result to all its flags. */
export async function resolveAnomalyEvent(
  _prev: ActionResult<string> | null,
  formData: FormData,
): Promise<ActionResult<string>> {
  const adminUser = await getAdminOrNull();
  if (!adminUser) return { error: NOT_ADMIN };

  const parsed = resolveEventFormSchema.safeParse({
    eventId: formData.get("eventId"),
    resolution: formData.get("resolution"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("resolve_anomaly_event", {
    p_event_id: parsed.data.eventId,
    p_resolution: parsed.data.resolution,
    p_reason: parsed.data.reason,
  });
  if (error) {
    logger.warn("admin.resolve_failed", { code: error.code });
    return { error: fromDatabaseError(error) };
  }
  const users = z.array(z.uuid()).parse(data);
  logger.info("moderation.event_resolved", {
    adminId: adminUser.id,
    eventId: parsed.data.eventId,
    resolution: parsed.data.resolution,
    affectedUsers: new Set(users).size,
  });
  await recomputeTrustScores(createAdminClient(), users, `anomaly_event_${parsed.data.resolution}`);

  revalidateCommunityViews();
  return ok(parsed.data.resolution === "confirmed" ? "Event confirmed; its flags were rejected." : "Marked as a false alarm; its flags now count.");
}

/** Finds the company by the same normalized name create_job_card uses, or creates it. */
async function findOrCreateCompany(name: string): Promise<string> {
  const admin = createAdminClient();
  const normalized = normalizeCompanyName(name);
  const inserted = await admin
    .from("companies")
    .upsert({ name: name.trim().replace(/\s+/g, " "), normalized_name: normalized }, { onConflict: "normalized_name", ignoreDuplicates: true });
  if (inserted.error) throw new Error(`company upsert failed (${inserted.error.code})`);
  const { data, error } = await admin.from("companies").select("id").eq("normalized_name", normalized).single();
  if (error) throw new Error(`company read failed (${error.code})`);
  return z.object({ id: z.uuid() }).parse(data).id;
}

function recheckedText(count: number) {
  return count === 0 ? "" : ` ${count} tracked job${count === 1 ? " was" : "s were"} re-checked.`;
}

/** Adds a company, job posting, or domain to the blacklist (UC-11). */
export async function addBlacklistEntry(
  _prev: ActionResult<string> | null,
  formData: FormData,
): Promise<ActionResult<string>> {
  const adminUser = await getAdminOrNull();
  if (!adminUser) return { error: NOT_ADMIN };

  const parsed = blacklistAddSchema.safeParse({
    entryType: formData.get("entryType"),
    domain: formData.get("domain") ?? "",
    companyName: formData.get("companyName") ?? "",
    jobPostingId: formData.get("jobPostingId") ?? "",
    reason: formData.get("reason"),
  });
  if (!parsed.success) return validationFailure(parsed.error);
  const input = parsed.data;

  let target: BlacklistTarget;
  try {
    target =
      input.entryType === "domain"
        ? { entryType: "domain", domain: input.domain }
        : input.entryType === "company"
          ? { entryType: "company", companyId: await findOrCreateCompany(input.companyName) }
          : { entryType: "job_posting", jobPostingId: input.jobPostingId };
  } catch (error) {
    logger.error("admin.blacklist_company_failed", { message: error instanceof Error ? error.message : "unknown" });
    return fail("INTERNAL_ERROR", "The company could not be saved. Please try again.");
  }

  const supabase = await createClient();
  const { error } = await supabase.from("blacklist_entries").insert({
    entry_type: target.entryType,
    domain: target.entryType === "domain" ? target.domain : null,
    company_id: target.entryType === "company" ? target.companyId : null,
    job_posting_id: target.entryType === "job_posting" ? target.jobPostingId : null,
    reason: input.reason,
    added_by: adminUser.id,
  });
  if (error) {
    logger.warn("admin.blacklist_add_failed", { code: error.code });
    return { error: fromDatabaseError(error, "This is already on the blacklist.") };
  }
  logger.info("blacklist.added", { adminId: adminUser.id, entryType: target.entryType });

  const rechecked = await recheckAfterBlacklistChange(target);
  revalidatePath("/admin/blacklist");
  revalidateCommunityViews();
  return ok(`Added to the blacklist.${recheckedText(rechecked)}`);
}

export async function updateBlacklistEntry(
  _prev: ActionResult<string> | null,
  formData: FormData,
): Promise<ActionResult<string>> {
  const adminUser = await getAdminOrNull();
  if (!adminUser) return { error: NOT_ADMIN };

  const parsed = blacklistUpdateSchema.safeParse({ id: formData.get("id"), reason: formData.get("reason") });
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("blacklist_entries")
    .update({ reason: parsed.data.reason })
    .eq("id", parsed.data.id)
    .is("removed_at", null)
    .select("id");
  if (error) return { error: fromDatabaseError(error) };
  if (data.length === 0) return fail("NOT_FOUND", "This entry no longer exists.");

  revalidatePath("/admin/blacklist");
  return ok("Reason updated.");
}

const entryTargetSchema = z.object({
  entry_type: z.enum(["company", "job_posting", "domain"]),
  company_id: z.uuid().nullable(),
  job_posting_id: z.uuid().nullable(),
  domain: z.string().nullable(),
});

/** Removes an entry (kept with removed_at for the audit trail) and re-checks the jobs it covered. */
export async function removeBlacklistEntry(id: string): Promise<ActionResult<null>> {
  const adminUser = await getAdminOrNull();
  if (!adminUser) return { error: NOT_ADMIN };
  if (!z.uuid().safeParse(id).success) return fail("VALIDATION_ERROR", "This entry is not valid.");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("blacklist_entries")
    .update({ removed_at: new Date().toISOString(), removed_by: adminUser.id })
    .eq("id", id)
    .is("removed_at", null)
    .select("entry_type, company_id, job_posting_id, domain");
  if (error) return { error: fromDatabaseError(error) };
  const [entry] = z.array(entryTargetSchema).parse(data);
  if (!entry) return fail("NOT_FOUND", "This entry no longer exists.");
  logger.info("blacklist.removed", { adminId: adminUser.id, entryType: entry.entry_type });

  const target: BlacklistTarget =
    entry.entry_type === "domain"
      ? { entryType: "domain", domain: entry.domain ?? "" }
      : entry.entry_type === "company"
        ? { entryType: "company", companyId: entry.company_id ?? "" }
        : { entryType: "job_posting", jobPostingId: entry.job_posting_id ?? "" };
  await recheckAfterBlacklistChange(target);

  revalidatePath("/admin/blacklist");
  revalidateCommunityViews();
  return ok(null);
}
