"use client";

import { useActionState } from "react";
import { reopenFlag } from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/Button";
import { controlClasses } from "@/components/ui/fieldStyles";
import { MODERATION_REASON_MAX_LENGTH } from "@/lib/config";

/** Sends a reviewed flag back to the review queue, with a logged reason. */
export function ReopenFlagForm({ flagId, decisionId }: { flagId: string; decisionId: string }) {
  const [state, formAction, saving] = useActionState(reopenFlag, null);
  const inputId = `reopen-reason-${decisionId}`;

  return (
    <form action={formAction} className="flex flex-col gap-2" noValidate>
      <input type="hidden" name="flagId" value={flagId} />
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor={inputId} className="text-xs text-muted">
            Reopen for review: reason (required)
          </label>
          <input
            id={inputId}
            name="reason"
            maxLength={MODERATION_REASON_MAX_LENGTH}
            placeholder="For example: wrong decision, or test reset"
            aria-invalid={state?.error?.fieldErrors?.reason ? true : undefined}
            className={`${controlClasses} min-h-9 py-1 text-sm`}
          />
        </div>
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? "Reopening…" : "Reopen"}
        </Button>
      </div>
      <p aria-live="polite" className={`text-sm ${state?.error ? "text-danger" : "text-success"}`}>
        {state?.error
          ? state.error.fieldErrors
            ? Object.values(state.error.fieldErrors).join(" ")
            : state.error.message
          : (state?.data ?? "")}
      </p>
    </form>
  );
}
