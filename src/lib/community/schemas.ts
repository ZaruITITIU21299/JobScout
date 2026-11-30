import { z } from "zod";
import { BLACKLIST_REASON_MAX_LENGTH, FLAG_COMMENT_MAX_LENGTH, MODERATION_REASON_MAX_LENGTH } from "@/lib/config";

/** Fixed reason list, mirrored in the flags.reason check constraint. */
export const FLAG_REASONS = ["scam", "title_mismatch", "mlm", "payment_required", "fake_company", "other"] as const;
export type FlagReason = (typeof FLAG_REASONS)[number];

export const FLAG_REASON_LABELS: Record<FlagReason, string> = {
  scam: "Scam",
  title_mismatch: "Title does not match the job",
  mlm: "Multi-level marketing",
  payment_required: "Asks for payment",
  fake_company: "Fake company",
  other: "Other",
};

export const FLAG_TARGET_TYPES = ["job_posting", "company"] as const;
export type FlagTargetType = (typeof FLAG_TARGET_TYPES)[number];

const optionalText = (max: number, tooLong: string) =>
  z
    .string()
    .trim()
    .max(max, tooLong)
    .transform((v) => (v === "" ? null : v));

export const flagFormSchema = z
  .object({
    cardId: z.uuid("This job card is not valid."),
    targetType: z.enum(FLAG_TARGET_TYPES, "Choose what you are reporting."),
    reason: z.enum(FLAG_REASONS, "Choose a reason."),
    comment: optionalText(FLAG_COMMENT_MAX_LENGTH, `Use at most ${FLAG_COMMENT_MAX_LENGTH} characters.`),
  })
  .refine((v) => v.reason !== "other" || v.comment !== null, {
    path: ["comment"],
    message: "Explain the reason when you choose Other.",
  });

const reasonText = (max: number) =>
  z.string().trim().min(1, "Write a short reason.").max(max, `Use at most ${max} characters.`);

export const moderationFormSchema = z
  .object({
    flagId: z.uuid(),
    action: z.enum(["release", "reject", "none"]),
    accuracy: z.enum(["correct", "incorrect", "unknown"]),
    reason: reasonText(MODERATION_REASON_MAX_LENGTH),
  })
  .refine((v) => v.action !== "none" || v.accuracy !== "unknown", {
    path: ["action"],
    message: "Choose an action, an accuracy assessment, or both.",
  });

export const reopenFormSchema = z.object({
  flagId: z.uuid(),
  reason: reasonText(MODERATION_REASON_MAX_LENGTH),
});

/** Mirrors the check in public.reopen_flag: a flag already waiting for review cannot be reopened. */
export function canReopen(flag: { status: "active" | "frozen" | "rejected"; accuracy: "correct" | "incorrect" | null }): boolean {
  return !(flag.status === "frozen" && flag.accuracy === null);
}

export const HISTORY_FILTERS = ["all", "release", "reject", "reopen", "correct", "incorrect"] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

export const HISTORY_FILTER_LABELS: Record<HistoryFilter, string> = {
  all: "All",
  release: "Released",
  reject: "Rejected",
  reopen: "Reopened",
  correct: "Marked correct",
  incorrect: "Marked incorrect",
};

/** Unknown or missing values fall back to "all". */
export function parseHistoryFilter(value: unknown): HistoryFilter {
  return HISTORY_FILTERS.find((f) => f === value) ?? "all";
}

export const resolveEventFormSchema = z.object({
  eventId: z.uuid(),
  resolution: z.enum(["confirmed", "false_alarm"]),
  reason: reasonText(MODERATION_REASON_MAX_LENGTH),
});

/** Lowercase host without "www.", e.g. "Jobs.Example.com" -> "jobs.example.com". Accepts a URL or a bare domain. */
export function normalizeDomain(input: string): string | null {
  const raw = input.trim().toLowerCase();
  if (!raw) return null;
  try {
    const host = new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/^www\./, "");
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

/** Same normalization as companies.normalized_name in create_job_card: whitespace collapsed, lowercased. */
export function normalizeCompanyName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export const blacklistAddSchema = z.discriminatedUnion("entryType", [
  z.object({
    entryType: z.literal("domain"),
    domain: z.string().transform((v, ctx) => {
      const domain = normalizeDomain(v);
      if (!domain) ctx.addIssue({ code: "custom", message: "Enter a domain such as example.com." });
      return domain ?? "";
    }),
    reason: reasonText(BLACKLIST_REASON_MAX_LENGTH),
  }),
  z.object({
    entryType: z.literal("company"),
    companyName: z.string().trim().min(1, "Enter the company name.").max(200, "Use at most 200 characters."),
    reason: reasonText(BLACKLIST_REASON_MAX_LENGTH),
  }),
  z.object({
    entryType: z.literal("job_posting"),
    jobPostingId: z.uuid("This job posting is not valid."),
    reason: reasonText(BLACKLIST_REASON_MAX_LENGTH),
  }),
]);

export const blacklistUpdateSchema = z.object({
  id: z.uuid(),
  reason: reasonText(BLACKLIST_REASON_MAX_LENGTH),
});

export const profileFormSchema = z.object({
  displayName: optionalText(100, "Use at most 100 characters."),
  headline: optionalText(200, "Use at most 200 characters."),
  location: optionalText(100, "Use at most 100 characters."),
  desiredPosition: optionalText(100, "Use at most 100 characters."),
});
