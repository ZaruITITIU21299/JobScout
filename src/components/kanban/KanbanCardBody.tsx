import Link from "next/link";
import { STAGE_LABELS, STAGES } from "@/lib/config";
import { formatIsoDate } from "@/lib/dates";
import type { JobCard, ScamWarning, Stage } from "@/lib/types";

function ScamWarningBadge({ warning }: { warning: ScamWarning }) {
  const [strongest, ...others] = warning.labels;
  const fallback = warning.verdict === "scam" ? "Possible scam" : "May be misleading";
  return (
    <p
      title={warning.labels.join(", ") || undefined}
      className={`mt-1 inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-xs uppercase tracking-wider ${
        warning.verdict === "scam" ? "border-danger text-danger" : "border-caution text-caution"
      }`}
    >
      <span aria-hidden="true">!</span>
      {strongest ?? fallback}
      {others.length > 0 ? (
        <>
          <span aria-hidden="true"> +{others.length}</span>
          <span className="sr-only">, also: {others.join(", ")}</span>
        </>
      ) : null}
    </p>
  );
}

type HeaderProps = { card: JobCard; linkable?: boolean };

export function KanbanCardHeader({ card, linkable = true }: HeaderProps) {
  return (
    <div className="min-w-0 flex-1">
      {linkable ? (
        <Link
          href={`/jobs/${card.id}`}
          className="block font-semibold leading-snug text-text underline-offset-4 hover:text-accent hover:underline"
        >
          {card.position}
        </Link>
      ) : (
        <p className="font-semibold leading-snug text-text">{card.position}</p>
      )}
      <p className="text-xs leading-snug break-words text-accent">{card.companyName}</p>
      {card.warning ? <ScamWarningBadge warning={card.warning} /> : null}
      {card.communityWarning ? (
        <p className="mt-1 inline-flex items-center gap-1 border border-caution px-1.5 py-0.5 font-mono text-xs uppercase tracking-wider text-caution">
          <span aria-hidden="true">!</span>
          Reported by users
        </p>
      ) : null}
    </div>
  );
}

type FooterProps = {
  card: JobCard;
  onMoveTo?: (cardId: string, stage: Stage) => void;
  disabled?: boolean;
};

export function KanbanCardFooter({ card, onMoveTo, disabled = false }: FooterProps) {
  const selectId = `move-${card.id}`;

  if (onMoveTo) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-xs text-muted">
          <span className="sr-only">Applied </span>
          {formatIsoDate(card.appliedAt)}
        </p>
        <div className="flex items-center gap-1">
          <label htmlFor={selectId} className="sr-only">
            Move {card.position} to stage
          </label>
          <select
            id={selectId}
            value={card.stage}
            disabled={disabled}
            onChange={(e) => {
              const stage = STAGES.find((s) => s === e.target.value);
              if (stage && stage !== card.stage) onMoveTo(card.id, stage);
            }}
            className="min-h-9 border border-border bg-bg px-2 text-sm text-text"
          >
            {STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {STAGE_LABELS[stage]}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  }

  return (
    <p className="font-mono text-xs text-muted">
      <span className="sr-only">Applied </span>
      {formatIsoDate(card.appliedAt)}
    </p>
  );
}