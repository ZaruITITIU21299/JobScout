import Link from "next/link";
import { SkillGapForm } from "@/components/jobs/SkillGapForm";
import { EmptyState } from "@/components/ui/EmptyState";
import { Panel } from "@/components/ui/Panel";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { formatTimestamp } from "@/lib/dates";
import { getLatestSkillGap, listCvVersionOptions, type SkillGapView } from "@/lib/skills/queries";
import { MATCHER_VERSION } from "@/lib/skills/skillGap";

/** Skill-gap analysis between a chosen CV version and this job (FR-3.3, FR-3.4, UC-07). */
export async function SkillGapPanel({ cardId }: { cardId: string }) {
  const [options, latest] = await Promise.all([listCvVersionOptions(), getLatestSkillGap(cardId)]);

  return (
    <Panel label="AI.GAP" title="Skill gap">
      <div className="flex flex-col gap-6">
        {options.length === 0 ? (
          <EmptyState
            title="No CV yet"
            description="Upload a CV with AI consent to compare it with this job."
            action={
              <Link href="/cvs" className={buttonClasses("primary", "sm")}>
                Go to CVs
              </Link>
            }
          />
        ) : (
          <SkillGapForm cardId={cardId} options={options} />
        )}
        {latest ? <SkillGapResult result={latest} /> : null}
      </div>
    </Panel>
  );
}

function SkillGapResult({ result }: { result: SkillGapView }) {
  const total = result.matched.length + result.missing.length;
  return (
    <section aria-labelledby="gap-result-title" className="flex flex-col gap-4 border-t border-border pt-4">
      <div>
        <h3 id="gap-result-title" className="font-display text-lg font-semibold uppercase tracking-wide">
          {result.matched.length} of {total} skills matched
        </h3>
        <p className="text-sm text-muted">
          Compared with {result.cvLabel} on {formatTimestamp(result.createdAt)}. Based on AI-extracted skills; matching
          rules {result.matcherVersion}.
          {result.matcherVersion !== MATCHER_VERSION
            ? " Matching has improved since then; run the analysis again for an updated result."
            : ""}
        </p>
      </div>

      <GapList
        title="Missing"
        empty="Your CV covers every listed skill."
        items={result.missing.map((s) => ({ key: s.name, text: s.name, note: s.required ? "required" : "nice to have" }))}
        marker="✕"
        markerClass="text-danger"
      />
      <GapList
        title="Matched"
        empty="No skills matched."
        items={result.matched.map((s) => ({
          key: s.name,
          text: s.via
            ? `${s.name} (covered by your ${s.via.join(", ")})`
            : s.cvName === s.name
              ? s.name
              : `${s.name} (your CV: ${s.cvName})`,
          note: s.required ? "required" : "nice to have",
        }))}
        marker="✓"
        markerClass="text-success"
      />
      {result.extra.length > 0 ? (
        <GapList
          title="Also in your CV"
          empty=""
          items={result.extra.map((s) => ({ key: s.name, text: s.name, note: null }))}
          marker="·"
          markerClass="text-muted"
        />
      ) : null}
    </section>
  );
}

type GapListProps = {
  title: string;
  empty: string;
  items: { key: string; text: string; note: string | null }[];
  marker: string;
  markerClass: string;
};

function GapList({ title, empty, items, marker, markerClass }: GapListProps) {
  return (
    <div>
      <h4 className="hud-label mb-2">
        {title} ({items.length})
      </h4>
      {items.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {items.map((item) => (
            <li key={item.key} className="flex gap-2">
              <span aria-hidden="true" className={`font-mono ${markerClass}`}>
                {marker}
              </span>
              <span>
                {item.text}
                {item.note ? <span className="text-muted"> ({item.note})</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
