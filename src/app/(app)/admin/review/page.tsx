import { Suspense } from "react";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { BlacklistPostingForm } from "@/components/admin/BlacklistForms";
import { FlagDecisionForm } from "@/components/admin/FlagDecisionForm";
import { ResolveEventForm } from "@/components/admin/ResolveEventForm";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Skeleton } from "@/components/ui/Skeleton";
import { getReviewQueue, type QueueFlag, type QueueTarget } from "@/lib/admin/queries";
import { requireAdmin } from "@/lib/auth";
import { FLAG_REASON_LABELS } from "@/lib/community/schemas";
import { formatTimestamp } from "@/lib/dates";
import { HEURISTIC_NAMES } from "@/lib/trust/anomaly";

export default function ReviewPage() {
  return (
    <Suspense fallback={<Skeleton label="Loading review queue" className="h-96" />}>
      <Review />
    </Suspense>
  );
}

function flagState(flag: QueueFlag): string {
  if (flag.status === "frozen") return "Frozen";
  if (flag.lowQuality) return "Low quality";
  return "Counted, not assessed";
}

function FlagRow({ flag }: { flag: QueueFlag }) {
  const heldBack = flag.status === "frozen" || flag.lowQuality;
  return (
    <li className="flex flex-col gap-3 border-t border-border py-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge>{flagState(flag)}</Badge>
        <span className="font-semibold">{FLAG_REASON_LABELS[flag.reason]}</span>
        <span className="text-muted">on {formatTimestamp(flag.createdAt)}</span>
        {flag.heuristics.map((h) => (
          <span key={h} title={HEURISTIC_NAMES[h]} className="border border-caution px-1.5 font-mono text-xs text-caution">
            {h}
          </span>
        ))}
      </div>
      <p className="text-sm text-muted">
        Reporter: {flag.reporter.email ?? (flag.reporter.id ? "unknown account" : "deleted account")}
        {flag.reporter.trust !== null ? `, trust ${flag.reporter.trust.toFixed(3)} (weight ${(flag.reporter.trust ** 2).toFixed(3)})` : ""}
        {flag.reporter.accountAgeDays !== null ? `, account ${Math.floor(flag.reporter.accountAgeDays)} days old` : ""}
      </p>
      {flag.comment ? <blockquote className="border-l-2 border-border pl-3 text-sm">{flag.comment}</blockquote> : null}
      <FlagDecisionForm flagId={flag.id} heldBack={heldBack} rejected={flag.status === "rejected"} />
    </li>
  );
}

function TargetPanel({ target }: { target: QueueTarget }) {
  return (
    <Panel
      label={target.type === "job_posting" ? "TARGET.JOB_POSTING" : "TARGET.COMPANY"}
      title={target.title}
      actions={target.blacklisted ? <Badge>Blacklisted</Badge> : null}
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          {target.companyName ? `${target.companyName}. ` : ""}Current community weight{" "}
          <span className="font-mono">{target.weight.toFixed(3)}</span>
          {target.warning ? " (users see a warning)" : ""}.
        </p>
        {target.type === "job_posting" && !target.blacklisted ? <BlacklistPostingForm jobPostingId={target.id} /> : null}
        <ul>
          {target.flags.map((flag) => (
            <FlagRow key={flag.id} flag={flag} />
          ))}
        </ul>
      </div>
    </Panel>
  );
}

async function Review() {
  await requireAdmin();
  const queue = await getReviewQueue();

  return (
    <>
      <PageHeader
        label="ADMIN.REVIEW"
        title="Review queue"
        description="Flags held back by the anti-abuse checks, and reports not yet assessed (UC-10)."
      />
      <AdminTabs current="/admin/review" />

      <section aria-labelledby="events-heading" className="flex flex-col gap-4">
        <h2 id="events-heading" className="font-display text-xl font-semibold uppercase tracking-wide">
          Open anomaly events ({queue.events.length})
        </h2>
        {queue.events.length === 0 ? (
          <p className="text-sm text-muted">No open anomaly events.</p>
        ) : (
          queue.events.map((event) => (
            <Panel key={event.id} label={`ANOMALY.${event.heuristic}`} title={HEURISTIC_NAMES[event.heuristic]}>
              <div className="flex flex-col gap-3 text-sm">
                <p className="text-muted">
                  {formatTimestamp(event.createdAt)}
                  {event.targetLabel ? `, target: ${event.targetLabel}` : ""}. {event.flagCount} flag
                  {event.flagCount === 1 ? "" : "s"} affected.
                </p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-xs">
                  {Object.entries(event.details).map(([key, value]) => (
                    <div key={key} className="contents">
                      <dt className="text-muted">{key}</dt>
                      <dd>{String(value)}</dd>
                    </div>
                  ))}
                </dl>
                {event.users.length > 0 ? (
                  <p className="text-muted">
                    Accounts:{" "}
                    {event.users
                      .map((u) => `${u.email ?? "deleted account"} (${u.action === "watchlisted" ? "watchlisted" : "accuracy reset"})`)
                      .join(", ")}
                  </p>
                ) : null}
                <ResolveEventForm eventId={event.id} />
              </div>
            </Panel>
          ))
        )}
      </section>

      <section aria-labelledby="flags-heading" className="flex flex-col gap-4">
        <h2 id="flags-heading" className="font-display text-xl font-semibold uppercase tracking-wide">
          Reports to review ({queue.targets.reduce((n, t) => n + t.flags.length, 0)})
        </h2>
        {queue.targets.length === 0 ? (
          <EmptyState title="Nothing to review" description="New reports and frozen flags will appear here." />
        ) : (
          queue.targets.map((target) => <TargetPanel key={target.id} target={target} />)
        )}
      </section>
    </>
  );
}
