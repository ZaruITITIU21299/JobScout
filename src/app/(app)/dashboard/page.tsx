import Link from "next/link";
import { Suspense } from "react";
import { BarList } from "@/components/dashboard/BarList";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Skeleton } from "@/components/ui/Skeleton";
import { requireUser } from "@/lib/auth";
import { DASHBOARD_TOP_MISSING_SKILLS, DASHBOARD_WEEKS, STAGE_LABELS } from "@/lib/config";
import { getDashboardData } from "@/lib/dashboard/queries";
import { countByStage, countByWeek, topMissingSkills } from "@/lib/dashboard/stats";
import { formatIsoDate } from "@/lib/dates";

export default function DashboardPage() {
  return (
    <>
      <PageHeader label="PIPELINE.STATS" title="Statistics" description="A summary of your job search." />
      <Suspense fallback={<Skeleton label="Loading statistics" className="h-96" />}>
        <DashboardContent />
      </Suspense>
    </>
  );
}

async function DashboardContent() {
  await requireUser();
  const { cards, warningCount, gapAnalyses } = await getDashboardData();

  if (cards.length === 0) {
    return (
      <EmptyState
        title="Nothing to show yet"
        description="The dashboard fills in once you add jobs to your board."
        action={
          <Link href="/jobs/new" className={buttonClasses("primary", "sm")}>
            Add job
          </Link>
        }
      />
    );
  }

  const funnel = countByStage(cards);
  const weeks = countByWeek(
    cards.map((c) => c.appliedAt),
    DASHBOARD_WEEKS,
    new Date(),
  );
  const missingSkills = topMissingSkills(gapAnalyses, DASHBOARD_TOP_MISSING_SKILLS);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel label="WIDGET.01" title="Pipeline funnel">
        <BarList
          caption="Number of jobs in each stage"
          items={funnel.map((s) => ({ label: STAGE_LABELS[s.stage], value: s.count }))}
        />
      </Panel>

      <Panel label="WIDGET.02" title="Applications over time">
        <BarList
          caption={`Jobs per week by application date, last ${DASHBOARD_WEEKS} weeks`}
          items={weeks.map((w) => ({ label: `Wk ${formatIsoDate(w.weekStart).slice(0, 6)}`, value: w.count }))}
        />
        <p className="mt-2 text-xs text-muted">Weeks start on Monday, grouped by application date.</p>
      </Panel>

      <Panel label="WIDGET.03" title="Top missing skills">
        {missingSkills.length === 0 ? (
          <EmptyState
            title="No gaps yet"
            description="This fills in after you run a skill-gap analysis on a job card."
          />
        ) : (
          <>
            <BarList
              caption="Number of jobs where each skill is missing from your CV"
              items={missingSkills.map((s) => ({ label: s.name, value: s.count }))}
            />
            <p className="mt-2 text-xs text-muted">
              Uses the newest skill-gap analysis of each job. Based on AI-extracted skills.
            </p>
          </>
        )}
      </Panel>

      <Panel label="WIDGET.04" title="Scam warnings">
        <p className="font-display text-5xl font-bold">{warningCount}</p>
        <p className="text-sm text-muted">
          {warningCount === 1 ? "job on your board shows" : "jobs on your board show"} signs of a possible scam or a
          misleading post, based on the newest automated check of each job.
        </p>
      </Panel>
    </div>
  );
}
