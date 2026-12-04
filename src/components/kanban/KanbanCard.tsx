"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { KanbanCardFooter, KanbanCardHeader } from "@/components/kanban/KanbanCardBody";
import type { JobCard, Stage } from "@/lib/types";

const gripClass =
  "flex min-h-10 min-w-8 items-center justify-center border border-border font-mono text-muted";

type KanbanCardProps = {
  card: JobCard;
  onMoveTo: (cardId: string, stage: Stage) => void;
  disabled: boolean;
};

export function KanbanCard({ card, onMoveTo, disabled }: KanbanCardProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
  });

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: isDragging ? undefined : CSS.Transform.toString(transform),
        transition: isDragging ? undefined : transition,
      }}
      className={`flex flex-col gap-2 border border-border bg-surface-raised p-3 ${
        isDragging ? "border-dashed border-accent opacity-40" : "hover:border-accent-dim"
      }`}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Drag ${card.position} at ${card.companyName}`}
          className={`${gripClass} cursor-grab touch-none hover:text-accent active:cursor-grabbing`}
        >
          <span aria-hidden="true">⋮⋮</span>
        </button>
        <KanbanCardHeader card={card} />
      </div>
      <KanbanCardFooter card={card} onMoveTo={onMoveTo} disabled={disabled} />
    </li>
  );
}

type KanbanDragOverlayCardProps = { card: JobCard };

/** Floating preview while dragging; follows the pointer with a viewport clamp modifier. */
export function KanbanDragOverlayCard({ card }: KanbanDragOverlayCardProps) {
  return (
    <div className="flex w-70 shrink-0 cursor-grabbing flex-col gap-2 border border-accent bg-surface-raised p-3 shadow-lg ring-1 ring-accent sm:w-75 lg:w-80">
      <div className="flex items-start gap-2">
        <div className={gripClass} aria-hidden="true">
          ⋮⋮
        </div>
        <KanbanCardHeader card={card} linkable={false} />
      </div>
      <KanbanCardFooter card={card} />
    </div>
  );
}