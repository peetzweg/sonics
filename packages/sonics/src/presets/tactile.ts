/*!
 * sonics/presets — the tactile kit: eleven sounds that pair one to one with
 * web-haptics' presets.
 *
 * web-haptics (https://github.com/lochie/web-haptics, MIT, © 2025 Lochie Axon)
 * ships eleven haptic patterns: success, warning, error, light, medium, heavy,
 * soft, rigid, selection, nudge and buzz. This kit is the sound of each one.
 *
 *   - Same names. `trigger("success")` there, `play("success")` here.
 *   - Same onsets, to the millisecond. A tick is never given a start time of
 *     its own: `at` is computed from the pattern's pulses, out of the one
 *     table in ../haptics/patterns.ts. The two cannot drift apart.
 *   - Same character. A pulse's intensity becomes loudness and brightness;
 *     its duration becomes body — a longer pulse is a lower, rounder note
 *     that rings longer. So `rigid` (10 ms, full) is a hard dry tick, `soft`
 *     (40 ms, half) a dull rounded thud, and light → medium → heavy one
 *     family that gains weight and loses pitch.
 *
 * Every sound carries its pattern in `haptic`, so `feel(tactile.success)` from
 * `sonics/haptics` is a matched pair, and so is `play()` here next to
 * `trigger()` there.
 *
 * `success` and `error` are also the names of two built-in presets, which
 * sound different and are timed differently (the built-in error is two ticks,
 * web-haptics' is four). Nothing is overwritten until you ask:
 * `register(tactile)` makes these eleven the ones `play()` answers to.
 *
 * The sound design is original to sonics. They are UI sounds: short and
 * quiet — none peaks higher than the loudest built-in preset.
 */

import type { Pulse, Shimmer, Sound, Tick } from "sonics";
import { patterns, pulseStarts } from "../haptics/patterns";

/** A voice is a tick without a start time — the pattern decides when it plays. */
type Voice = Omit<Tick, "at">;

/**
 * Give a pattern its sound: `voices[i]` is what pulse `i` sounds like — one
 * tick, or several layered on the same onset.
 */
function voiced(
  name: string,
  volume: number,
  pulses: readonly Pulse[],
  voices: readonly (Voice | readonly Voice[])[],
  shimmer?: Shimmer
): Sound {
  const starts = pulseStarts(pulses);
  const ticks = voices.flatMap((layers, i) =>
    (Array.isArray(layers) ? (layers as readonly Voice[]) : [layers as Voice]).map(
      (voice): Tick => ({ at: starts[i] / 1000, ...voice })
    )
  );
  return { name, volume, ticks, ...(shimmer && { shimmer }), haptic: pulses };
}

// A sustained tone has to be built from layers here: a tick rises and then
// decays, it cannot hold. These five share one onset and one pitch, each
// peaking later than the last, and their sum stays within 2 dB for 0.8 s
// before the final one fades out.
const hum = (attack: number, decay: number, gain: number): Voice => ({
  freq: 196, // G3 — where a phone's own motor hums
  wave: "triangle", // a few soft harmonics, so small speakers have something to play
  gain,
  attack,
  decay,
  noise: 0,
  tail: 1,
  bright: 0,
  ring: 1,
});

// (The `@__PURE__` marks below are for bundlers: they let an app that imports
// only the cuelume kit drop this one, and the other way round.)

/** The eleven sounds. Plain specs, like every other sonics sound. */
export const tactile = {
  // --- notification ---------------------------------------------------------

  /** Two notes, a fifth apart, the second one brighter and surer. */
  success: /* @__PURE__ */ voiced("success", 0.8, patterns.success, [
    { freq: 1760, q: 8, decay: 0.007, gain: 0.34, noise: 0.3, tail: 0.9, bright: 0.2 },
    { freq: 2637, q: 8, decay: 0.01, gain: 0.52, noise: 0.3, tail: 0.9, bright: 0.4 },
  ]),

  /** A tap, a held breath, and a lower, quieter one: the pitch falls a minor third. */
  warning: /* @__PURE__ */ voiced("warning", 0.8, patterns.warning, [
    { freq: 1480, q: 6, decay: 0.011, gain: 0.46, noise: 0.35, tail: 0.85, bright: 0.15 },
    { freq: 1245, q: 6, decay: 0.011, gain: 0.36, noise: 0.35, tail: 0.85, bright: 0.1 },
  ]),

  /** Four low, dull knocks; the third leans in a semitone. Blunt, never alarming. */
  error: /* @__PURE__ */ voiced("error", 0.7, patterns.error, [
    { freq: 311, q: 4, decay: 0.016, gain: 0.4, noise: 0.25, tail: 0.9, bright: 0.05 },
    { freq: 311, q: 4, decay: 0.016, gain: 0.4, noise: 0.25, tail: 0.9, bright: 0.05 },
    { freq: 330, q: 4, decay: 0.016, gain: 0.5, noise: 0.25, tail: 0.9, bright: 0.07 },
    { freq: 262, q: 4, decay: 0.02, gain: 0.36, noise: 0.25, tail: 0.9, bright: 0.04 },
  ]),

  // --- impact: one family, gaining weight and losing pitch ------------------

  /** 15 ms at 0.4 — a small, high tap. */
  light: /* @__PURE__ */ voiced("light", 0.8, patterns.light, [
    { freq: 3000, q: 7, decay: 0.0034, gain: 0.34, tail: 0.55, bright: 0.4 },
  ]),

  /** 25 ms at 0.7 — the everyday tap. */
  medium: /* @__PURE__ */ voiced("medium", 0.8, patterns.medium, [
    { freq: 2200, q: 6, decay: 0.0056, gain: 0.48, tail: 0.7, bright: 0.4 },
  ]),

  /** 35 ms at full — low, with a body under it. */
  heavy: /* @__PURE__ */ voiced("heavy", 0.8, patterns.heavy, [
    [
      { freq: 1500, q: 5, decay: 0.0085, gain: 0.37, tail: 0.85, bright: 0.35 },
      { freq: 190, q: 2, decay: 0.016, gain: 0.2, noise: 0.3, tail: 1, bright: 0, ring: 1 },
    ],
  ]),

  /** 40 ms at 0.5 — a rounded, cushioned thud: slow attack, no edge. */
  soft: /* @__PURE__ */ voiced("soft", 0.8, patterns.soft, [
    {
      freq: 880,
      q: 2.5,
      filter: "lowpass",
      attack: 0.003,
      decay: 0.011,
      gain: 0.4,
      noise: 0.5,
      tail: 0.9,
      bright: 0,
      ring: 1.4,
    },
  ]),

  /** 10 ms at full — hard, dry and bright, gone almost before it starts. */
  rigid: /* @__PURE__ */ voiced("rigid", 0.8, patterns.rigid, [
    { freq: 3800, q: 9, decay: 0.002, gain: 0.7, tail: 0.5, bright: 0.9, partial: 2.4 },
  ]),

  // --- selection ------------------------------------------------------------

  /** 8 ms at 0.3 — the faintest tick there is. */
  selection: /* @__PURE__ */ voiced("selection", 0.7, patterns.selection, [
    { freq: 4400, q: 9, decay: 0.0016, gain: 0.3, tail: 0.3, bright: 0.6 },
  ]),

  // --- custom ---------------------------------------------------------------

  /** A firm tap, a pause, then a small one a little higher: "…hey." */
  nudge: /* @__PURE__ */ voiced("nudge", 0.8, patterns.nudge, [
    { freq: 1250, q: 5, decay: 0.014, gain: 0.5, noise: 0.6, tail: 0.85, bright: 0.3 },
    { freq: 1500, q: 5, decay: 0.008, gain: 0.2, noise: 0.5, tail: 0.8, bright: 0.1 },
  ]),

  /** One second of low, soft hum that holds, then lets go. */
  buzz: /* @__PURE__ */ voiced("buzz", 0.5, patterns.buzz, [
    [
      /* @__PURE__ */ hum(0.02, 0.9, 0.126),
      /* @__PURE__ */ hum(0.2, 1, 0.053),
      /* @__PURE__ */ hum(0.4, 1.05, 0.038),
      /* @__PURE__ */ hum(0.6, 1.1, 0.03),
      /* @__PURE__ */ hum(0.8, 1.3, 0.127),
    ],
  ]),
} satisfies Record<keyof typeof patterns, Sound>;

export type TactileName = keyof typeof tactile;

/** The names of the eleven sounds — the same eleven as web-haptics' presets. */
export const tactileNames = /* @__PURE__ */ Object.keys(tactile) as TactileName[];
