/*!
 * sonics/haptics — the half of a UI sound you feel.
 *
 *   import { feel } from "sonics/haptics";
 *   button.onclick = () => feel("success");   // the sound and its haptic, one call
 *
 * A separate entry point: the core stays audio-only, and you only pay for
 * this if you import it. Two mechanisms, picked by feature detection:
 *
 *   - `navigator.vibrate` — Android. A pattern becomes one on/off list;
 *     intensity is approximated by pulse-width modulation.
 *   - a hidden `<input type="checkbox" switch>` — iOS 18+. Safari ticks the
 *     Taptic Engine when a switch is toggled, and clicking its `<label>`
 *     toggles it. One tick, one strength; a pattern is a train of ticks.
 *
 * Both tricks, and the timings marked below, come from web-haptics by Lochie
 * Axon (https://github.com/lochie/web-haptics, MIT). They are reimplemented
 * here rather than depended on, because sonics has no dependencies.
 *
 * License: MIT.
 */

import { play, resolve, type PlayOptions, type Pulse, type Sound, type SoundInput } from "sonics";
import { patterns, pulseStarts, type PatternName } from "./patterns";

export { patterns, pulseStarts };
export type { PatternName, Pulse };

/**
 * Anything `haptic()` can fire:
 *
 * - a number — one pulse of that many milliseconds;
 * - `number[]` — `navigator.vibrate` style: on, off, on, off… in ms;
 * - `Pulse[]` — durations with intensities and delays;
 * - a sound (a name, an encoded string or a spec) — that sound's haptic;
 * - one of the pattern names: `"light"`, `"rigid"`, `"selection"`…
 */
export type HapticInput = number | readonly number[] | readonly Pulse[] | PatternName | SoundInput;

export interface HapticOptions {
  /** Delay before the pattern starts, in **seconds** (as in `PlayOptions`). */
  when?: number;
  /** Compress or stretch the pattern's timing, as `PlayOptions.rate` does. */
  rate?: number;
}

export interface FeelOptions extends PlayOptions {
  /**
   * Which haptic goes with the sound. Default: the sound's own — its `haptic`
   * field, or a pattern derived from its ticks. Pass anything `haptic()`
   * accepts to choose another, or `false` for none.
   */
  haptic?: HapticInput | false;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
const own = <T extends object>(o: T, k: PropertyKey): k is keyof T =>
  Object.prototype.hasOwnProperty.call(o, k);

// ---------------------------------------------------------------------------
// From a sound to its haptic
// ---------------------------------------------------------------------------

const MERGE_MS = 12; // ticks closer than this are layers of one strike
const MAX_PULSES = 8;

/**
 * The haptic that belongs to a sound: its `haptic` field if it has one,
 * otherwise a pattern read off its ticks — one pulse per strike, starting
 * exactly where the tick starts, as strong as the tick is loud and as long as
 * it rings.
 *
 * Throws on a name that is not a sound, like `resolve()`.
 */
export function hapticOf(sound: SoundInput): readonly Pulse[] {
  const spec = resolve(sound);
  return spec.haptic ?? derive(spec);
}

function derive(spec: Sound): Pulse[] {
  const volume = spec.volume ?? 0.9;
  const strikes: { at: number; ms: number; power: number }[] = [];
  const ticks = spec.ticks
    .map((t) => ({
      at: (t.at ?? 0) * 1000,
      // a 3 ms click is the shortest pulse a motor will answer; a long chime
      // is still a tap, not a rumble
      ms: clamp(Math.round((t.decay ?? 0.0032) * 2500), 10, 60),
      power: clamp((t.gain ?? 0.5) * volume * 1.5, 0.2, 1),
    }))
    .filter((t) => t.at >= 0 && t.power === t.power)
    .sort((a, b) => a.at - b.at);

  for (const t of ticks) {
    const last = strikes[strikes.length - 1];
    if (last && t.at - last.at < MERGE_MS) {
      last.ms = Math.max(last.ms, t.ms);
      last.power = Math.max(last.power, t.power);
    } else if (strikes.length < MAX_PULSES) {
      strikes.push({ ...t });
    }
  }
  return assemble(
    strikes.map((s) => s.at),
    strikes.map((s) => s.ms),
    strikes.map((s) => Math.round(s.power * 100) / 100)
  );
}

/** Build a pattern from onsets: each pulse is trimmed to end before the next begins. */
function assemble(
  starts: number[],
  durations: number[],
  intensities: (number | undefined)[]
): Pulse[] {
  const pulses: Pulse[] = [];
  let end = 0;
  for (let i = 0; i < starts.length; i++) {
    const room = i + 1 < starts.length ? starts[i + 1] - starts[i] - 4 : Infinity;
    const duration = Math.max(1, Math.min(durations[i], room));
    const pulse: Pulse = { duration };
    if (intensities[i] !== undefined) pulse.intensity = intensities[i];
    if (starts[i] > end) pulse.delay = starts[i] - end;
    pulses.push(pulse);
    end = starts[i] + duration;
  }
  return pulses;
}

/** Move a pattern in time the way `rate` and `when` move its sound: onsets follow, pulse lengths stay. */
function retime(pulses: readonly Pulse[], opts: HapticOptions): readonly Pulse[] {
  const rate =
    opts.rate !== undefined && opts.rate > 0 && Number.isFinite(opts.rate) ? opts.rate : 1;
  const wait = Math.max(0, opts.when || 0) * 1000;
  if (rate === 1 && !wait) return pulses;
  return assemble(
    pulseStarts(pulses).map((t) => t / rate + wait),
    pulses.map((p) => p.duration),
    pulses.map((p) => p.intensity)
  );
}

function pulsesOf(input: HapticInput): readonly Pulse[] {
  if (typeof input === "number") return [{ duration: input }];
  if (Array.isArray(input)) {
    if (typeof input[0] !== "number") return input as readonly Pulse[];
    const out: Pulse[] = [];
    for (let i = 0; i < input.length; i += 2) {
      out.push(i ? { delay: input[i - 1] as number, duration: input[i] } : { duration: input[i] });
    }
    return out;
  }
  if (typeof input !== "string") return hapticOf(input as Sound);
  // A name means what it means to play(): the sound registered under it. The
  // pattern table answers for the names that are not sounds.
  try {
    return hapticOf(input);
  } catch (err) {
    if (own(patterns, input)) return patterns[input];
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Android and friends — navigator.vibrate
// ---------------------------------------------------------------------------

// A vibration motor is on or off. Intensity is faked by switching it fast:
// within each 20 ms cycle it runs for `intensity` of the time. (The cycle
// length is web-haptics'.)
const PWM_CYCLE = 20;

/**
 * Flatten a pattern into `navigator.vibrate`'s list: on, off, on, off… in
 * whole milliseconds. Exported so you can see — or test — what a pattern
 * turns into.
 */
export function toVibrate(pulses: readonly Pulse[]): number[] {
  // collect in float ms, alternating on/off; a leading gap needs a 0 ms "on" first
  const out: number[] = [];
  const on = (ms: number): void => {
    if (ms <= 0) return;
    if (out.length % 2) out[out.length - 1] += ms;
    else out.push(ms);
  };
  const off = (ms: number): void => {
    if (ms <= 0) return;
    if (!out.length) out.push(0, ms);
    else if (out.length % 2) out.push(ms);
    else out[out.length - 1] += ms;
  };

  for (const p of pulses) {
    off(p.delay ?? 0);
    const intensity = clamp(p.intensity ?? 1, 0, 1);
    if (intensity >= 1) on(p.duration);
    else if (intensity <= 0) off(p.duration);
    else {
      for (let left = p.duration; left > 0; left -= PWM_CYCLE) {
        const span = Math.min(PWM_CYCLE, left);
        const run = Math.max(1, Math.round(span * intensity));
        on(run);
        off(span - run);
      }
    }
  }
  if (out.length % 2 === 0) out.pop(); // a trailing gap is nothing
  if (out.length === 1 && !out[0]) out.pop(); // …and neither is a pattern that never ran

  // round the boundaries, not the segments, so a long pattern does not drift
  let exact = 0;
  let whole = 0;
  return out.map((ms) => {
    exact += ms;
    const edge = Math.round(exact);
    const step = edge - whole;
    whole = edge;
    return step;
  });
}

// ---------------------------------------------------------------------------
// iOS — the switch
// ---------------------------------------------------------------------------

// One click of the label is one tick. A pulse becomes a tick at its onset,
// and a long or strong pulse a train of them: every 16 ms at full intensity,
// stretching to every 200 ms as it fades. (Those two numbers are
// web-haptics'.)
const TICK_MIN = 16;
const TICK_RANGE = 184;
// Since Safari 18.4 WebKit only ticks while it is handling a user gesture,
// and it hands that gesture on to timers for one second from the gesture's
// start (WebCore: CheckboxInputType / UserGestureToken). Nothing after that
// can tick, so nothing after that is scheduled.
const GESTURE_MS = 1000;
const MAX_TICKS = 64;

/** The moments, in ms, at which the iOS path ticks for a pattern. */
export function toTicks(pulses: readonly Pulse[]): number[] {
  const at: number[] = [];
  const starts = pulseStarts(pulses);
  pulses.forEach((p, i) => {
    const intensity = clamp(p.intensity ?? 1, 0, 1);
    if (intensity <= 0) return;
    const every = TICK_MIN + (1 - intensity) * TICK_RANGE;
    for (let x = 0; x === 0 || x < p.duration; x += every) {
      const t = Math.round(starts[i] + x); // timers count whole milliseconds
      if (t < GESTURE_MS && at.length < MAX_TICKS) at.push(t);
    }
  });
  return at;
}

let _label: HTMLLabelElement | null = null;
let _timers: ReturnType<typeof setTimeout>[] = [];

function switchLabel(): HTMLLabelElement | null {
  if (_label && _label.isConnected) return _label;
  const host = document.body || document.documentElement;
  if (!host) return null;

  const label = document.createElement("label");
  label.setAttribute("aria-hidden", "true");
  label.style.display = "none";

  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("switch", "");
  input.tabIndex = -1;
  // page-wide resets (`input { appearance: none }`) must not stop it being a switch
  input.style.all = "initial";
  input.style.appearance = "auto";
  input.style.display = "none";

  label.appendChild(input);
  // our synthetic clicks are nobody else's business: keep them from bubbling
  // into the app's delegated click handlers
  label.addEventListener("click", (e) => e.stopPropagation());
  host.appendChild(label);
  return (_label = label);
}

function tick(pulses: readonly Pulse[]): boolean {
  const label = switchLabel();
  if (!label) return false;
  clearTicks();
  const times = toTicks(pulses);
  for (const t of times) {
    // The first tick is fired right here, inside the caller's gesture. The
    // rest are separate timers set from inside that gesture — not a chain —
    // because that is what WebKit forwards the gesture to.
    if (t <= 0) label.click();
    else _timers.push(setTimeout(() => label.click(), t));
  }
  return times.length > 0;
}

function clearTicks(): void {
  for (const id of _timers) clearTimeout(id);
  _timers = [];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

let _enabled = true;
let _vibratingUntil = 0; // when the pattern handed to navigator.vibrate will have finished

/** Turn haptics off (or back on) — the tactile counterpart of `setMuted`. */
export function setHapticsEnabled(on: boolean): void {
  _enabled = !!on;
  if (!_enabled) cancelHaptic();
}
export function isHapticsEnabled(): boolean {
  return _enabled;
}

/**
 * How this device would be asked to vibrate, if at all.
 *
 * - `"vibrate"` — `navigator.vibrate` exists. On a phone that is a real
 *   motor; desktop Chrome has the function too, and nothing happens.
 * - `"switch"` — no Vibration API, but `<input switch>` is supported: Safari
 *   17.4+. Only an iPhone on iOS 18+ actually ticks.
 * - `null` — neither (or not in a browser).
 *
 * This says a haptic can be *asked for*, not that one will be felt: the
 * browser does not tell a page whether the phone moved.
 */
export function hapticSupport(): "vibrate" | "switch" | null {
  if (typeof navigator === "undefined") return null;
  if (typeof navigator.vibrate === "function") return "vibrate";
  if (
    typeof document !== "undefined" &&
    typeof HTMLInputElement !== "undefined" &&
    "switch" in HTMLInputElement.prototype
  ) {
    return "switch";
  }
  return null;
}

const _warned = new Set<string>();
function complain(err: unknown): void {
  const line = `sonics: haptic() skipped — ${err instanceof Error ? err.message.replace(/^sonics: /, "") : err}`;
  if (_warned.has(line) || _warned.size >= 16) return;
  _warned.add(line);
  if (typeof console !== "undefined") console.warn(line);
}

function fire(input: HapticInput, opts: HapticOptions, quiet: boolean): boolean {
  try {
    if (!_enabled) return false;
    if (typeof document !== "undefined" && document.hidden) return false;
    const via = hapticSupport();
    if (!via) return false;
    const pulses = retime(pulsesOf(input), opts);
    if (!pulses.length) return false;
    if (via === "switch") return tick(pulses);
    const list = toVibrate(pulses);
    _vibratingUntil = now() + list.reduce((sum, ms) => sum + ms, 0);
    return navigator.vibrate(list);
  } catch (err) {
    if (!quiet) complain(err);
    return false;
  }
}

/**
 * Fire a haptic. Call it from a user gesture — a click or keydown handler —
 * because that is the only place a browser will honour it.
 *
 *   haptic();              // a medium tap
 *   haptic("rigid");       // a pattern by name
 *   haptic("click");       // the haptic of a sound
 *   haptic(12);            // 12 ms
 *   haptic([{ duration: 30, intensity: 0.5 }, { delay: 60, duration: 40 }]);
 *
 * A new pattern replaces one that is still running. Never throws; returns
 * whether the device was asked to do anything.
 */
export function haptic(input: HapticInput = "medium", opts: HapticOptions = {}): boolean {
  return fire(input, opts, false);
}

/** Stop a pattern that is still running. */
export function cancelHaptic(): void {
  clearTicks();
  // Only if one of ours is running: Chrome logs an intervention for any
  // vibrate() call made before the user has touched the page.
  const running = now() < _vibratingUntil;
  _vibratingUntil = 0;
  try {
    if (running) navigator.vibrate(0);
  } catch {
    /* gone, or not allowed — either way nothing is vibrating */
  }
}

/**
 * Play a sound and fire the haptic that belongs to it — one call, one event
 * for the ear and the hand.
 *
 *   feel("success");
 *   feel("toggleOn", { volume: 0.7 });
 *   feel(coin, { haptic: "rigid" });     // choose the pairing yourself
 *   feel("tick", { haptic: false });     // just the sound
 *
 * The sound and the haptic are muted separately (`setMuted` in the core,
 * `setHapticsEnabled` here), so a user with sound off still gets the tap.
 * Never throws.
 */
export function feel(sound: SoundInput, opts: FeelOptions = {}): void {
  const { haptic: paired, ...playOpts } = opts;
  if (paired !== false) {
    // The haptic first: on iOS its first tick has to happen inside the gesture.
    // If the name is unknown, play() below is the one that says so.
    const itsOwn = paired === undefined;
    fire(
      itsOwn ? sound : paired,
      { when: playOpts.when, rate: itsOwn ? playOpts.rate : 1 },
      itsOwn
    );
  }
  play(sound, playOpts);
}
