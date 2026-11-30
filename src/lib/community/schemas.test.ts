import { describe, expect, it } from "vitest";
import {
  blacklistAddSchema,
  canReopen,
  flagFormSchema,
  moderationFormSchema,
  normalizeCompanyName,
  normalizeDomain,
  parseHistoryFilter,
  reopenFormSchema,
} from "@/lib/community/schemas";
import { filledProfileFields } from "@/lib/trust/profile";

const CARD = "4f2c8a8e-3c0b-4a8e-9a57-6f1f3b2a9d10";

describe("flagFormSchema", () => {
  it("accepts a reason without a comment", () => {
    const parsed = flagFormSchema.parse({ cardId: CARD, targetType: "job_posting", reason: "scam", comment: "  " });
    expect(parsed.comment).toBeNull();
  });

  it("requires a comment for Other", () => {
    const result = flagFormSchema.safeParse({ cardId: CARD, targetType: "company", reason: "other", comment: "" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(["comment"]);
  });

  it("rejects unknown reasons and targets", () => {
    expect(flagFormSchema.safeParse({ cardId: CARD, targetType: "job_posting", reason: "spam", comment: "" }).success).toBe(false);
    expect(flagFormSchema.safeParse({ cardId: CARD, targetType: "user", reason: "scam", comment: "" }).success).toBe(false);
  });
});

describe("moderationFormSchema", () => {
  const base = { flagId: CARD, reason: "Checked the company register." };

  it("rejects a decision that changes nothing", () => {
    expect(moderationFormSchema.safeParse({ ...base, action: "none", accuracy: "unknown" }).success).toBe(false);
  });

  it("accepts an accuracy assessment alone", () => {
    expect(moderationFormSchema.safeParse({ ...base, action: "none", accuracy: "correct" }).success).toBe(true);
  });

  it("requires a reason", () => {
    expect(moderationFormSchema.safeParse({ ...base, reason: " ", action: "reject", accuracy: "incorrect" }).success).toBe(false);
  });
});

describe("reopening reviewed flags", () => {
  it("allows reopening reviewed flags only", () => {
    expect(canReopen({ status: "rejected", accuracy: "incorrect" })).toBe(true);
    expect(canReopen({ status: "active", accuracy: null })).toBe(true);
    expect(canReopen({ status: "frozen", accuracy: "correct" })).toBe(true);
    expect(canReopen({ status: "frozen", accuracy: null })).toBe(false);
  });

  it("requires a reason", () => {
    expect(reopenFormSchema.safeParse({ flagId: CARD, reason: "" }).success).toBe(false);
    expect(reopenFormSchema.safeParse({ flagId: CARD, reason: "Misclicked reject" }).success).toBe(true);
  });

  it("falls back to all for unknown history filters", () => {
    expect(parseHistoryFilter("reject")).toBe("reject");
    expect(parseHistoryFilter("drop table")).toBe("all");
    expect(parseHistoryFilter(undefined)).toBe("all");
  });
});

describe("normalizeDomain", () => {
  it("accepts bare domains and URLs", () => {
    expect(normalizeDomain("Fake-Jobs.Example")).toBe("fake-jobs.example");
    expect(normalizeDomain("https://www.example.com/jobs?id=1")).toBe("example.com");
  });

  it("rejects values that are not domains", () => {
    expect(normalizeDomain("")).toBeNull();
    expect(normalizeDomain("localhost")).toBeNull();
    expect(normalizeDomain("not a domain")).toBeNull();
  });
});

describe("blacklistAddSchema", () => {
  it("normalizes the domain", () => {
    const parsed = blacklistAddSchema.parse({ entryType: "domain", domain: "WWW.Scam.example", reason: "Known scam site" });
    expect(parsed).toMatchObject({ entryType: "domain", domain: "scam.example" });
  });

  it("reports an invalid domain", () => {
    expect(blacklistAddSchema.safeParse({ entryType: "domain", domain: "nope", reason: "x" }).success).toBe(false);
  });
});

it("normalizes company names like create_job_card", () => {
  expect(normalizeCompanyName("  ACME   Viet  Nam ")).toBe("acme viet nam");
});

it("counts filled profile fields, ignoring blanks", () => {
  expect(filledProfileFields(null)).toBe(0);
  expect(filledProfileFields({ display_name: "An", headline: "  ", location: null, desired_position: "Dev" })).toBe(2);
});
