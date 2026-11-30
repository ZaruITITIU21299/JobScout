import "server-only";
import { z } from "zod";
import {
  FLAG_REASONS,
  canReopen,
  type FlagReason,
  type FlagTargetType,
  type HistoryFilter,
} from "@/lib/community/schemas";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Heuristic } from "@/lib/trust/anomaly";
import { accountAgeDays, isCommunityWarning, targetWeight } from "@/lib/trust/trustScore";

// Admin reads run with the admin's own session: RLS admin policies decide what is visible (FR-6.4).
// Only reporter emails come from the Auth admin API, because auth.users is not exposed through the API.
// Callers must check the admin role first (requireAdmin).

const QUEUE_LIMIT = 200;
const EVENT_LIMIT = 50;

export type QueueReporter = { id: string | null; email: string | null; trust: number | null; accountAgeDays: number | null };

export type QueueFlag = {
  id: string;
  reporter: QueueReporter;
  reason: FlagReason;
  comment: string | null;
  status: "active" | "frozen" | "rejected";
  lowQuality: boolean;
  accuracy: "correct" | "incorrect" | null;
  createdAt: string;
  heuristics: Heuristic[];
};

export type QueueTarget = {
  type: FlagTargetType;
  id: string;
  title: string;
  companyName: string | null;
  weight: number;
  warning: boolean;
  blacklisted: boolean;
  flags: QueueFlag[];
};

export type OpenAnomalyEvent = {
  id: string;
  heuristic: Heuristic;
  targetLabel: string | null;
  details: Record<string, unknown>;
  createdAt: string;
  flagCount: number;
  users: { email: string | null; action: "watchlisted" | "accuracy_reset" }[];
};

export type ReviewQueue = { targets: QueueTarget[]; events: OpenAnomalyEvent[] };

const flagRowSchema = z.object({
  id: z.uuid(),
  reporter_id: z.uuid().nullable(),
  target_type: z.enum(["job_posting", "company"]),
  job_posting_id: z.uuid().nullable(),
  company_id: z.uuid().nullable(),
  reason: z.enum(FLAG_REASONS),
  comment: z.string().nullable(),
  status: z.enum(["active", "frozen", "rejected"]),
  low_quality: z.boolean(),
  accuracy: z.enum(["correct", "incorrect"]).nullable(),
  created_at: z.string(),
});

const eventRowSchema = z.object({
  id: z.uuid(),
  heuristic: z.enum(["H1", "H2", "H3"]),
  job_posting_id: z.uuid().nullable(),
  company_id: z.uuid().nullable(),
  details: z.record(z.string(), z.unknown()),
  created_at: z.string(),
  anomaly_event_flags: z.array(z.object({ flag_id: z.uuid() })),
  anomaly_event_users: z.array(z.object({ user_id: z.uuid(), action: z.enum(["watchlisted", "accuracy_reset"]) })),
});

function fail(what: string, error: { code?: string }): never {
  logger.error("admin.read_failed", { what, code: error.code });
  throw new Error("Could not load the review queue.");
}

async function loadUsers(ids: string[], now: Date) {
  const admin = createAdminClient();
  const users = new Map<string, { email: string | null; accountAgeDays: number }>();
  await Promise.all(
    ids.map(async (id) => {
      const { data } = await admin.auth.admin.getUserById(id);
      if (data.user) {
        users.set(id, {
          email: data.user.email ?? null,
          accountAgeDays: accountAgeDays(new Date(data.user.created_at), now),
        });
      }
    }),
  );
  return users;
}

/** Flags waiting for a decision (frozen, low quality, or not yet assessed) grouped by target, plus open anomaly events. */
export async function getReviewQueue(now = new Date()): Promise<ReviewQueue> {
  const supabase = await createClient();

  const [queued, events] = await Promise.all([
    supabase
      .from("flags")
      .select("id, reporter_id, target_type, job_posting_id, company_id, reason, comment, status, low_quality, accuracy, created_at")
      .neq("status", "rejected")
      .or("status.eq.frozen,low_quality.eq.true,accuracy.is.null")
      .order("created_at", { ascending: false })
      .limit(QUEUE_LIMIT),
    supabase
      .from("anomaly_events")
      .select(
        "id, heuristic, job_posting_id, company_id, details, created_at, anomaly_event_flags(flag_id), anomaly_event_users(user_id, action)",
      )
      .is("resolved_at", null)
      .order("created_at", { ascending: false })
      .limit(EVENT_LIMIT),
  ]);
  if (queued.error) fail("flags", queued.error);
  if (events.error) fail("events", events.error);
  const flags = z.array(flagRowSchema).parse(queued.data);
  const openEvents = z.array(eventRowSchema).parse(events.data);

  const postingIds = [
    ...new Set([...flags, ...openEvents].map((f) => f.job_posting_id).filter((id): id is string => id !== null)),
  ];
  const companyIds = [
    ...new Set([...flags, ...openEvents].map((f) => f.company_id).filter((id): id is string => id !== null)),
  ];

  const targetFilter = [
    ...(postingIds.length > 0 ? [`job_posting_id.in.(${postingIds.join(",")})`] : []),
    ...(companyIds.length > 0 ? [`company_id.in.(${companyIds.join(",")})`] : []),
  ].join(",");

  const [postings, companies, allTargetFlags, links, blacklist] = await Promise.all([
    postingIds.length > 0
      ? supabase.from("job_postings").select("id, title, companies(name)").in("id", postingIds)
      : Promise.resolve({ data: [], error: null }),
    companyIds.length > 0
      ? supabase.from("companies").select("id, name").in("id", companyIds)
      : Promise.resolve({ data: [], error: null }),
    targetFilter
      ? supabase
          .from("flags")
          .select("reporter_id, job_posting_id, company_id, status, low_quality")
          .neq("status", "rejected")
          .or(targetFilter)
      : Promise.resolve({ data: [], error: null }),
    flags.length > 0
      ? supabase
          .from("anomaly_event_flags")
          .select("flag_id, anomaly_events!inner(heuristic)")
          .in(
            "flag_id",
            flags.map((f) => f.id),
          )
      : Promise.resolve({ data: [], error: null }),
    targetFilter
      ? supabase.from("blacklist_entries").select("job_posting_id, company_id").is("removed_at", null).or(targetFilter)
      : Promise.resolve({ data: [], error: null }),
  ]);
  for (const [what, r] of Object.entries({ postings, companies, allTargetFlags, links, blacklist })) {
    if (r.error) fail(what, r.error);
  }

  const postingInfo = new Map(
    z
      .array(z.object({ id: z.uuid(), title: z.string(), companies: z.object({ name: z.string() }).nullable() }))
      .parse(postings.data)
      .map((p) => [p.id, { title: p.title, companyName: p.companies?.name ?? null }]),
  );
  const companyNames = new Map(
    z
      .array(z.object({ id: z.uuid(), name: z.string() }))
      .parse(companies.data)
      .map((c) => [c.id, c.name]),
  );
  const targetFlags = z
    .array(
      z.object({
        reporter_id: z.uuid().nullable(),
        job_posting_id: z.uuid().nullable(),
        company_id: z.uuid().nullable(),
        status: z.enum(["active", "frozen", "rejected"]),
        low_quality: z.boolean(),
      }),
    )
    .parse(allTargetFlags.data);
  const heuristicsByFlag = new Map<string, Heuristic[]>();
  for (const link of z
    .array(z.object({ flag_id: z.uuid(), anomaly_events: z.object({ heuristic: z.enum(["H1", "H2", "H3"]) }) }))
    .parse(links.data)) {
    heuristicsByFlag.set(link.flag_id, [...(heuristicsByFlag.get(link.flag_id) ?? []), link.anomaly_events.heuristic]);
  }
  const blacklisted = new Set(
    z
      .array(z.object({ job_posting_id: z.uuid().nullable(), company_id: z.uuid().nullable() }))
      .parse(blacklist.data)
      .map((b) => b.job_posting_id ?? b.company_id),
  );

  const userIds = [
    ...new Set(
      [
        ...targetFlags.map((f) => f.reporter_id),
        ...flags.map((f) => f.reporter_id),
        ...openEvents.flatMap((e) => e.anomaly_event_users.map((u) => u.user_id)),
      ].filter((id): id is string => id !== null),
    ),
  ];
  const [users, trustRows] = await Promise.all([
    loadUsers(userIds, now),
    userIds.length > 0
      ? supabase.from("trust_scores").select("user_id, score").in("user_id", userIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (trustRows.error) fail("trust", trustRows.error);
  const trust = new Map(
    z
      .array(z.object({ user_id: z.uuid(), score: z.coerce.number() }))
      .parse(trustRows.data)
      .map((t) => [t.user_id, t.score]),
  );

  const label = (postingId: string | null, companyId: string | null) => {
    if (postingId) {
      const p = postingInfo.get(postingId);
      return { title: p?.title ?? "Unknown job posting", companyName: p?.companyName ?? null };
    }
    return { title: companyNames.get(companyId ?? "") ?? "Unknown company", companyName: null };
  };

  const targets = new Map<string, QueueTarget>();
  for (const f of flags) {
    const type = f.target_type;
    const id = (type === "job_posting" ? f.job_posting_id : f.company_id) as string;
    let target = targets.get(id);
    if (!target) {
      const onTarget = targetFlags.filter((t) => (type === "job_posting" ? t.job_posting_id : t.company_id) === id);
      const weight = targetWeight(
        onTarget.map((t) => ({
          status: t.status,
          lowQuality: t.low_quality,
          reporterTrust: t.reporter_id ? (trust.get(t.reporter_id) ?? null) : null,
        })),
      );
      target = {
        type,
        id,
        ...label(f.job_posting_id, f.company_id),
        weight,
        warning: isCommunityWarning(weight),
        blacklisted: blacklisted.has(id),
        flags: [],
      };
      targets.set(id, target);
    }
    const user = f.reporter_id ? users.get(f.reporter_id) : undefined;
    target.flags.push({
      id: f.id,
      reporter: {
        id: f.reporter_id,
        email: user?.email ?? null,
        trust: f.reporter_id ? (trust.get(f.reporter_id) ?? null) : null,
        accountAgeDays: user?.accountAgeDays ?? null,
      },
      reason: f.reason,
      comment: f.comment,
      status: f.status,
      lowQuality: f.low_quality,
      accuracy: f.accuracy,
      createdAt: f.created_at,
      heuristics: heuristicsByFlag.get(f.id) ?? [],
    });
  }

  return {
    // targets with held-back flags first
    targets: [...targets.values()].sort(
      (a, b) =>
        Number(b.flags.some((f) => f.status === "frozen" || f.lowQuality)) -
        Number(a.flags.some((f) => f.status === "frozen" || f.lowQuality)),
    ),
    events: openEvents.map((e) => ({
      id: e.id,
      heuristic: e.heuristic,
      targetLabel: e.job_posting_id || e.company_id ? label(e.job_posting_id, e.company_id).title : null,
      details: e.details,
      createdAt: e.created_at,
      flagCount: e.anomaly_event_flags.length,
      users: e.anomaly_event_users.map((u) => ({ email: users.get(u.user_id)?.email ?? null, action: u.action })),
    })),
  };
}

const HISTORY_LIMIT = 200;

export type HistoryEntry = {
  id: string;
  createdAt: string;
  adminEmail: string | null;
  action: "release" | "reject" | "reopen" | "none";
  accuracy: "correct" | "incorrect" | "unknown";
  reason: string;
  flag: {
    id: string;
    reason: FlagReason;
    comment: string | null;
    targetType: FlagTargetType;
    targetTitle: string;
    companyName: string | null;
    reporter: QueueReporter;
    /** The flag's state now, which may differ from what this decision set. */
    state: "counted" | "held" | "rejected";
    accuracy: "correct" | "incorrect" | null;
    canReopen: boolean;
  };
};

const historyRowSchema = z.object({
  id: z.uuid(),
  admin_id: z.uuid().nullable(),
  action: z.enum(["release", "reject", "reopen", "none"]),
  accuracy_assessment: z.enum(["correct", "incorrect", "unknown"]),
  reason: z.string(),
  created_at: z.string(),
  flags: flagRowSchema,
});

/** Past admin decisions on flags, newest first (audit trail, and the place to fix a wrong review). */
export async function getModerationHistory(filter: HistoryFilter, now = new Date()): Promise<HistoryEntry[]> {
  const supabase = await createClient();
  let query = supabase
    .from("moderation_decisions")
    .select(
      "id, admin_id, action, accuracy_assessment, reason, created_at, flags!inner(id, reporter_id, target_type, job_posting_id, company_id, reason, comment, status, low_quality, accuracy, created_at)",
    )
    .order("created_at", { ascending: false })
    .limit(HISTORY_LIMIT);
  if (filter === "release" || filter === "reject" || filter === "reopen") query = query.eq("action", filter);
  if (filter === "correct" || filter === "incorrect") query = query.eq("accuracy_assessment", filter);

  const { data, error } = await query;
  if (error) fail("history", error);
  const rows = z.array(historyRowSchema).parse(data);

  const postingIds = [...new Set(rows.map((r) => r.flags.job_posting_id).filter((id): id is string => id !== null))];
  const companyIds = [...new Set(rows.map((r) => r.flags.company_id).filter((id): id is string => id !== null))];
  const reporterIds = rows.map((r) => r.flags.reporter_id).filter((id): id is string => id !== null);
  const userIds = [...new Set([...reporterIds, ...rows.map((r) => r.admin_id).filter((id): id is string => id !== null)])];

  const [postings, companies, trustRows, users] = await Promise.all([
    postingIds.length > 0
      ? supabase.from("job_postings").select("id, title, companies(name)").in("id", postingIds)
      : Promise.resolve({ data: [], error: null }),
    companyIds.length > 0
      ? supabase.from("companies").select("id, name").in("id", companyIds)
      : Promise.resolve({ data: [], error: null }),
    reporterIds.length > 0
      ? supabase.from("trust_scores").select("user_id, score").in("user_id", [...new Set(reporterIds)])
      : Promise.resolve({ data: [], error: null }),
    loadUsers(userIds, now),
  ]);
  for (const [what, r] of Object.entries({ postings, companies, trustRows })) {
    if (r.error) fail(what, r.error);
  }

  const postingInfo = new Map(
    z
      .array(z.object({ id: z.uuid(), title: z.string(), companies: z.object({ name: z.string() }).nullable() }))
      .parse(postings.data)
      .map((p) => [p.id, { title: p.title, companyName: p.companies?.name ?? null }]),
  );
  const companyNames = new Map(
    z
      .array(z.object({ id: z.uuid(), name: z.string() }))
      .parse(companies.data)
      .map((c) => [c.id, c.name]),
  );
  const trust = new Map(
    z
      .array(z.object({ user_id: z.uuid(), score: z.coerce.number() }))
      .parse(trustRows.data)
      .map((t) => [t.user_id, t.score]),
  );

  return rows.map((row) => {
    const f = row.flags;
    const posting = f.job_posting_id ? postingInfo.get(f.job_posting_id) : undefined;
    const reporter = f.reporter_id ? users.get(f.reporter_id) : undefined;
    return {
      id: row.id,
      createdAt: row.created_at,
      adminEmail: row.admin_id ? (users.get(row.admin_id)?.email ?? null) : null,
      action: row.action,
      accuracy: row.accuracy_assessment,
      reason: row.reason,
      flag: {
        id: f.id,
        reason: f.reason,
        comment: f.comment,
        targetType: f.target_type,
        targetTitle: f.job_posting_id
          ? (posting?.title ?? "Unknown job posting")
          : (companyNames.get(f.company_id ?? "") ?? "Unknown company"),
        companyName: posting?.companyName ?? null,
        reporter: {
          id: f.reporter_id,
          email: reporter?.email ?? null,
          trust: f.reporter_id ? (trust.get(f.reporter_id) ?? null) : null,
          accountAgeDays: reporter?.accountAgeDays ?? null,
        },
        state: f.status === "rejected" ? "rejected" : f.status === "frozen" || f.low_quality ? "held" : "counted",
        accuracy: f.accuracy,
        canReopen: canReopen(f),
      },
    };
  });
}

export type BlacklistEntry = {
  id: string;
  entryType: "company" | "job_posting" | "domain";
  label: string;
  reason: string;
  createdAt: string;
};

/** Active blacklist entries (FR-1.5). */
export async function listBlacklist(): Promise<BlacklistEntry[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("blacklist_entries")
    .select("id, entry_type, domain, reason, created_at, companies(name), job_postings(title)")
    .is("removed_at", null)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) {
    logger.error("admin.blacklist_failed", { code: error.code });
    throw new Error("Could not load the blacklist.");
  }
  return z
    .array(
      z.object({
        id: z.uuid(),
        entry_type: z.enum(["company", "job_posting", "domain"]),
        domain: z.string().nullable(),
        reason: z.string(),
        created_at: z.string(),
        companies: z.object({ name: z.string() }).nullable(),
        job_postings: z.object({ title: z.string() }).nullable(),
      }),
    )
    .parse(data)
    .map((row) => ({
      id: row.id,
      entryType: row.entry_type,
      label: row.domain ?? row.companies?.name ?? row.job_postings?.title ?? "Unknown",
      reason: row.reason,
      createdAt: row.created_at,
    }));
}
