/*!
 * sonics/haptics — the pattern table.
 *
 * These eleven patterns are web-haptics' presets: the names, the durations,
 * the intensities and the gaps are taken as they are from
 *
 *   https://github.com/lochie/web-haptics
 *   packages/web-haptics/src/lib/web-haptics/patterns.ts
 *   MIT License · Copyright (c) 2025 Lochie Axon
 *   https://github.com/lochie/web-haptics/blob/main/LICENSE
 *
 * so that `haptic("success")` here feels like `trigger("success")` there, and
 * so the `tactile` sound kit in `sonics/presets` — which takes its tick onsets
 * from this same table — lines up with either library.
 *
 * This file is the single source of those timings. Nothing else in sonics
 * writes them down a second time.
 */

import type { Pulse } from "sonics";

export const patterns = {
  // --- notification ---------------------------------------------------------
  /** Ascending double tap. */
  success: [
    { duration: 30, intensity: 0.5 },
    { delay: 60, duration: 40, intensity: 1 },
  ],
  /** Two taps with a hesitation between them. */
  warning: [
    { duration: 40, intensity: 0.8 },
    { delay: 100, duration: 40, intensity: 0.6 },
  ],
  /** Four rapid taps, the third the hardest. */
  error: [
    { duration: 40, intensity: 0.7 },
    { delay: 40, duration: 40, intensity: 0.7 },
    { delay: 40, duration: 40, intensity: 0.9 },
    { delay: 40, duration: 50, intensity: 0.6 },
  ],

  // --- impact ---------------------------------------------------------------
  /** A minor impact. */
  light: [{ duration: 15, intensity: 0.4 }],
  /** The everyday tap. */
  medium: [{ duration: 25, intensity: 0.7 }],
  /** A significant one. */
  heavy: [{ duration: 35, intensity: 1 }],
  /** Cushioned, rounded. */
  soft: [{ duration: 40, intensity: 0.5 }],
  /** Hard, crisp, precise. */
  rigid: [{ duration: 10, intensity: 1 }],

  // --- selection ------------------------------------------------------------
  /** The subtle tick of a selection changing. */
  selection: [{ duration: 8, intensity: 0.3 }],

  // --- custom ---------------------------------------------------------------
  /** A strong tap, a pause, a soft one. */
  nudge: [
    { duration: 80, intensity: 0.8 },
    { delay: 80, duration: 50, intensity: 0.3 },
  ],
  /** One second, flat out. */
  buzz: [{ duration: 1000, intensity: 1 }],
} as const satisfies Record<string, readonly Pulse[]>;

export type PatternName = keyof typeof patterns;

/**
 * When each pulse of a pattern starts, in ms from the start of the pattern:
 * the delays and durations of everything before it, added up.
 */
export function pulseStarts(pulses: readonly Pulse[]): number[] {
  const starts: number[] = [];
  let t = 0;
  for (const p of pulses) {
    t += p.delay ?? 0;
    starts.push(t);
    t += p.duration;
  }
  return starts;
}
