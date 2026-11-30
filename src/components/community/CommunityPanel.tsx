import { ReportForm } from "@/components/community/ReportForm";
import { Banner } from "@/components/ui/Banner";
import { Panel } from "@/components/ui/Panel";
import { requireUser } from "@/lib/auth";
import { FLAG_REASON_LABELS, type FlagTargetType } from "@/lib/community/schemas";
import { getCommunitySignals, getOwnFlags, type CommunitySummary, type OwnFlag } from "@/lib/community/signals";
import { COMMUNITY_WARNING_WEIGHT } from "@/lib/config";
import { formatTimestamp } from "@/lib/dates";

type CommunityProps = { cardId: string; jobPostingId: string; companyId: string | null; companyName: string };

function reasonsText(summary: CommunitySummary): string {
  return summary.reasons.map((r) => `${FLAG_REASON_LABELS[r.reason]} (${r.count})`).join(", ");
}

function SummaryLine({ label, summary }: { label: string; summary: CommunitySummary }) {
  if (summary.countedFlags === 0 && summary.heldFlags === 0) {
    return <li>{label}: no reports.</li>;
  }
  return (
    <li>
      {label}: {summary.countedFlags} report{summary.countedFlags === 1 ? "" : "s"} counted, weight{" "}
      <span className="font-mono">{summary.weight.toFixed(2)}</span>
      {summary.warning ? " (warning level reached)" : ` (warning at ${COMMUNITY_WARNING_WEIGHT.toFixed(2)})`}
      {summary.reasons.length > 0 ? `. Reasons: ${reasonsText(summary)}` : ""}.
      {summary.heldFlags > 0
        ? ` ${summary.heldFlags} more ${summary.heldFlags === 1 ? "is" : "are"} waiting for admin review and ${summary.heldFlags === 1 ? "does" : "do"} not count yet.`
        : ""}
    </li>
  );
}

const OWN_STATE_TEXT: Record<OwnFlag["state"], string> = {
  counted: "counted",
  under_review: "waiting for admin review",
  rejected: "not accepted by an admin",
};

/** Community warning shown at the top of the job page (FR-5.3), only when the weight threshold is reached. */
export async function CommunityWarning({ jobPostingId, companyId, companyName }: Omit<CommunityProps, "cardId">) {
  const signals = await getCommunitySignals(jobPostingId, companyId);
  const warned = [
    signals.posting.warning ? { label: "this job posting", summary: signals.posting } : null,
    signals.company?.warning ? { label: `the company "${companyName}"`, summary: signals.company } : null,
  ].filter((w) => w !== null);
  if (warned.length === 0) return null;

  return (
    <Banner variant="caution" title="Other users reported this job">
      <ul className="flex list-disc flex-col gap-1 pl-5">
        {warned.map((w) => (
          <li key={w.label}>
            Users reported {w.label}: {reasonsText(w.summary)}. Combined weight{" "}
            <span className="font-mono">{w.summary.weight.toFixed(2)}</span> (warning at{" "}
            {COMMUNITY_WARNING_WEIGHT.toFixed(2)}).
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">
        Community reports are opinions, weighted by each reporter&apos;s Trust Score. Check the company yourself.
      </p>
    </Banner>
  );
}

/** Report counts, the user's own reports, and the report form (UC-08). */
export async function CommunityPanel({ cardId, jobPostingId, companyId, companyName }: CommunityProps) {
  const user = await requireUser();
  const [signals, own] = await Promise.all([
    getCommunitySignals(jobPostingId, companyId),
    getOwnFlags(user.id, jobPostingId, companyId),
  ]);
  const reported = new Set(own.map((f) => f.targetType));
  const available: FlagTargetType[] = (["job_posting", "company"] as const).filter(
    (t) => !reported.has(t) && (t === "job_posting" || companyId !== null),
  );

  return (
    <Panel label="COMMUNITY.REPORTS" title="Community reports">
      <div className="flex flex-col gap-4 text-sm">
        <ul className="flex flex-col gap-1">
          <SummaryLine label="This job" summary={signals.posting} />
          {signals.company ? <SummaryLine label="This company" summary={signals.company} /> : null}
        </ul>
        {own.length > 0 ? (
          <ul className="flex flex-col gap-1 text-muted">
            {own.map((f) => (
              <li key={f.targetType}>
                You reported {f.targetType === "job_posting" ? "this job" : "this company"} as{" "}
                {FLAG_REASON_LABELS[f.reason]} on {formatTimestamp(f.createdAt)}: {OWN_STATE_TEXT[f.state]}.
              </li>
            ))}
          </ul>
        ) : null}
        {available.length > 0 ? (
          <details>
            <summary className="cursor-pointer text-accent underline underline-offset-4">Report this job</summary>
            <div className="mt-3">
              <ReportForm cardId={cardId} companyName={companyName} targets={available} />
            </div>
          </details>
        ) : null}
      </div>
    </Panel>
  );
}
