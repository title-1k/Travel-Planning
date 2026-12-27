import { describe, expect, it } from 'vitest';
import {
  computeDragAutoScrollDelta,
  getDragAutoScrollThresholds,
} from '../dragAutoScroll';

describe('dragAutoScroll', () => {
  it('clamps adaptive top and bottom thresholds for sticky header and dock', () => {
    expect(getDragAutoScrollThresholds(400)).toEqual({ topEdge: 88, bottomEdge: 108 });
    expect(getDragAutoScrollThresholds(1200)).toEqual({ topEdge: 128, bottomEdge: 148 });
  });

  it('returns 0 inside the safe middle band of the viewport', () => {
    expect(computeDragAutoScrollDelta(400, 800, 16.67)).toBe(0);
  });

  it('scrolls upward above topEdge and downward below bottomEdge, accelerating near/past edges', () => {
    const gentleUp = computeDragAutoScrollDelta(100, 800, 16.67);
    const fastUp = computeDragAutoScrollDelta(-40, 800, 16.67);
    expect(gentleUp).toBeLessThan(0);
    expect(fastUp).toBeLessThan(gentleUp);

    const gentleDown = computeDragAutoScrollDelta(660, 800, 16.67);
    const fastDown = computeDragAutoScrollDelta(860, 800, 16.67);
    expect(gentleDown).toBeGreaterThan(0);
    expect(fastDown).toBeGreaterThan(gentleDown);
  });

  it('caps speed smoothly when pointer drags far past viewport or after long frame gaps', () => {
    const atEdge = computeDragAutoScrollDelta(-10, 800, 100);
    const farPast = computeDragAutoScrollDelta(-500, 800, 100);
    expect(farPast).toBe(atEdge);
  });
});
