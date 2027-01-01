import { useEffect } from 'react';

export type NavDirection = 'up' | 'down' | 'left' | 'right';

export interface SimpleRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface DpadState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export interface RepeatState {
  dir: NavDirection | null;
  nextFireAt: number;
}

export const GAMEPAD_DEADZONE = 0.45;
export const GAMEPAD_SCROLL_DEADZONE = 0.22;
export const GAMEPAD_INITIAL_REPEAT_MS = 340;
export const GAMEPAD_REPEAT_INTERVAL_MS = 115;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'summary',
  '[role="button"]',
  '[role="tab"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Resolve the primary discrete navigation direction from D-pad buttons and left analog stick.
 * D-pad takes precedence over analog stick for crisp handheld/console control.
 */
export function resolveDirectionFromInput(
  axisX: number,
  axisY: number,
  dpad: DpadState,
  deadzone: number = GAMEPAD_DEADZONE
): NavDirection | null {
  if (dpad.up && !dpad.down) return 'up';
  if (dpad.down && !dpad.up) return 'down';
  if (dpad.left && !dpad.right) return 'left';
  if (dpad.right && !dpad.left) return 'right';

  const absX = Math.abs(axisX);
  const absY = Math.abs(axisY);
  if (absX < deadzone && absY < deadzone) return null;

  if (absX >= absY) {
    return axisX < 0 ? 'left' : 'right';
  }
  return axisY < 0 ? 'up' : 'down';
}

/**
 * Track held directional input timing so presses fire immediately and repeat comfortably.
 */
export function evaluateNavigationRepeat(
  nowMs: number,
  state: RepeatState,
  nextDir: NavDirection | null,
  initialDelayMs: number = GAMEPAD_INITIAL_REPEAT_MS,
  repeatIntervalMs: number = GAMEPAD_REPEAT_INTERVAL_MS
): { shouldFire: boolean; nextState: RepeatState } {
  if (!nextDir) {
    return {
      shouldFire: false,
      nextState: { dir: null, nextFireAt: 0 },
    };
  }
  if (state.dir !== nextDir) {
    return {
      shouldFire: true,
      nextState: { dir: nextDir, nextFireAt: nowMs + initialDelayMs },
    };
  }
  if (nowMs >= state.nextFireAt) {
    return {
      shouldFire: true,
      nextState: { dir: nextDir, nextFireAt: nowMs + repeatIntervalMs },
    };
  }
  return {
    shouldFire: false,
    nextState: state,
  };
}

/**
 * Compute a spatial navigation score from origin rect toward candidate rect in a direction.
 * Lower score is better; returns null if candidate is not in the requested direction.
 */
export function scoreSpatialCandidate(
  origin: SimpleRect,
  candidate: SimpleRect,
  direction: NavDirection
): number | null {
  const ox = origin.left + origin.width / 2;
  const oy = origin.top + origin.height / 2;
  const cx = candidate.left + candidate.width / 2;
  const cy = candidate.top + candidate.height / 2;

  const dx = cx - ox;
  const dy = cy - oy;

  let primary = 0;
  let secondary = 0;
  let overlapsPerp = false;

  if (direction === 'left') {
    primary = -dx;
    secondary = Math.abs(dy);
    overlapsPerp = candidate.bottom > origin.top + 4 && candidate.top < origin.bottom - 4;
  } else if (direction === 'right') {
    primary = dx;
    secondary = Math.abs(dy);
    overlapsPerp = candidate.bottom > origin.top + 4 && candidate.top < origin.bottom - 4;
  } else if (direction === 'up') {
    primary = -dy;
    secondary = Math.abs(dx);
    overlapsPerp = candidate.right > origin.left + 4 && candidate.left < origin.right - 4;
  } else {
    primary = dy;
    secondary = Math.abs(dx);
    overlapsPerp = candidate.right > origin.left + 4 && candidate.left < origin.right - 4;
  }

  // Require meaningful forward progress along the requested axis
  if (primary <= 4) return null;

  // Strongly prefer aligned rows/columns and items whose orthogonal span overlaps
  const perpWeight = overlapsPerp ? 0.55 : 2.6;
  return primary + secondary * perpWeight;
}

/**
 * Clamp and round a range input value cleanly after stepping by deltaSteps.
 */
export function stepRangeValue(
  current: number,
  min: number,
  max: number,
  step: number,
  deltaSteps: number
): number {
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const raw = current + safeStep * deltaSteps;
  const clamped = Math.min(max, Math.max(min, raw));
  // Round to step decimal precision to eliminate floating point drift
  const stepStr = String(safeStep);
  const dotIdx = stepStr.indexOf('.');
  const decimals = dotIdx >= 0 ? stepStr.length - dotIdx - 1 : 0;
  return decimals > 0 ? Number(clamped.toFixed(decimals)) : Math.round(clamped);
}

/**
 * Pick the highest-priority visible modal/dialog z-index stack item as focus scope.
 */
export function pickTopmostLayer<T extends { zIndex: number; order: number }>(
  layers: T[]
): T | null {
  if (layers.length === 0) return null;
  let best = layers[0];
  for (let i = 1; i < layers.length; i += 1) {
    const candidate = layers[i];
    if (
      candidate.zIndex > best.zIndex ||
      (candidate.zIndex === best.zIndex && candidate.order > best.order)
    ) {
      best = candidate;
    }
  }
  return best;
}

function getEffectiveZIndex(el: HTMLElement): number {
  let node: HTMLElement | null = el;
  let highest = 0;
  while (node && node !== document.body) {
    const z = Number.parseInt(window.getComputedStyle(node).zIndex, 10);
    if (Number.isFinite(z) && z > highest) {
      highest = z;
    }
    node = node.parentElement;
  }
  return highest;
}

function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if ((el as HTMLButtonElement | HTMLInputElement).disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  if (el.closest('[inert], [aria-hidden="true"]')) return false;

  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  if (Number.parseFloat(style.opacity) === 0 && style.pointerEvents === 'none') return false;

  const rect = el.getBoundingClientRect();
  return rect.width >= 6 && rect.height >= 6;
}

function getTopmostDialog(): HTMLElement | null {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"], [data-gamepad-scope="true"]')
  );
  const visibleLayers: Array<{ el: HTMLElement; zIndex: number; order: number }> = [];
  candidates.forEach((el, order) => {
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    if (
      rect.width > 12 &&
      rect.height > 12 &&
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      !el.closest('[inert], [aria-hidden="true"]')
    ) {
      visibleLayers.push({ el, zIndex: getEffectiveZIndex(el), order });
    }
  });
  return pickTopmostLayer(visibleLayers)?.el ?? null;
}

function getActiveScope(): { scope: HTMLElement; isModal: boolean } {
  const dialog = getTopmostDialog();
  if (dialog) return { scope: dialog, isModal: true };
  return { scope: document.body, isModal: false };
}

function getFocusableElements(scope: HTMLElement): HTMLElement[] {
  const raw = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return raw.filter((el) => {
    if (el.tabIndex < 0) return false;
    return isElementVisible(el);
  });
}

function findVisibleButton(selector: string, scope: HTMLElement = document.body): HTMLElement | null {
  const el = scope.querySelector<HTMLElement>(selector);
  if (!el) return null;
  return isElementVisible(el) ? el : null;
}

function setGamepadModeActive(active: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (active) {
    if (root.dataset.inputMode !== 'gamepad') {
      root.dataset.inputMode = 'gamepad';
    }
  } else if (root.dataset.inputMode === 'gamepad') {
    delete root.dataset.inputMode;
  }
}

function focusElement(el: HTMLElement): void {
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
}

function setNativeRangeValue(input: HTMLInputElement, nextVal: number): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (setter) {
    setter.call(input, String(nextVal));
  } else {
    input.value = String(nextVal);
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function stepRangeElement(input: HTMLInputElement, deltaSteps: number): void {
  const min = input.min !== '' ? Number.parseFloat(input.min) : 0;
  const max = input.max !== '' ? Number.parseFloat(input.max) : 100;
  const step = input.step !== '' && input.step !== 'any' ? Number.parseFloat(input.step) : 1;
  const current = Number.parseFloat(input.value || String(min));
  const nextVal = stepRangeValue(current, min, max, step, deltaSteps);
  if (nextVal !== current) {
    setNativeRangeValue(input, nextVal);
  }
}

function cycleSelectElement(select: HTMLSelectElement, delta: number): void {
  const options = Array.from(select.options).filter((o) => !o.disabled);
  if (options.length === 0) return;
  const currentOptIdx = options.findIndex((o) => o.index === select.selectedIndex);
  const nextOptIdx =
    currentOptIdx < 0
      ? 0
      : (currentOptIdx + delta + options.length) % options.length;
  const targetOption = options[nextOptIdx];
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  if (setter) {
    setter.call(select, targetOption.value);
  } else {
    select.value = targetOption.value;
  }
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function findScrollableContainer(start: HTMLElement | null, scope: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = start;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    const canScrollY =
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      node.scrollHeight > node.clientHeight + 8;
    const canScrollX =
      (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
      node.scrollWidth > node.clientWidth + 8;
    if (canScrollY || canScrollX) return node;
    if (node === scope) break;
    node = node.parentElement;
  }

  // Fallback: largest scrollable container inside the active scope
  if (scope !== document.body) {
    const candidates = [scope, ...Array.from(scope.querySelectorAll<HTMLElement>('*'))];
    for (const el of candidates) {
      const style = window.getComputedStyle(el);
      if (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        el.scrollHeight > el.clientHeight + 8
      ) {
        return el;
      }
    }
  }
  return null;
}

function scrollActiveContainer(
  dx: number,
  dy: number,
  scope: HTMLElement,
  behavior: ScrollBehavior = 'auto'
): void {
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const container = findScrollableContainer(active, scope);
  if (container) {
    container.scrollBy({ left: dx, top: dy, behavior });
  } else {
    window.scrollBy({ left: dx, top: dy, behavior });
  }
}

function dispatchKey(key: string, target: EventTarget = window): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      code: key === ' ' ? 'Space' : key,
      bubbles: true,
      cancelable: true,
    })
  );
}

function pickInitialFocusElement(scope: HTMLElement, isModal: boolean): HTMLElement | null {
  if (!isModal) {
    const continueBtn = findVisibleButton('[data-gamepad-continue="true"]');
    if (continueBtn) return continueBtn;
  }
  const autoFocus = scope.querySelector<HTMLElement>('[autofocus]');
  if (autoFocus && isElementVisible(autoFocus)) return autoFocus;
  const primary = findVisibleButton('[data-gamepad-primary="true"]', scope);
  if (primary) return primary;
  const focusables = getFocusableElements(scope);
  return focusables[0] ?? null;
}

function moveSpatialFocus(direction: NavDirection, scope: HTMLElement, isModal: boolean): void {
  const focusables = getFocusableElements(scope);
  if (focusables.length === 0) return;

  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const activeInScope = Boolean(active && scope.contains(active) && focusables.includes(active));

  if (!activeInScope || !active) {
    const initial = pickInitialFocusElement(scope, isModal);
    if (initial) focusElement(initial);
    return;
  }

  // Smoothly adjust range sliders with D-pad Left/Right
  if (
    active instanceof HTMLInputElement &&
    active.type === 'range' &&
    (direction === 'left' || direction === 'right')
  ) {
    stepRangeElement(active, direction === 'right' ? 1 : -1);
    return;
  }

  // On text/search/textarea inputs, keep Left/Right working for caret editing unless at edge
  if (
    (active instanceof HTMLInputElement &&
      ['text', 'search', 'email', 'password', 'url', 'tel', 'number'].includes(active.type)) ||
    active instanceof HTMLTextAreaElement
  ) {
    if (direction === 'left' || direction === 'right') {
      return;
    }
  }

  const originRect = active.getBoundingClientRect();
  let bestEl: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of focusables) {
    if (el === active) continue;
    const score = scoreSpatialCandidate(originRect, el.getBoundingClientRect(), direction);
    if (score !== null && score < bestScore) {
      bestScore = score;
      bestEl = el;
    }
  }

  if (bestEl) {
    focusElement(bestEl);
    return;
  }

  // Subtle edge fallback for vertical scrolling when already at the top/bottom of a long list
  if (direction === 'down' || direction === 'up') {
    scrollActiveContainer(0, direction === 'down' ? 160 : -160, scope, 'smooth');
  }
}

function handleConfirmAction(scope: HTMLElement, isModal: boolean): void {
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const activeInScope = Boolean(active && active !== document.body && scope.contains(active));

  // Always prioritize Tutorial Continue button when no blocking modal is open and nothing else is explicitly focused
  if (!isModal) {
    const continueBtn = findVisibleButton('[data-gamepad-continue="true"]');
    if (
      continueBtn &&
      (!activeInScope || active === continueBtn || !active?.closest('button, a, [role="button"], [role="tab"], [role="switch"], select, input, textarea'))
    ) {
      focusElement(continueBtn);
      continueBtn.click();
      return;
    }
  }

  if (!activeInScope || !active) {
    const initial = pickInitialFocusElement(scope, isModal);
    if (initial) focusElement(initial);
    return;
  }

  if (active instanceof HTMLSelectElement) {
    const picker = (active as HTMLSelectElement & { showPicker?: () => void }).showPicker;
    if (typeof picker === 'function') {
      try {
        picker.call(active);
        return;
      } catch {
        // Fallback to cycling option on platforms without showPicker support
      }
    }
    cycleSelectElement(active, 1);
    return;
  }

  if (
    active instanceof HTMLInputElement &&
    ['text', 'search', 'email', 'password', 'url', 'tel', 'number'].includes(active.type)
  ) {
    active.focus();
    return;
  }

  if (active instanceof HTMLInputElement && active.type === 'range') {
    stepRangeElement(active, 1);
    return;
  }

  if (active instanceof HTMLTextAreaElement) {
    active.focus();
    return;
  }

  active.click();
}

function handleCancelAction(): void {
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement
  ) {
    active.blur();
  }
  dispatchKey('Escape', active && active !== document.body ? active : window);
  if (active && active !== document.body) {
    dispatchKey('Escape', window);
  }
}

function handleInspectAction(scope: HTMLElement): void {
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const scopedInspect =
    active?.querySelector<HTMLElement>('[data-gamepad-inspect="true"], [aria-label*="Zoom"]') ??
    findVisibleButton('[data-gamepad-inspect="true"]', scope);
  if (scopedInspect) {
    scopedInspect.click();
    return;
  }
  dispatchKey('q', window);
}

function handleSecondaryAction(scope: HTMLElement, isModal: boolean): void {
  // Tutorial Continue shortcut works anywhere on the screen
  if (!isModal) {
    const continueBtn = findVisibleButton('[data-gamepad-continue="true"]');
    if (continueBtn) {
      focusElement(continueBtn);
      continueBtn.click();
      return;
    }
  }
  // Toggle compact landscape hand overlay if present
  const handToggle = findVisibleButton('[data-gamepad-hand-toggle="true"]', scope);
  if (handToggle) {
    handToggle.click();
    return;
  }
  // Trigger primary action (Attack / End Turn / Pass / etc.)
  const primary = findVisibleButton('[data-gamepad-primary="true"]', scope);
  if (primary) {
    primary.click();
  }
}

function handleShoulderAction(delta: -1 | 1, scope: HTMLElement): void {
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (active instanceof HTMLSelectElement && scope.contains(active)) {
    cycleSelectElement(active, delta);
    return;
  }

  const tabs = Array.from(scope.querySelectorAll<HTMLElement>('[role="tab"]')).filter(isElementVisible);
  if (tabs.length > 1) {
    const activeTabIdx = tabs.findIndex(
      (t) => t.getAttribute('aria-selected') === 'true' || t === active
    );
    const nextIdx =
      activeTabIdx < 0
        ? delta > 0
          ? 0
          : tabs.length - 1
        : (activeTabIdx + delta + tabs.length) % tabs.length;
    const nextTab = tabs[nextIdx];
    focusElement(nextTab);
    nextTab.click();
    return;
  }

  // Fallback sequential focus jump (like Shift+Tab / Tab)
  const focusables = getFocusableElements(scope);
  if (focusables.length === 0) return;
  const idx = active ? focusables.indexOf(active) : -1;
  const nextIdx = idx < 0 ? 0 : (idx + delta + focusables.length) % focusables.length;
  focusElement(focusables[nextIdx]);
}

function handleMenuAction(isModal: boolean): void {
  if (isModal) {
    handleCancelAction();
    return;
  }
  const quickPrefsBtn = findVisibleButton('[aria-label="Quick Preferences"]');
  if (quickPrefsBtn) {
    quickPrefsBtn.click();
    return;
  }
  const moreBtn = findVisibleButton('[aria-label="More match controls"]');
  if (moreBtn) {
    moreBtn.click();
    return;
  }
  const navBtn = findVisibleButton('[aria-label="Open navigation menu"]');
  if (navBtn) {
    navBtn.click();
  }
}

function handleSelectAction(isModal: boolean): void {
  if (isModal) return;
  const logBtn =
    findVisibleButton('[aria-label^="Battle Log"]') ??
    Array.from(document.querySelectorAll<HTMLElement>('button')).find(
      (b) => isElementVisible(b) && (b.textContent?.trim().startsWith('Log (') ?? false)
    ) ??
    null;
  if (logBtn) {
    logBtn.click();
    return;
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
  const firstNav = findVisibleButton('header button, header a');
  if (firstNav) focusElement(firstNav);
}

/**
 * Global Web Gamepad API navigation hook.
 * Supports Xbox, PlayStation, Switch Pro, Steam Deck, and handheld controllers across every route and modal.
 * Only activates visual focus rings when the user actively uses a controller (cleared on pointer/touch).
 */
export function useGamepadNavigation(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    if (typeof navigator.getGamepads !== 'function') return;

    let rafId: number | null = null;
    let lastTimestamp = performance.now();
    let repeatState: RepeatState = { dir: null, nextFireAt: 0 };
    const prevButtons = new Map<number, boolean[]>();
    let lastScopeEl: HTMLElement | null = null;
    let lastContinueId: string | null = null;

    const clearGamepadMode = () => {
      setGamepadModeActive(false);
    };

    const getButtonPressed = (pad: Gamepad, idx: number): boolean => {
      const btn = pad.buttons[idx];
      return Boolean(btn && (btn.pressed || btn.value > 0.55));
    };

    const hasConnectedGamepad = (): boolean => {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i += 1) {
        if (pads[i]?.connected) return true;
      }
      return false;
    };

    const tick = (now: number) => {
      const dtSec = Math.min(0.05, Math.max(0.008, (now - lastTimestamp) / 1000));
      lastTimestamp = now;

      const pads = navigator.getGamepads();
      let activePad: Gamepad | null = null;
      for (let i = 0; i < pads.length; i += 1) {
        if (pads[i]?.connected) {
          activePad = pads[i];
          break;
        }
      }

      if (!activePad) {
        rafId = null;
        return;
      }

      const padIdx = activePad.index;
      const previous = prevButtons.get(padIdx) ?? [];
      const justPressed = (btnIdx: number): boolean =>
        getButtonPressed(activePad, btnIdx) && !previous[btnIdx];

      const { scope, isModal } = getActiveScope();

      // D-pad + Left stick spatial navigation
      const axisX = activePad.axes[0] ?? 0;
      const axisY = activePad.axes[1] ?? 0;
      const dpad: DpadState = {
        up: getButtonPressed(activePad, 12),
        down: getButtonPressed(activePad, 13),
        left: getButtonPressed(activePad, 14),
        right: getButtonPressed(activePad, 15),
      };
      const dir = resolveDirectionFromInput(axisX, axisY, dpad);
      const repeatResult = evaluateNavigationRepeat(now, repeatState, dir);
      repeatState = repeatResult.nextState;

      if (dir && repeatResult.shouldFire) {
        setGamepadModeActive(true);
        moveSpatialFocus(dir, scope, isModal);
      }

      // Face buttons
      if (justPressed(0)) {
        setGamepadModeActive(true);
        handleConfirmAction(scope, isModal);
      }
      if (justPressed(1)) {
        setGamepadModeActive(true);
        handleCancelAction();
      }
      if (justPressed(2)) {
        setGamepadModeActive(true);
        handleInspectAction(scope);
      }
      if (justPressed(3)) {
        setGamepadModeActive(true);
        handleSecondaryAction(scope, isModal);
      }

      // Bumpers (tabs / select options / sequential jump)
      if (justPressed(4)) {
        setGamepadModeActive(true);
        handleShoulderAction(-1, scope);
      }
      if (justPressed(5)) {
        setGamepadModeActive(true);
        handleShoulderAction(1, scope);
      }

      // Triggers (page scroll or fast range stepping)
      if (justPressed(6)) {
        setGamepadModeActive(true);
        const active = document.activeElement;
        if (active instanceof HTMLInputElement && active.type === 'range') {
          stepRangeElement(active, -5);
        } else {
          scrollActiveContainer(0, -320, scope, 'smooth');
        }
      }
      if (justPressed(7)) {
        setGamepadModeActive(true);
        const active = document.activeElement;
        if (active instanceof HTMLInputElement && active.type === 'range') {
          stepRangeElement(active, 5);
        } else {
          scrollActiveContainer(0, 320, scope, 'smooth');
        }
      }

      // Select / View & Start / Menu
      if (justPressed(8)) {
        setGamepadModeActive(true);
        handleSelectAction(isModal);
      }
      if (justPressed(9)) {
        setGamepadModeActive(true);
        handleMenuAction(isModal);
      }

      // Right stick smooth scrolling
      const rsX = activePad.axes[2] ?? 0;
      const rsY = activePad.axes[3] ?? 0;
      const scrollX = Math.abs(rsX) > GAMEPAD_SCROLL_DEADZONE ? rsX : 0;
      const scrollY = Math.abs(rsY) > GAMEPAD_SCROLL_DEADZONE ? rsY : 0;
      if (scrollX !== 0 || scrollY !== 0) {
        setGamepadModeActive(true);
        const speed = 640 * dtSec;
        scrollActiveContainer(scrollX * speed, scrollY * speed, scope, 'auto');
      }

      // Snapshot button states
      const nextStates: boolean[] = [];
      for (let b = 0; b < activePad.buttons.length; b += 1) {
        nextStates[b] = getButtonPressed(activePad, b);
      }
      prevButtons.set(padIdx, nextStates);

      rafId = window.requestAnimationFrame(tick);
    };

    const startLoopIfNeeded = () => {
      if (rafId === null && hasConnectedGamepad()) {
        lastTimestamp = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onGamepadConnected = () => {
      startLoopIfNeeded();
    };

    const onGamepadDisconnected = () => {
      if (!hasConnectedGamepad() && rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
        prevButtons.clear();
        repeatState = { dir: null, nextFireAt: 0 };
      }
    };

    // Auto-focus primary controls when a modal or Tutorial Continue button mounts during gamepad play
    const observer = new MutationObserver(() => {
      if (document.documentElement.dataset.inputMode !== 'gamepad') return;
      const { scope, isModal } = getActiveScope();

      if (scope !== lastScopeEl) {
        lastScopeEl = scope;
        if (isModal) {
          const initial = pickInitialFocusElement(scope, true);
          if (initial) focusElement(initial);
          return;
        }
      }

      if (!isModal) {
        const continueBtn = findVisibleButton('[data-gamepad-continue="true"]');
        const continueKey = continueBtn
          ? `${continueBtn.textContent ?? ''}_${continueBtn.closest('[role="status"]')?.textContent?.slice(0, 40) ?? ''}`
          : null;
        if (continueBtn && continueKey !== lastContinueId) {
          lastContinueId = continueKey;
          focusElement(continueBtn);
        } else if (!continueBtn) {
          lastContinueId = null;
        }
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });

    window.addEventListener('pointerdown', clearGamepadMode, { passive: true });
    window.addEventListener('gamepadconnected', onGamepadConnected);
    window.addEventListener('gamepaddisconnected', onGamepadDisconnected);
    startLoopIfNeeded();

    return () => {
      observer.disconnect();
      window.removeEventListener('pointerdown', clearGamepadMode);
      window.removeEventListener('gamepadconnected', onGamepadConnected);
      window.removeEventListener('gamepaddisconnected', onGamepadDisconnected);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
  }, []);
}
