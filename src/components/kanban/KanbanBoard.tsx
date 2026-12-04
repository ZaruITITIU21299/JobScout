"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import { moveJobCard } from "@/app/(app)/jobs/actions";
import { KanbanDragOverlayCard } from "@/components/kanban/KanbanCard";
import { KanbanColumn } from "@/components/kanban/KanbanColumn";
import { createBoardCollisionDetection } from "@/lib/kanban/collision";
import { keepDragOverlayInViewport } from "@/lib/kanban/dragModifiers";
import { STAGE_LABELS, STAGES } from "@/lib/config";
import { findCard, groupByStage, isStage, moveCard, type Columns } from "@/lib/kanban/board";
import type { JobCard, Stage } from "@/lib/types";

type KanbanBoardProps = {
  initialCards: JobCard[];
  /** When set, only these cards are shown (search); drag state still keeps every card. */
  visibleCardIds?: Set<string> | null;
  filtering?: boolean;
};

/** Resolves a drop target (a column id or a card id) to a stage and index. */
function resolveTarget(
  columns: Columns,
  overId: UniqueIdentifier,
  activeCardId?: string,
): { stage: Stage; index: number } | null {
  if (isStage(overId)) {
    const stage = overId;
    const list = columns[stage];
    if (activeCardId) {
      const index = list.findIndex((card) => card.id === activeCardId);
      if (index !== -1) return { stage, index };
    }
    return { stage, index: list.length };
  }
  const onCard = findCard(columns, String(overId));
  if (!onCard) return null;
  return { stage: onCard.stage, index: onCard.index };
}

function visibleInColumn(cards: JobCard[], visibleCardIds: Set<string> | null | undefined): JobCard[] {
  if (!visibleCardIds) return cards;
  return cards.filter((card) => visibleCardIds.has(card.id));
}

export function KanbanBoard({ initialCards, visibleCardIds = null, filtering = false }: KanbanBoardProps) {
  const [columns, setColumns] = useState<Columns>(() => groupByStage(initialCards));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [saving, startSaving] = useTransition();
  // Board state before the current drag, used to roll back if saving fails.
  const snapshot = useRef<Columns | null>(null);
  const latestOver = useRef<UniqueIdentifier | null>(null);
  const collisionDetection = useMemo(
    () => createBoardCollisionDetection(() => columns, () => activeId),
    [columns, activeId],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function cardLabel(id: UniqueIdentifier) {
    const found = findCard(columns, String(id));
    const card = found ? columns[found.stage][found.index] : undefined;
    return card ? `${card.position} at ${card.companyName}` : "card";
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${cardLabel(active.id)}.`,
    onDragOver: ({ active, over }) => {
      const target = over ? resolveTarget(columns, over.id) : null;
      return target ? `${cardLabel(active.id)} is over ${STAGE_LABELS[target.stage]}.` : undefined;
    },
    onDragEnd: ({ active, over }) => {
      const target = over ? resolveTarget(columns, over.id) : null;
      return target ? `Dropped ${cardLabel(active.id)} in ${STAGE_LABELS[target.stage]}.` : "Dropped.";
    },
    onDragCancel: ({ active }) => `Cancelled. ${cardLabel(active.id)} returned to its place.`,
  };

  function persist(cardId: string, stage: Stage, index: number, rollback: Columns) {
    startSaving(async () => {
      const result = await moveJobCard(cardId, stage, index);
      if (result.error) {
        setColumns(rollback);
        setStatus(`Could not save the move: ${result.error.message} The card was put back.`);
      } else {
        setStatus(`Saved: moved to ${STAGE_LABELS[stage]}.`);
      }
    });
  }

  function handleDragStart({ active }: { active: { id: UniqueIdentifier } }) {
    const id = String(active.id);
    setActiveId(id);
    snapshot.current = columns;
    latestOver.current = null;
    setStatus("");
  }

  // Moving between columns while dragging, so the card previews in its new column.
  function handleDragOver({ active, over }: DragOverEvent) {
    if (!over) {
      latestOver.current = null;
      return;
    }
    latestOver.current = over.id;
    const cardId = String(active.id);
    setColumns((prev) => {
      const from = findCard(prev, cardId);
      const to = resolveTarget(prev, over.id, cardId);
      if (!from || !to) return prev;
      if (from.stage === to.stage && from.index === to.index) return prev;
      return moveCard(prev, cardId, to.stage, to.index);
    });
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    setActiveId(null);
    const before = snapshot.current;
    snapshot.current = null;
    if (!over || !before) {
      if (before) setColumns(before);
      return;
    }

    const cardId = String(active.id);
    const dropId = over?.id ?? latestOver.current;
    latestOver.current = null;
    const from = findCard(columns, cardId);
    const to = dropId ? resolveTarget(columns, dropId, cardId) : null;
    if (!from || !to) return;

    const next = from.stage === to.stage ? moveCard(columns, cardId, to.stage, to.index) : columns;
    setColumns(next);

    const original = findCard(before, cardId);
    const final = findCard(next, cardId);
    if (!final || (original && original.stage === final.stage && original.index === final.index)) return;
    persist(cardId, final.stage, final.index, before);
  }

  function handleDragCancel() {
    setActiveId(null);
    if (snapshot.current) setColumns(snapshot.current);
    snapshot.current = null;
    latestOver.current = null;
  }

  const activeCard = useCallback((): JobCard | null => {
    if (!activeId) return null;
    const found = findCard(columns, activeId);
    return found ? columns[found.stage][found.index] : null;
  }, [activeId, columns]);

  // Non-drag alternative: the "Move to stage" select puts the card at the end of the chosen column.
  function handleMoveTo(cardId: string, stage: Stage) {
    const before = columns;
    const index = columns[stage].length;
    setColumns(moveCard(columns, cardId, stage, index));
    persist(cardId, stage, index, before);
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="sr-only">
        To move a card with the keyboard, use its stage menu, or focus its drag handle, press Space, use the
        arrow keys, and press Space again to drop.
      </p>
      <div role="status" aria-live="polite" className="min-h-6 text-sm text-muted">
        {saving ? "Saving…" : status}
      </div>
      <DndContext
        id="job-board"
        sensors={sensors}
        collisionDetection={collisionDetection}
        modifiers={[keepDragOverlayInViewport]}
        autoScroll={false}
        accessibility={{ announcements }}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <div className="flex w-full min-w-0 snap-x gap-3 overflow-x-auto overscroll-x-contain pb-3">
          {STAGES.map((stage) => (
            <KanbanColumn
              key={stage}
              stage={stage}
              cards={visibleInColumn(columns[stage], visibleCardIds)}
              onMoveTo={handleMoveTo}
              disabled={saving}
              filtering={filtering}
            />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {(() => {
            const dragging = activeCard();
            return dragging ? <KanbanDragOverlayCard card={dragging} /> : null;
          })()}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
