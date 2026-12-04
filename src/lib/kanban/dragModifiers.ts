import type { Modifier } from "@dnd-kit/core";

const EDGE_INSET = 12;

/** Nudge the drag overlay inward so it stays visible without aggressive horizontal auto-scroll. */
export const keepDragOverlayInViewport: Modifier = ({ draggingNodeRect, transform, windowRect }) => {
  if (!draggingNodeRect || !windowRect) return transform;

  const left = draggingNodeRect.left + transform.x;
  const right = left + draggingNodeRect.width;
  let { x } = transform;
  const { y } = transform;

  if (right > windowRect.width - EDGE_INSET) {
    x -= right - (windowRect.width - EDGE_INSET);
  }
  if (left < windowRect.left + EDGE_INSET) {
    x += windowRect.left + EDGE_INSET - left;
  }

  return { x, y, scaleX: transform.scaleX, scaleY: transform.scaleY };
};