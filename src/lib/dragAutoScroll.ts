export interface DragAutoScrollThresholds {
  topEdge: number;
  bottomEdge: number;
}

export function getDragAutoScrollThresholds(
  viewportHeight: number
): DragAutoScrollThresholds {
  const safeVh = Math.max(0, viewportHeight);
  // Larger edge zones account for the sticky top header & bottom floating dock
  const topEdge = Math.min(128, Math.max(88, safeVh * 0.16));
  const bottomEdge = Math.min(148, Math.max(108, safeVh * 0.2));
  return { topEdge, bottomEdge };
}

export function computeDragAutoScrollDelta(
  pointerY: number,
  viewportHeight: number,
  deltaMs: number
): number {
  const clampedDt = Math.min(48, Math.max(8, deltaMs));
  const frameScale = clampedDt / 16.67;
  const { topEdge, bottomEdge } = getDragAutoScrollThresholds(viewportHeight);

  if (pointerY < topEdge) {
    const intensity = Math.min(1, (topEdge - pointerY) / topEdge);
    const speed = (3 + intensity * intensity * 19) * frameScale;
    return -Math.max(1, Math.round(speed));
  }

  if (pointerY > viewportHeight - bottomEdge) {
    const intensity = Math.min(
      1,
      (pointerY - (viewportHeight - bottomEdge)) / bottomEdge
    );
    const speed = (3 + intensity * intensity * 19) * frameScale;
    return Math.max(1, Math.round(speed));
  }

  return 0;
}
