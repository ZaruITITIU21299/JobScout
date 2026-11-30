import { runScamCheck } from "@/app/(app)/jobs/actions";
import { AutoRefresh } from "@/components/ai/AutoRefresh";
import { ServerActionButton } from "@/components/ai/ServerActionButton";
import { EvidenceList } from "@/components/scam/EvidenceList";
import { Banner } from "@/components/ui/Banner";
import { extractionErrorMessage } from "@/lib/ai/messages";
import { formatTimestamp } from "@/lib/dates";
import { getScamState, type ScamState } from "@/lib/scam/queries";

type Checked = Extract<ScamState, { status: "pending" | "done" }>;

/** What the check was based on, so the user can judge it (and the thesis can trace it). */
function CheckDetails({ state }: { state: Checked }) {
  const ai = state.llmInvoked
    ? state.llmErrorCode
      ? "AI analysis was needed but did not finish"
      : `AI analysis by ${state.llmModel ?? "the configured model"}`
    : "AI analysis not needed (the rules were decisive)";
  return (
    <p className="text-xs text-muted">
      Automated check on {formatTimestamp(state.checkedAt)}: rules {state.ruleSetVersion}, {ai}, combined by{" "}
      {state.aggregatorVersion}. Automated checks can be wrong; verify the company before sharing personal data or
      paying anything.
    </p>
  );
}

/**
 * Scam warning banner (FR-4.5, FR-4.6). A warning is only shown with evidence, and the wording states
 * likelihood ("shows signs of"), never certainty.
 */
export async function ScamCheckPanel({ cardId, jobPostingId }: { cardId: string; jobPostingId: string }) {
  const state = await getScamState(jobPostingId);
  const check = (label: string) => (
    <ServerActionButton label={label} pendingLabel="Checking..." action={runScamCheck.bind(null, cardId)} />
  );

  if (state.status === "none") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border border-dashed border-border px-4 py-3">
        <p className="text-sm text-muted">This job has not been checked for scam signs yet.</p>
        {check("Run scam check")}
      </div>
    );
  }

  if (state.status === "pending") {
    return (
      <div aria-live="polite" className="flex flex-col gap-3">
        <AutoRefresh />
        <Banner variant="info" title="Checking for scam signs">
          <p>The rules found some signs but were not decisive, so the AI is analyzing the job description.</p>
        </Banner>
      </div>
    );
  }

  const hasEvidence = state.evidence.length > 0;
  const outdated = state.outdated ? (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">This check used older rules. A new check may give a different result.</p>
      {check("Check again")}
    </div>
  ) : null;

  if ((state.verdict === "scam" || state.verdict === "misleading") && hasEvidence) {
    const scam = state.verdict === "scam";
    const fallbackTitle = scam ? "This job shows signs of a possible scam" : "This job may be misleading";
    return (
      <div className="flex flex-col gap-3">
        <Banner
          variant={scam ? "danger" : "caution"}
          title={state.labels.length > 0 ? `Warning signs: ${state.labels.join(", ")}` : fallbackTitle}
        >
          <div className="flex flex-col gap-4">
            <p>
              {scam
                ? "JobScout found warning signs often seen in scam job posts. Be careful before paying anything or sharing personal documents."
                : "JobScout found signs that the job may differ from what the title suggests."}
            </p>
            <EvidenceList evidence={state.evidence} />
            <CheckDetails state={state} />
          </div>
        </Banner>
        {outdated}
      </div>
    );
  }

  if (state.verdict === "unknown") {
    return (
      <div className="flex flex-col gap-3">
        <Banner variant="caution" title="Scam check incomplete">
          <div className="flex flex-col gap-4">
            <p>
              The rules were not decisive and the AI analysis is unavailable: {extractionErrorMessage(state.llmErrorCode)}
              {hasEvidence ? " The signs the rules found are listed below; on their own they are weak." : ""}
            </p>
            {hasEvidence ? <EvidenceList evidence={state.evidence} /> : null}
            <CheckDetails state={state} />
          </div>
        </Banner>
        {check("Try again")}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 border border-border bg-surface px-4 py-3">
      <p className="text-sm">
        <span aria-hidden="true" className="font-mono text-success">
          [✓]{" "}
        </span>
        No clear scam signs found. This does not guarantee the job is genuine.
      </p>
      {hasEvidence ? (
        <details>
          <summary className="cursor-pointer text-sm text-accent underline underline-offset-4">
            Show {state.evidence.length} weak sign{state.evidence.length === 1 ? "" : "s"} that were checked
          </summary>
          <div className="mt-3">
            <EvidenceList evidence={state.evidence} />
          </div>
        </details>
      ) : null}
      <CheckDetails state={state} />
      {outdated}
    </div>
  );
}
