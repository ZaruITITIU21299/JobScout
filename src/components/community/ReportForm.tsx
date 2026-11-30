"use client";

import { useActionState, useState } from "react";
import { reportJob } from "@/app/(app)/jobs/actions";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import { FLAG_REASON_LABELS, FLAG_REASONS, type FlagTargetType } from "@/lib/community/schemas";
import { FLAG_COMMENT_MAX_LENGTH } from "@/lib/config";

type ReportFormProps = {
  cardId: string;
  companyName: string;
  /** Targets the user has not reported yet. */
  targets: FlagTargetType[];
};

export function ReportForm({ cardId, companyName, targets }: ReportFormProps) {
  const [state, formAction, sending] = useActionState(reportJob, null);
  const [reason, setReason] = useState<string>("");
  const fieldErrors = state?.error?.fieldErrors;

  if (state?.data) {
    return <Banner variant="success">{state.data}</Banner>;
  }

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <div aria-live="polite">
        {state?.error && !fieldErrors ? <Banner variant="danger">{state.error.message}</Banner> : null}
      </div>
      <input type="hidden" name="cardId" value={cardId} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">What are you reporting?</legend>
        {targets.map((target, i) => (
          <label key={target} className="flex items-center gap-2 text-sm">
            <input type="radio" name="targetType" value={target} defaultChecked={i === 0} className="accent-accent" />
            {target === "job_posting" ? "This job posting" : `The company "${companyName}"`}
          </label>
        ))}
        {fieldErrors?.targetType ? <p className="text-sm text-danger">! {fieldErrors.targetType}</p> : null}
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="flag-reason" className="text-sm font-medium">
          Reason <span className="text-muted">(required)</span>
        </label>
        <select
          id="flag-reason"
          name="reason"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={fieldErrors?.reason ? true : undefined}
          aria-describedby={fieldErrors?.reason ? "flag-reason-error" : undefined}
          className="min-h-10 border border-border bg-bg px-3 text-text aria-[invalid=true]:border-danger"
        >
          <option value="" disabled>
            Choose a reason
          </option>
          {FLAG_REASONS.map((r) => (
            <option key={r} value={r}>
              {FLAG_REASON_LABELS[r]}
            </option>
          ))}
        </select>
        {fieldErrors?.reason ? (
          <p id="flag-reason-error" className="text-sm text-danger">
            ! {fieldErrors.reason}
          </p>
        ) : null}
      </div>
      <Textarea
        id="flag-comment"
        name="comment"
        label="Details"
        required={reason === "other"}
        hint="Optional unless you choose Other. Do not include personal data."
        maxLength={FLAG_COMMENT_MAX_LENGTH}
        className="min-h-24"
        error={fieldErrors?.comment}
      />
      <p className="text-xs text-muted">
        Other users see only how many reports a job has, never who sent them. Reports from accounts with a longer, more
        accurate history count more.
      </p>
      <div>
        <Button type="submit" variant="primary" disabled={sending}>
          {sending ? "Sending…" : "Send report"}
        </Button>
      </div>
    </form>
  );
}
