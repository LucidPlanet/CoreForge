import { describe, expect, it } from 'vitest';
import {
  evaluateNavigationRepeat,
  pickTopmostLayer,
  resolveDirectionFromInput,
  scoreSpatialCandidate,
  stepRangeValue,
  type SimpleRect,
} from '@/src/utils/useGamepadNavigation';

const rect = (left: number, top: number, width: number, height: number): SimpleRect => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});

const NO_DPAD = { up: false, down: false, left: false, right: false };

describe('resolveDirectionFromInput', () => {
  it('returns null inside stick deadzone with no d-pad input', () => {
    expect(resolveDirectionFromInput(0.1, -0.2, NO_DPAD)).toBeNull();
    expect(resolveDirectionFromInput(0.44, -0.44, NO_DPAD)).toBeNull();
  });

  it('prefers d-pad input over analog stick deflection', () => {
    expect(
      resolveDirectionFromInput(0.95, 0.0, { ...NO_DPAD, up: true })
    ).toBe('up');
    expect(
      resolveDirectionFromInput(-0.9, 0.9, { ...NO_DPAD, right: true })
    ).toBe('right');
  });

  it('cancels opposing d-pad directions and falls back to dominant stick axis', () => {
    expect(
      resolveDirectionFromInput(0, -0.8, { up: false, down: false, left: true, right: true })
    ).toBe('up');
    expect(resolveDirectionFromInput(0.8, 0.5, NO_DPAD)).toBe('right');
    expect(resolveDirectionFromInput(-0.3, 0.7, NO_DPAD)).toBe('down');
  });
});

describe('evaluateNavigationRepeat', () => {
  it('fires immediately on first press, waits initial delay, then repeats cleanly', () => {
    const idle = { dir: null, nextFireAt: 0 };

    const first = evaluateNavigationRepeat(1000, idle, 'right', 300, 100);
    expect(first.shouldFire).toBe(true);
    expect(first.nextState).toEqual({ dir: 'right', nextFireAt: 1300 });

    const duringDelay = evaluateNavigationRepeat(1200, first.nextState, 'right', 300, 100);
    expect(duringDelay.shouldFire).toBe(false);

    const firstRepeat = evaluateNavigationRepeat(1300, duringDelay.nextState, 'right', 300, 100);
    expect(firstRepeat.shouldFire).toBe(true);
    expect(firstRepeat.nextState).toEqual({ dir: 'right', nextFireAt: 1400 });

    const changeDir = evaluateNavigationRepeat(1320, firstRepeat.nextState, 'down', 300, 100);
    expect(changeDir.shouldFire).toBe(true);
    expect(changeDir.nextState).toEqual({ dir: 'down', nextFireAt: 1620 });

    const released = evaluateNavigationRepeat(1400, changeDir.nextState, null, 300, 100);
    expect(released.shouldFire).toBe(false);
    expect(released.nextState).toEqual({ dir: null, nextFireAt: 0 });
  });
});

describe('scoreSpatialCandidate', () => {
  it('ignores candidates behind the origin in the requested direction', () => {
    const origin = rect(200, 200, 80, 40);
    const leftItem = rect(50, 200, 80, 40);
    expect(scoreSpatialCandidate(origin, leftItem, 'right')).toBeNull();
    expect(scoreSpatialCandidate(origin, leftItem, 'left')).not.toBeNull();
  });

  it('prefers directly aligned row neighbors over closer diagonal items', () => {
    const origin = rect(100, 100, 80, 80);
    const alignedRight = rect(230, 100, 80, 80);
    const diagRight = rect(200, 195, 80, 80);

    const alignedScore = scoreSpatialCandidate(origin, alignedRight, 'right');
    const diagScore = scoreSpatialCandidate(origin, diagRight, 'right');

    expect(alignedScore).not.toBeNull();
    expect(diagScore).not.toBeNull();
    expect(alignedScore!).toBeLessThan(diagScore!);
  });
});

describe('stepRangeValue', () => {
  it('clamps to bounds and avoids floating-point drift', () => {
    expect(stepRangeValue(0.1, 0, 1, 0.1, 2)).toBe(0.3);
    expect(stepRangeValue(95, 0, 100, 5, 5)).toBe(100);
    expect(stepRangeValue(5, 0, 100, 5, -5)).toBe(0);
    expect(stepRangeValue(50, 0, 100, 5, -2)).toBe(40);
  });
});

describe('pickTopmostLayer', () => {
  it('picks the highest z-index layer and breaks ties using DOM order', () => {
    expect(pickTopmostLayer([])).toBeNull();
    const layers = [
      { id: 'drawer', zIndex: 40, order: 0 },
      { id: 'zoom', zIndex: 50, order: 1 },
      { id: 'confirm', zIndex: 50, order: 2 },
    ];
    expect(pickTopmostLayer(layers)?.id).toBe('confirm');
  });
});
