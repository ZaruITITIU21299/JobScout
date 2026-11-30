"use client";

import { useActionState, useState } from "react";
import { addBlacklistEntry, removeBlacklistEntry, updateBlacklistEntry } from "@/app/(app)/admin/actions";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { controlClasses } from "@/components/ui/fieldStyles";
import { Input } from "@/components/ui/Input";
import { BLACKLIST_REASON_MAX_LENGTH } from "@/lib/config";

export function BlacklistAddForm() {
  const [state, formAction, saving] = useActionState(addBlacklistEntry, null);
  const [entryType, setEntryType] = useState<"domain" | "company">("domain");
  const errors = state?.error?.fieldErrors;

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <div aria-live="polite">
        {state?.data ? <Banner variant="success">{state.data}</Banner> : null}
        {state?.error && !errors ? <Banner variant="danger">{state.error.message}</Banner> : null}
      </div>
      <fieldset className="flex flex-wrap gap-4">
        <legend className="mb-1 text-sm font-medium">Type</legend>
        {(["domain", "company"] as const).map((t) => (
          <label key={t} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="entryType"
              value={t}
              checked={entryType === t}
              onChange={() => setEntryType(t)}
              className="accent-accent"
            />
            {t === "domain" ? "Website domain" : "Company"}
          </label>
        ))}
      </fieldset>
      {entryType === "domain" ? (
        <Input id="bl-domain" name="domain" label="Domain" required hint="For example: fake-jobs.example. Subdomains are covered too." error={errors?.domain} />
      ) : (
        <Input
          id="bl-company"
          name="companyName"
          label="Company name"
          required
          maxLength={200}
          hint="Matched ignoring case and extra spaces, like company names on job cards."
          error={errors?.companyName}
        />
      )}
      <Input
        id="bl-reason"
        name="reason"
        label="Reason"
        required
        maxLength={BLACKLIST_REASON_MAX_LENGTH}
        hint="Shown to users as warning evidence."
        error={errors?.reason}
      />
      <div>
        <Button type="submit" variant="primary" disabled={saving}>
          {saving ? "Adding…" : "Add to blacklist"}
        </Button>
      </div>
    </form>
  );
}

/** Blacklists one job posting from the review queue. */
export function BlacklistPostingForm({ jobPostingId }: { jobPostingId: string }) {
  const [state, formAction, saving] = useActionState(addBlacklistEntry, null);
  const id = `bl-posting-${jobPostingId}`;

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2" noValidate>
      <input type="hidden" name="entryType" value="job_posting" />
      <input type="hidden" name="jobPostingId" value={jobPostingId} />
      <div className="flex min-w-48 flex-1 flex-col gap-1">
        <label htmlFor={id} className="text-xs text-muted">
          Blacklist this posting: reason (shown to users)
        </label>
        <input id={id} name="reason" maxLength={BLACKLIST_REASON_MAX_LENGTH} className={`${controlClasses} min-h-9 py-1 text-sm`} />
      </div>
      <Button type="submit" size="sm" variant="danger" disabled={saving}>
        {saving ? "Adding…" : "Blacklist"}
      </Button>
      <p aria-live="polite" className={`w-full text-sm ${state?.error ? "text-danger" : "text-success"}`}>
        {state?.error ? (state.error.fieldErrors ? Object.values(state.error.fieldErrors).join(" ") : state.error.message) : (state?.data ?? "")}
      </p>
    </form>
  );
}

export function BlacklistRowActions({ id, reason }: { id: string; reason: string }) {
  const [state, formAction, saving] = useActionState(updateBlacklistEntry, null);
  const inputId = `bl-reason-${id}`;

  return (
    <div className="flex flex-col gap-2">
      <form action={formAction} className="flex flex-wrap items-end gap-2" noValidate>
        <input type="hidden" name="id" value={id} />
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor={inputId} className="sr-only">
            Reason
          </label>
          <input
            id={inputId}
            name="reason"
            defaultValue={reason}
            maxLength={BLACKLIST_REASON_MAX_LENGTH}
            className={`${controlClasses} min-h-9 py-1 text-sm`}
          />
        </div>
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? "Saving…" : "Save reason"}
        </Button>
      </form>
      <p aria-live="polite" className={`text-sm ${state?.error ? "text-danger" : "text-success"}`}>
        {state?.error ? (state.error.fieldErrors ? Object.values(state.error.fieldErrors).join(" ") : state.error.message) : (state?.data ?? "")}
      </p>
      <ConfirmButton
        label="Remove"
        confirmLabel="Remove entry"
        description="Remove this entry? Affected jobs are re-checked."
        onConfirm={() => removeBlacklistEntry(id)}
      />
    </div>
  );
}
