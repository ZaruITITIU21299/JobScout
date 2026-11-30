"use client";

import { useActionState } from "react";
import { decideFlag } from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/Button";
import { controlClasses } from "@/components/ui/fieldStyles";
import { MODERATION_REASON_MAX_LENGTH } from "@/lib/config";

type FlagDecisionFormProps = { flagId: string; heldBack: boolean; rejected: boolean };

/** One admin decision on one flag (FR-5.8): state action plus accuracy assessment, with a reason. */
export function FlagDecisionForm({ flagId, heldBack, rejected }: FlagDecisionFormProps) {
  const [state, formAction, saving] = useActionState(decideFlag, null);
  const errors = state?.error?.fieldErrors;
  const id = (name: string) => `${name}-${flagId}`;

  return (
    <form action={formAction} className="flex flex-col gap-2" noValidate>
      <input type="hidden" name="flagId" value={flagId} />
      <div className="flex flex-wrap gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={id("action")} className="text-xs text-muted">
            Action
          </label>
          <select id={id("action")} name="action" defaultValue={heldBack ? "release" : "none"} className={`${controlClasses} min-h-9 py-1 text-sm`}>
            {heldBack ? <option value="release">Release (count it)</option> : null}
            {!rejected ? <option value="reject">Reject (never count)</option> : null}
            <option value="none">No change</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={id("accuracy")} className="text-xs text-muted">
            Report was
          </label>
          <select id={id("accuracy")} name="accuracy" defaultValue="unknown" className={`${controlClasses} min-h-9 py-1 text-sm`}>
            <option value="unknown">Not assessed</option>
            <option value="correct">Correct</option>
            <option value="incorrect">Incorrect</option>
          </select>
        </div>
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor={id("reason")} className="text-xs text-muted">
            Reason (required)
          </label>
          <input
            id={id("reason")}
            name="reason"
            maxLength={MODERATION_REASON_MAX_LENGTH}
            aria-invalid={errors?.reason ? true : undefined}
            className={`${controlClasses} min-h-9 py-1 text-sm`}
          />
        </div>
        <div className="flex items-end">
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
      <p aria-live="polite" className={`text-sm ${state?.error ? "text-danger" : "text-success"}`}>
        {state?.error ? (errors ? Object.values(errors).join(" ") : state.error.message) : (state?.data ?? "")}
      </p>
    </form>
  );
}
