import {
  pointerWithin,
  rectIntersection,
  type ClientRect,
  type Collision,
  type CollisionDetection,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { isStage, type Columns } from "@/lib/kanban/board";
import type { Stage } from "@/lib/types";

function columnIsEmptyForActive(columns: Columns, stage: Stage, activeId: string | null): boolean {
  const list = columns[stage];
  if (list.length === 0) return true;
  return activeId !== null && list.length === 1 && list[0].id === activeId;
}

function splitHits(
  hits: Collision[],
  columns: Columns,
  activeId: string | null,
  pointerX: number | null,
  rects: Map<UniqueIdentifier, ClientRect>,
) {
  const stages = hits.filter((hit) => isStage(hit.id));
  const cards = hits.filter((hit) => !isStage(hit.id));
  const emptyStages = stages.filter((hit) => columnIsEmptyForActive(columns, hit.id as Stage, activeId));
  const filledStages = stages.filter((hit) => !columnIsEmptyForActive(columns, hit.id as Stage, activeId));

  const pickOneStage = (candidates: Collision[]): Collision[] => {
    if (candidates.length <= 1) return candidates;
    if (pointerX === null) return [candidates[0]];
    let best = candidates[0];
    let bestDist = Infinity;
    for (const hit of candidates) {
      const rect = rects.get(hit.id);
      if (!rect) continue;
      const center = rect.left + rect.width / 2;
      const dist = Math.abs(pointerX - center);
      if (dist < bestDist) {
        bestDist = dist;
        best = hit;
      }
    }
    return [best];
  };

  return {
    cards,
    emptyStages: pickOneStage(emptyStages),
    filledStages: pickOneStage(filledStages),
  };
}

/** Empty columns are easy drop targets; at most one stage wins so the pointer cannot flip columns every frame. */
export function createBoardCollisionDetection(
  getColumns: () => Columns,
  getActiveId: () => string | null,
): CollisionDetection {
  return (args) => {
    const columns = getColumns();
    const activeId = getActiveId();
    const pointerX = args.pointerCoordinates?.x ?? null;

    const pointerHits = pointerWithin(args);
    if (pointerHits.length > 0) {
      const { cards, emptyStages, filledStages } = splitHits(
        pointerHits,
        columns,
        activeId,
        pointerX,
        args.droppableRects,
      );
      if (emptyStages.length > 0) return emptyStages;
      if (cards.length > 0) return cards;
      if (filledStages.length > 0) return filledStages;
      return pointerHits;
    }

    const rectHits = rectIntersection(args);
    const { cards, emptyStages, filledStages } = splitHits(
      rectHits,
      columns,
      activeId,
      pointerX,
      args.droppableRects,
    );
    if (emptyStages.length > 0) return emptyStages;
    if (cards.length > 0) return cards;
    if (filledStages.length > 0) return filledStages;
    return rectHits;
  };
}