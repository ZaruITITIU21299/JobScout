"use client";

import { useActionState } from "react";
import { resolveAnomalyEvent } from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/Button";
import { controlClasses } from "@/components/ui/fieldStyles";
import { MODERATION_REASON_MAX_LENGTH } from "@/lib/config";

export function ResolveEventForm({ eventId }: { eventId: string }) {
  const [state, formAction, saving] = useActionState(resolveAnomalyEvent, null);
  const errors = state?.error?.fieldErrors;
  const id = (name: string) => `${name}-${eventId}`;

  return (
    <form action={formAction} className="flex flex-col gap-2" noValidate>
      <input type="hidden" name="eventId" value={eventId} />
      <div className="flex flex-wrap gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={id("resolution")} className="text-xs text-muted">
            Outcome
          </label>
          <select id={id("resolution")} name="resolution" defaultValue="confirmed" className={`${controlClasses} min-h-9 py-1 text-sm`}>
            <option value="confirmed">Confirmed abuse: reject its flags</option>
            <option value="false_alarm">False alarm: release its flags, lift penalties</option>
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
            {saving ? "Saving…" : "Resolve"}
          </Button>
        </div>
      </div>
      <p aria-live="polite" className={`text-sm ${state?.error ? "text-danger" : "text-success"}`}>
        {state?.error ? (errors ? Object.values(errors).join(" ") : state.error.message) : (state?.data ?? "")}
      </p>
    </form>
  );
}
