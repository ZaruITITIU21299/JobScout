"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { KanbanCard } from "@/components/kanban/KanbanCard";
import { STAGE_LABELS } from "@/lib/config";
import type { JobCard, Stage } from "@/lib/types";

type KanbanColumnProps = {
  stage: Stage;
  cards: JobCard[];
  onMoveTo: (cardId: string, stage: Stage) => void;
  disabled: boolean;
  filtering?: boolean;
};

export function KanbanColumn({ stage, cards, onMoveTo, disabled, filtering = false }: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const headingId = `column-${stage}`;

  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      className={`flex min-h-80 w-70 shrink-0 snap-start flex-col border bg-surface sm:w-75 lg:w-80 xl:flex-1 ${
        isOver ? "border-accent ring-1 ring-accent" : "border-border"
      }`}
    >
      <header className="flex items-center justify-between border-b border-border px-3 py-2">
        <h2 id={headingId} className="font-display text-lg font-semibold uppercase tracking-wider">
          {STAGE_LABELS[stage]}
        </h2>
        <span className="font-mono text-xs text-muted">
          {cards.length}
          <span className="sr-only"> cards</span>
        </span>
      </header>
      <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
        <ul className="flex min-h-56 flex-1 flex-col gap-2 p-2">
          {cards.map((card) => (
            <KanbanCard key={card.id} card={card} onMoveTo={onMoveTo} disabled={disabled} />
          ))}
          {cards.length === 0 ? (
            <li
              aria-hidden="true"
              className="flex min-h-48 flex-1 items-center justify-center border border-dashed border-border px-3 py-8 text-center text-sm text-muted"
            >
              {filtering ? "No matches in this stage." : "No cards. Drop one here."}
            </li>
          ) : null}
        </ul>
      </SortableContext>
    </section>
  );
}
