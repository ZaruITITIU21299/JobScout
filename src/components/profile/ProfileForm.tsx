"use client";

import { useActionState } from "react";
import { updateProfile } from "@/app/(app)/profile/actions";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { Profile } from "@/lib/profile/queries";

export function ProfileForm({ profile }: { profile: Profile }) {
  const [state, formAction, saving] = useActionState(updateProfile, null);
  const fieldErrors = state?.error?.fieldErrors;

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <div aria-live="polite">
        {state?.data === null ? <Banner variant="success">Profile saved.</Banner> : null}
        {state?.error && !fieldErrors ? <Banner variant="danger">{state.error.message}</Banner> : null}
      </div>
      <Input
        id="displayName"
        name="displayName"
        label="Display name"
        maxLength={100}
        defaultValue={profile.displayName ?? ""}
        error={fieldErrors?.displayName}
      />
      <Input
        id="headline"
        name="headline"
        label="Headline"
        hint="For example: Final-year IT student"
        maxLength={200}
        defaultValue={profile.headline ?? ""}
        error={fieldErrors?.headline}
      />
      <Input
        id="location"
        name="location"
        label="Location"
        maxLength={100}
        defaultValue={profile.location ?? ""}
        error={fieldErrors?.location}
      />
      <Input
        id="desiredPosition"
        name="desiredPosition"
        label="Desired position"
        maxLength={100}
        defaultValue={profile.desiredPosition ?? ""}
        error={fieldErrors?.desiredPosition}
      />
      <div>
        <Button type="submit" variant="primary" disabled={saving}>
          {saving ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}
