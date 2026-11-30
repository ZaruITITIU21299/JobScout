import { Suspense } from "react";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { BlacklistAddForm, BlacklistRowActions } from "@/components/admin/BlacklistForms";
import { Badge } from "@/components/ui/Badge";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Skeleton } from "@/components/ui/Skeleton";
import { listBlacklist } from "@/lib/admin/queries";
import { requireAdmin } from "@/lib/auth";
import { formatTimestamp } from "@/lib/dates";

const TYPE_LABELS = { company: "Company", job_posting: "Job posting", domain: "Domain" } as const;

export default function BlacklistPage() {
  return (
    <Suspense fallback={<Skeleton label="Loading blacklist" className="h-96" />}>
      <Blacklist />
    </Suspense>
  );
}

async function Blacklist() {
  await requireAdmin();
  const entries = await listBlacklist();

  return (
    <>
      <PageHeader
        label="ADMIN.BLACKLIST"
        title="Blacklist"
        description="Blacklisted companies, job postings and domains appear as evidence in scam warnings (UC-11, FR-4.7)."
      />
      <AdminTabs current="/admin/blacklist" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <Panel label="BLACKLIST.ACTIVE" title={`Active entries (${entries.length})`}>
          {entries.length === 0 ? (
            <p className="text-sm text-muted">The blacklist is empty.</p>
          ) : (
            <ul className="flex flex-col">
              {entries.map((entry) => (
                <li key={entry.id} className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0 first:pt-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{TYPE_LABELS[entry.entryType]}</Badge>
                    <span className="font-semibold break-all">{entry.label}</span>
                    <span className="text-sm text-muted">added {formatTimestamp(entry.createdAt)}</span>
                  </div>
                  <BlacklistRowActions id={entry.id} reason={entry.reason} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel label="BLACKLIST.ADD" title="Add entry">
          <p className="mb-4 text-sm text-muted">Single job postings are blacklisted from the review queue.</p>
          <BlacklistAddForm />
        </Panel>
      </div>
    </>
  );
}
