import { extractCvSkills } from "@/app/(app)/cvs/actions";
import { AiBadge } from "@/components/ai/AiBadge";
import { AutoRefresh } from "@/components/ai/AutoRefresh";
import { ServerActionButton } from "@/components/ai/ServerActionButton";
import { SkillList } from "@/components/ai/SkillList";
import { extractionErrorMessage } from "@/lib/ai/messages";
import type { ResumeVersion } from "@/lib/types";

/** AI skill status of one CV version (FR-3.7): no consent, not extracted, extracting, failed + retry, or the skills. */
export function CvSkillsCell({ version }: { version: ResumeVersion }) {
  const { extraction } = version;
  const extract = (label: string) => (
    <ServerActionButton label={label} pendingLabel="Starting..." action={extractCvSkills.bind(null, version.id)} />
  );

  if (!version.llmConsent) {
    return <span className="text-muted">No AI consent</span>;
  }
  if (extraction.status === "not_requested") return extract("Extract skills");
  if (extraction.status === "pending") {
    return (
      <span aria-live="polite" className="text-info">
        <AutoRefresh />
        Extracting...
      </span>
    );
  }
  if (extraction.status === "failed") {
    return (
      <div className="flex flex-col gap-2">
        <span className="text-caution">
          <span aria-hidden="true">! </span>
          {extractionErrorMessage(extraction.errorCode)}
        </span>
        {extract("Try again")}
      </div>
    );
  }

  return (
    <details>
      <summary className="cursor-pointer text-accent underline underline-offset-4">
        {extraction.skills.length} skill{extraction.skills.length === 1 ? "" : "s"}
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        <AiBadge />
        <SkillList skills={extraction.skills} />
        {extraction.outdated ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-caution">This result used the earlier cv-skills.v1 prompt. Update it for canonical CV skill names.</p>
            {extract("Update analysis")}
          </div>
        ) : null}
        {extraction.truncated ? (
          <p className="text-xs text-caution">This CV was long, so only its first part was analyzed.</p>
        ) : null}
        <p className="text-xs text-muted">
          Model {extraction.model}, prompt {extraction.promptVersion}.
        </p>
      </div>
    </details>
  );
}
