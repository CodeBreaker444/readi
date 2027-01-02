'use client';

import { type Dispatch, type SetStateAction, useEffect, useRef } from 'react';

export const REFRESH_MS = {
  live: 15_000,
  standard: 30_000,
  slow: 60_000,
  heavy: 150_000,
} as const;

/** Wait after the last click or key press, so a refresh never races what the user is doing. */
const QUIET_MS = 1_000;
/** A refresh dropped because the user did something meanwhile is tried again after this long (doubling each time). */
const RETRY_MS = 2_000;
/** A request that hangs (e.g. after the computer slept) is given up on, so refreshing does not stop for good. */
const TIMEOUT_MS = 30_000;
/** Longest wait between tries while the server keeps failing. */
const MAX_BACKOFF_MS = 300_000;

/** True while a dialog, sheet, full-screen overlay or dropdown is open. Tooltips do not count. */
function isOverlayOpen(): boolean {
  if (document.querySelector('[data-radix-popper-content-wrapper] > [data-state="open"], [role="listbox"][data-state="open"]')) return true;
  // Some overlays stay mounted while closed and only turn off pointer events.
  return Array.from(document.querySelectorAll('.fixed.inset-0')).some((el) => {
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.pointerEvents !== 'none';
  });
}

interface Options {
  enabled?: boolean;
  /** Return true while a change made on this screen is still being saved. */
  isBusy?: () => boolean;
}

/**
 * Silently refreshes a screen every `intervalMs`. Pauses while the browser tab is hidden, a dialog is open
 * or something is being dragged, and catches up right after.
 *
 * `refresh` must load without a spinner or e rror message (failures are ignored and tried again later), and
 * apply its result only when `isCurrent()` is still true.
 */
export function useAutoRefresh(
  refresh: (isCurrent: () => boolean) => Promise<unknown>,
  intervalMs: number,
  { enabled = true, isBusy }: Options = {},
) {
  const latest = useRef({ refresh, isBusy });
  useEffect(() => { latest.current = { refresh, isBusy }; });

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let running = false;
    let dragging = false;
    let lastInput = 0;
    let dueAt = Date.now() + intervalMs;
    let drops = 0;
    let failures = 0;

    const blocked = () => document.hidden || dragging || !!latest.current.isBusy?.() || isOverlayOpen();

    const tick = async () => {
      const startedAt = Date.now();
      if (running || startedAt < dueAt || startedAt - lastInput < QUIET_MS || blocked()) return;
      running = true;
      let dropped = false;
      let expired = false;
      let timer: number | undefined;
      const isCurrent = () => {
        const ok = active && !expired && lastInput < startedAt && !blocked();
        if (!ok) dropped = true;
        return ok;
      };
      try {
        await Promise.race([
          latest.current.refresh(isCurrent),
          new Promise((_, reject) => { timer = window.setTimeout(() => reject(new Error('Refresh timed out')), TIMEOUT_MS); }),
        ]);
        failures = 0;
      } catch {
        // The screen keeps its last data; the next refresh tries again.
        expired = true;
        failures += 1;
      } finally {
        window.clearTimeout(timer);
        running = false;
        drops = dropped ? drops + 1 : 0;
        const wait = failures > 0
          ? Math.max(intervalMs, Math.min(MAX_BACKOFF_MS, intervalMs * 2 ** failures))
          : dropped ? Math.min(intervalMs, RETRY_MS * 2 ** (drops - 1)) : intervalMs;
        dueAt = Date.now() + wait;
      }
    };

    const onInput = () => { lastInput = Date.now(); };
    const onDragStart = () => { dragging = true; };
    const onDragEnd = () => { dragging = false; lastInput = Date.now(); };
    // A new press means no drag is going on, even if the dragged element vanished without a dragend.
    const onPointerDown = () => { dragging = false; onInput(); };
    const onVisible = () => {
      if (document.hidden) return;
      dueAt = 0;
      void tick();
    };

    const id = window.setInterval(tick, 500);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('click', onInput, true);
    window.addEventListener('keydown', onInput, true);
    window.addEventListener('dragstart', onDragStart, true);
    window.addEventListener('dragend', onDragEnd, true);
    window.addEventListener('drop', onDragEnd, true);
    return () => {
      active = false;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('click', onInput, true);
      window.removeEventListener('keydown', onInput, true);
      window.removeEventListener('dragstart', onDragStart, true);
      window.removeEventListener('dragend', onDragEnd, true);
      window.removeEventListener('drop', onDragEnd, true);
    };
  }, [enabled, intervalMs]);
}

/** Signed file links differ in every response, so their signature is left out of the comparison. */
const computeFingerprint = (value: unknown) =>
  JSON.stringify(value)?.replace(/\?[^"?]*(?:X-Amz-Signature|token)=[^"]*/g, '');

/** Data on screen is compared on every refresh, so its fingerprint is worked out only once. */
const fingerprints = new WeakMap<object, string>();
function fingerprint(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return computeFingerprint(value);
  let print = fingerprints.get(value);
  if (print === undefined) {
    print = computeFingerprint(value) ?? '';
    fingerprints.set(value, print);
  }
  return print;
}

/** Runs independent requests so one failing does not hold back the others. Throws only when all fail. */
export async function settleAll<T extends readonly unknown[]>(requests: T): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> | null }> {
  const results = await Promise.allSettled(requests);
  const made = results.filter((_, i) => requests[i] !== null);
  if (made.length > 0 && made.every((r) => r.status === 'rejected')) throw new Error('All requests failed');
  return results.map((r) => (r.status === 'fulfilled' ? r.value : null)) as { -readonly [K in keyof T]: Awaited<T[K]> | null };
}

/**
 * Applies refreshed data. Unchanged data keeps the old object, so nothing is drawn again. A missing value is
 * ignored, so an answer without data never empties the screen.
 */
export function applyFresh<T>(set: Dispatch<SetStateAction<T>>, next: NoInfer<T> | null | undefined) {
  if (next === null || next === undefined) return;
  set((prev) => (fingerprint(prev) === fingerprint(next) ? prev : next));
}
