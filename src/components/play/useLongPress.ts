import { useCallback, useEffect, useRef } from 'react';
import type React from 'react';

interface UseLongPressOptions {
  delayMs?: number;
  moveThresholdPx?: number;
  touchOnly?: boolean;
  onLongPress: () => void;
  onLongPressEnd?: () => void;
}

export interface LongPressHandlers {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onPointerLeave: (e: React.PointerEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  consumeLongPress: () => boolean;
}

/**
 * Lightweight long-press detector for touch hold-to-peek interactions.
 * - Fires `onLongPress` after holding still for `delayMs`.
 * - Immediately fires `onLongPressEnd` on release/cancel (including window-level
 *   release events so drifting off the card still dismisses instantly).
 * - Suppresses the trailing click after a long-press completes.
 */
export function useLongPress({
  delayMs = 360,
  moveThresholdPx = 10,
  touchOnly = true,
  onLongPress,
  onLongPressEnd,
}: UseLongPressOptions): LongPressHandlers {
  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const firedRef = useRef(false);
  const holdingRef = useRef(false);
  const pointerTypeRef = useRef<string>('');
  const cleanupGlobalRef = useRef<(() => void) | null>(null);
  const onLongPressRef = useRef(onLongPress);
  const onLongPressEndRef = useRef(onLongPressEnd);
  onLongPressRef.current = onLongPress;
  onLongPressEndRef.current = onLongPressEnd;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  }, []);

  const detachGlobalRelease = useCallback(() => {
    if (cleanupGlobalRef.current) {
      cleanupGlobalRef.current();
      cleanupGlobalRef.current = null;
    }
  }, []);

  const endHold = useCallback(() => {
    clearTimer();
    detachGlobalRelease();
    if (holdingRef.current) {
      holdingRef.current = false;
      onLongPressEndRef.current?.();
    }
  }, [clearTimer, detachGlobalRelease]);

  const attachGlobalRelease = useCallback(() => {
    detachGlobalRelease();
    const handleRelease = () => {
      endHold();
    };
    const handleVisibility = () => {
      if (document.hidden) endHold();
    };
    window.addEventListener('pointerup', handleRelease, { capture: true, passive: true });
    window.addEventListener('pointercancel', handleRelease, { capture: true, passive: true });
    window.addEventListener('touchend', handleRelease, { capture: true, passive: true });
    window.addEventListener('touchcancel', handleRelease, { capture: true, passive: true });
    window.addEventListener('blur', handleRelease);
    document.addEventListener('visibilitychange', handleVisibility);
    cleanupGlobalRef.current = () => {
      window.removeEventListener('pointerup', handleRelease, { capture: true });
      window.removeEventListener('pointercancel', handleRelease, { capture: true });
      window.removeEventListener('touchend', handleRelease, { capture: true });
      window.removeEventListener('touchcancel', handleRelease, { capture: true });
      window.removeEventListener('blur', handleRelease);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [detachGlobalRelease, endHold]);

  useEffect(() => {
    return () => {
      endHold();
    };
  }, [endHold]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (touchOnly && e.pointerType === 'mouse') return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      clearTimer();
      detachGlobalRelease();
      holdingRef.current = false;
      firedRef.current = false;
      pointerTypeRef.current = e.pointerType;
      startPosRef.current = { x: e.clientX, y: e.clientY };
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        firedRef.current = true;
        holdingRef.current = true;
        attachGlobalRelease();
        onLongPressRef.current();
      }, delayMs);
    },
    [attachGlobalRelease, clearTimer, delayMs, detachGlobalRelease, touchOnly]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (holdingRef.current || !startPosRef.current) return;
      const dx = Math.abs(e.clientX - startPosRef.current.x);
      const dy = Math.abs(e.clientY - startPosRef.current.y);
      if (dx > moveThresholdPx || dy > moveThresholdPx) {
        clearTimer();
      }
    },
    [clearTimer, moveThresholdPx]
  );

  const onPointerUp = useCallback(() => {
    endHold();
  }, [endHold]);

  const onPointerCancel = useCallback(() => {
    endHold();
    firedRef.current = false;
  }, [endHold]);

  const onPointerLeave = useCallback(
    (e: React.PointerEvent) => {
      if (!holdingRef.current) {
        clearTimer();
      } else if (e.pointerType !== 'touch') {
        endHold();
      }
    },
    [clearTimer, endHold]
  );

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (touchOnly && window.matchMedia && !window.matchMedia('(pointer: coarse)').matches) {
        return;
      }
      if (holdingRef.current || firedRef.current || timerRef.current !== null) {
        e.preventDefault();
      }
    },
    [touchOnly]
  );

  const consumeLongPress = useCallback(() => {
    if (firedRef.current) {
      firedRef.current = false;
      return true;
    }
    return false;
  }, []);

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onPointerLeave,
    onContextMenu,
    consumeLongPress,
  };
}
