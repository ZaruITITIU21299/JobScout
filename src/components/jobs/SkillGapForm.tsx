"use client";

import { useActionState } from "react";
import { runSkillGap } from "@/app/(app)/jobs/actions";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { FieldShell } from "@/components/ui/FieldShell";
import { controlClasses, describedBy } from "@/components/ui/fieldStyles";
import type { CvVersionOption } from "@/lib/skills/queries";

type SkillGapFormProps = {
  cardId: string;
  options: CvVersionOption[];
  /** Best-ranked CV version for this JD, preselected when it is ready. */
  preferredId: string | null;
};

export function SkillGapForm({ cardId, options, preferredId }: SkillGapFormProps) {
  const [state, formAction, pending] = useActionState(runSkillGap, null);
  const error = state?.error?.fieldErrors?.versionId;
  const firstReady = options.find((o) => o.ready && o.id === preferredId) ?? options.find((o) => o.ready);

  return (
    <form action={formAction} className="flex flex-col gap-3" noValidate>
      <input type="hidden" name="cardId" value={cardId} />
      <div aria-live="polite">
        {state?.error && !state.error.fieldErrors ? <Banner variant="danger">{state.error.message}</Banner> : null}
      </div>
      <FieldShell
        id="versionId"
        label="CV version"
        hint="Only versions with extracted skills can be compared."
        error={error}
        required
      >
        <select
          id="versionId"
          name="versionId"
          defaultValue={firstReady?.id ?? ""}
          className={controlClasses}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy("versionId", "hint", error)}
        >
          {firstReady ? null : <option value="">No CV version is ready</option>}
          {options.map((option) => (
            <option key={option.id} value={option.id} disabled={!option.ready}>
              {option.ready ? option.label : `${option.label}: ${option.reason}`}
            </option>
          ))}
        </select>
      </FieldShell>
      <div>
        <Button type="submit" variant="primary" size="sm" disabled={pending || !firstReady}>
          {pending ? "Comparing..." : "Run skill-gap analysis"}
        </Button>
      </div>
    </form>
  );
}
