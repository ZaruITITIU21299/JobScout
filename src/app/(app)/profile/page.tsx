import { Suspense } from "react";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { TrustBreakdown } from "@/components/profile/TrustBreakdown";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Skeleton } from "@/components/ui/Skeleton";
import { requireUser } from "@/lib/auth";
import { getProfile } from "@/lib/profile/queries";

export default function ProfilePage() {
  return (
    <>
      <PageHeader
        label="USER.PROFILE"
        title="Profile"
        description="Your public-facing details and how your Trust Score is calculated."
      />
      <Suspense fallback={<Skeleton label="Loading profile" className="h-96" />}>
        <ProfileContent />
      </Suspense>
    </>
  );
}

async function ProfileContent() {
  const user = await requireUser();
  const { profile, trust, emailVerified } = await getProfile(user.id);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <Panel label="PROFILE.DETAILS" title="Details">
        <p className="mb-4 text-sm text-muted">
          {user.email ?? "Your account"}: email {emailVerified ? "verified" : "not verified"}. Profile details are visible
          only to you; filling them in raises your Trust Score.
        </p>
        <ProfileForm profile={profile} />
      </Panel>
      <TrustBreakdown trust={trust} />
    </div>
  );
}
