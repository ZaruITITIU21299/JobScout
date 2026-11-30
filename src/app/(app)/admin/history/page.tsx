import Link from "next/link";
import { Suspense } from "react";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { ReopenFlagForm } from "@/components/admin/ReopenFlagForm";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { getModerationHistory, type HistoryEntry } from "@/lib/admin/queries";
import { requireAdmin } from "@/lib/auth";
import {
  FLAG_REASON_LABELS,
  HISTORY_FILTER_LABELS,
  HISTORY_FILTERS,
  parseHistoryFilter,
  type HistoryFilter,
} from "@/lib/community/schemas";
import { formatTimestamp } from "@/lib/dates";

const ACTION_TEXT: Record<HistoryEntry["action"], string> = {
  release: "Released",
  reject: "Rejected",
  reopen: "Reopened",
  none: "No state change",
};

const ACCURACY_TEXT: Record<HistoryEntry["accuracy"], string> = {
  correct: "marked correct",
  incorrect: "marked incorrect",
  unknown: "accuracy not assessed",
};

const STATE_TEXT: Record<HistoryEntry["flag"]["state"], string> = {
  counted: "counted",
  held: "waiting for review",
  rejected: "rejected",
};

export default function HistoryPage({ searchParams }: PageProps<"/admin/history">) {
  return (
    <>
      <PageHeader
        label="ADMIN.HISTORY"
        title="Review history"
        description="Every admin decision on a report, newest first. Reopen a report to review it again."
      />
      <AdminTabs current="/admin/history" />
      <Suspense fallback={<Skeleton label="Loading history" className="h-96" />}>
        <History searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function FilterLinks({ current }: { current: HistoryFilter }) {
  return (
    <nav aria-label="Filter decisions">
      <ul className="flex flex-wrap gap-2">
        {HISTORY_FILTERS.map((filter) => (
          <li key={filter}>
            <Link
              href={filter === "all" ? "/admin/history" : `/admin/history?filter=${filter}`}
              aria-current={filter === current ? "page" : undefined}
              className={`inline-flex min-h-8 items-center border px-2 text-xs uppercase tracking-wider ${
                filter === current ? "border-accent text-accent" : "border-border text-muted hover:text-text"
              }`}
            >
              {HISTORY_FILTER_LABELS[filter]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function HistoryRow({ entry }: { entry: HistoryEntry }) {
  const { flag } = entry;
  return (
    <li className="flex flex-col gap-2 border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge>{ACTION_TEXT[entry.action]}</Badge>
        <span>{ACCURACY_TEXT[entry.accuracy]}</span>
        <span className="text-muted">
          by {entry.adminEmail ?? "a deleted admin"} on {formatTimestamp(entry.createdAt)}
        </span>
      </div>
      <p className="text-sm">
        <span className="text-muted">Decision reason: </span>
        {entry.reason}
      </p>
      <div className="flex flex-col gap-1 border-l-2 border-border pl-3 text-sm">
        <p>
          <span className="font-semibold">{FLAG_REASON_LABELS[flag.reason]}</span> on{" "}
          {flag.targetType === "job_posting" ? "job posting" : "company"} &ldquo;{flag.targetTitle}&rdquo;
          {flag.companyName ? ` (${flag.companyName})` : ""}
        </p>
        <p className="text-muted">
          Reporter: {flag.reporter.email ?? (flag.reporter.id ? "unknown account" : "deleted account")}
          {flag.reporter.trust !== null ? `, trust ${flag.reporter.trust.toFixed(3)}` : ""}
        </p>
        {flag.comment ? <p className="text-muted">Comment: {flag.comment}</p> : null}
        <p className="text-muted">
          Now: {STATE_TEXT[flag.state]}
          {flag.accuracy ? `, ${flag.accuracy}` : ""}
        </p>
      </div>
      {flag.canReopen ? (
        <ReopenFlagForm flagId={flag.id} decisionId={entry.id} />
      ) : (
        <p className="text-sm text-muted">
          This report is in the{" "}
          <Link href="/admin/review" className="text-accent underline underline-offset-4">
            review queue
          </Link>
          .
        </p>
      )}
    </li>
  );
}

async function History({ searchParams }: { searchParams: PageProps<"/admin/history">["searchParams"] }) {
  await requireAdmin();
  const filter = parseHistoryFilter((await searchParams).filter);
  const entries = await getModerationHistory(filter);

  return (
    <section aria-label="Decisions" className="flex flex-col gap-4">
      <FilterLinks current={filter} />
      {entries.length === 0 ? (
        <EmptyState title="No decisions" description="Decisions from the review queue will appear here." />
      ) : (
        <ul className="flex flex-col gap-3">
          {entries.map((entry) => (
            <HistoryRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
    </section>
  );
}
