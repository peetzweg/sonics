/*!
 * sonics — tiny, dependency-free UI sounds you can feel.
 *
 * Synthesises pleasant microinteraction sounds at runtime with the Web Audio
 * API. No audio files, no dependencies. Every sound is a plain, serialisable
 * spec object, so you can design one, encode it to a string, share it, and
 * replay it anywhere.
 *
 * The physical model (per "tick"): a short burst of noise strikes a resonant
 * body (a band-pass filter), which rings at `freq` and decays in `decay`
 * seconds. Stack two ticks a few ms apart and you get the "press + release"
 * of a mechanical switch — the thing that makes a click feel tactile.
 *
 * Reverse-engineered from the ElevenLabs onboarding click. See README.
 * License: MIT.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A single impulse. All fields optional; sensible defaults are filled in. */
export interface Tick {
  /** Start time in seconds, relative to the sound's start. Default 0. */
  at?: number;
  /** Loudness of this tick, 0..1. Default 0.5. */
  gain?: number;
  /** Resonant frequency in Hz. Default 3120. */
  freq?: number;
  /** Band-pass Q — higher is more tonal/ringing. Default 7. */
  q?: number;
  /** Amplitude decay time constant in seconds. Default 0.0032. */
  decay?: number;
  /** Amount of noise-burst "breath", 0..1. Default 1. */
  noise?: number;
  /** Level of the pure resonant sine tail, 0..1. Default 0.6. */
  tail?: number;
  /** Level of the high attack transient / "tick", 0..1. Default 0.55. */
  bright?: number;
  /** High-partial frequency multiplier (freq * partial). Default 3.3. */
  partial?: number;
  /** Fade-in time in seconds. Default 0.0004 (0.4 ms) — just enough to
   *  avoid a hard digital edge. Raise it for pads, swells and breaths. */
  attack?: number;
  /** Shape of the fade-in. At a sub-millisecond attack the two are
   *  interchangeable; over a long swell "exp" rises the way the ear hears
   *  loudness (constant dB per second) while "linear" lurches in.
   *  Default "linear". */
  curve?: "linear" | "exp";
  /** Oscillator shape for the tail and partial. Default "sine". */
  wave?: OscillatorType;
  /** Filter type for the noise burst. Default "bandpass". */
  filter?: BiquadFilterType;
  /** If set, the tail glides from `freq` to this frequency (Hz). */
  glideTo?: number;
  /** How long the glide takes, in seconds. Defaults to the tick's `decay`. */
  glideTime?: number;
  /** How much longer the resonant tail rings than the noise body — a struck
   *  body keeps ringing after the strike itself is over. Default 1.25.
   *  Set to 1 for a plain tone whose decay means exactly what it says. */
  ring?: number;
}

/**
 * A soft feedback-delay tail applied to the whole sound. A short delay fed
 * back through a low-pass — the "air" that makes a chime sound like it is in
 * a room rather than in a wire.
 */
export interface Shimmer {
  /** Delay time in seconds. */
  delay: number;
  /** Feedback amount, 0..1. Higher rings longer. */
  feedback: number;
  /** Wet level mixed back in, 0..1. */
  wet: number;
  /** Low-pass cutoff inside the feedback loop (Hz) — each repeat gets darker. */
  lowpass: number;
}

/**
 * One pulse of a haptic pattern: the motor runs for `duration`, at
 * `intensity`, after `delay` of stillness.
 *
 * Unlike everything else in a spec these are **milliseconds**, not seconds —
 * it is the shape `navigator.vibrate` thinks in, and the same shape
 * web-haptics (https://github.com/lochie/web-haptics) uses, so a pattern can
 * be handed to either library unchanged.
 */
export interface Pulse {
  /** How long the pulse lasts, in ms. */
  duration: number;
  /** Strength, 0..1. Default 1. */
  intensity?: number;
  /** Stillness before this pulse, in ms. Default 0. */
  delay?: number;
}

/** A complete sound: master volume plus one or more ticks. */
export interface Sound {
  /** Master gain for the whole sound. Default 0.9. */
  volume?: number;
  ticks: Tick[];
  /** Optional feedback-delay tail applied to the whole sound. */
  shimmer?: Shimmer;
  /**
   * The sound's tactile half: the haptic pattern that belongs to it. The core
   * never reads this — `feel()` from `sonics/haptics` does, and falls back to
   * a pattern derived from the ticks when it is missing.
   */
  haptic?: readonly Pulse[];
  /** Optional label, purely for humans. */
  name?: string;
}

export interface PlayOptions {
  /** Per-play volume multiplier. Default 1. */
  volume?: number;
  /** Playback rate, like a tape: every frequency × rate, every time ÷ rate.
   *  2 is an octave up and half as long. Must be positive. Default 1. */
  rate?: number;
  /** 0..1 — random pitch/gain jitter so repeats aren't identical. Default 0. */
  humanize?: number;
  /** Delay before playing, in seconds. Default 0. */
  when?: number;
}

export interface RenderOptions {
  sampleRate?: number;
  /** Playback rate, as in `PlayOptions.rate`. Default 1. */
  rate?: number;
  /** Extra silence appended after the sound, in seconds. Default 0.02. */
  tail?: number;
}

export type SoundInput = Sound | PresetName | (string & {});

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export const DEFAULT_TICK: Required<Omit<Tick, "glideTo" | "glideTime">> = {
  at: 0,
  gain: 0.5,
  freq: 3120,
  q: 7,
  decay: 0.0032,
  noise: 1,
  tail: 0.6,
  bright: 0.55,
  partial: 3.3,
  attack: 0.0004,
  curve: "linear",
  wave: "sine",
  filter: "bandpass",
  ring: 1.25,
};

const FLOOR = 0.0001; // exponential ramps can't reach 0
const NOISE_SECONDS = 0.5; // shared noise buffer — long enough for slow beds
const BRIGHT_SECONDS = 0.004; // how long the high attack transient lasts

// ---------------------------------------------------------------------------
// Engine — one shared, lazily-created AudioContext
// ---------------------------------------------------------------------------

type Ctor = typeof AudioContext;

/** Looked up on demand, never at import: safe under SSR, and it finds a
 *  context that only appears later (a polyfill, a test harness). */
function ctor(): Ctor | null {
  const g = globalThis as typeof globalThis & { webkitAudioContext?: Ctor };
  return g.AudioContext || g.webkitAudioContext || null;
}
const win = (): Window | null => (typeof window !== "undefined" ? window : null);
const doc = (): Document | null => (typeof document !== "undefined" ? document : null);
const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
const noop = (): void => {};

let _ctx: AudioContext | null = null;
let _master: GainNode | null = null;
let _noiseBuf: AudioBuffer | null = null;
let _muted = false;
let _volume = 1;
let _armed = false; // armAutoUnlock() was called
let _listening = false; // the gesture listeners are attached right now
let _everRan = false; // the context has been running at least once
let _watching = false; // the page-lifecycle listeners are attached

/** Is the Web Audio API available in this environment? */
export function isSupported(): boolean {
  return !!ctor();
}

/** Get (or lazily create) the shared AudioContext + master gain node. */
export function context(): AudioContext {
  const AC = ctor();
  if (!AC) throw new Error("sonics: Web Audio API not available");
  if (_ctx && _ctx.state === "closed") _ctx = null; // a closed context never comes back
  if (!_ctx) {
    const ctx = (_ctx = new AC());
    _master = ctx.createGain();
    _master.gain.value = _muted ? 0 : _volume;
    softClip(ctx, _master, ctx.destination);
    _noiseBuf = whiteNoise(ctx, NOISE_SECONDS);
    _voices.clear();
    _ran = false;
    ctx.addEventListener("statechange", settle);
    watchPage();
  }
  return _ctx;
}

/**
 * Start (or restart) audio. Browsers keep a context "suspended" until a user
 * gesture, and iOS parks it in "interrupted" after a phone call, Siri, or a
 * trip to another app — this resumes from any of those.
 *
 * Call it from a click/keydown, or call `armAutoUnlock()` once and forget
 * about it. Safe to call often, and safe where there is no Web Audio at all.
 * The promise never rejects; outside a gesture it may simply not settle until
 * the browser lets audio start.
 */
export function unlock(): Promise<void> {
  if (!ctor()) return Promise.resolve();
  try {
    const ctx = context();
    if (ctx.state === "running") return Promise.resolve();
    return Promise.resolve(ctx.resume()).then(settle, noop);
  } catch {
    return Promise.resolve();
  }
}

/** Runs whenever the context may have changed state. */
function settle(): void {
  const ctx = _ctx;
  if (!ctx) return;
  if (ctx.state === "running") {
    _everRan = true;
    listen(false);
    flush(ctx);
  } else if (_armed && ctx.state !== "closed") {
    listen(true); // suspended or interrupted again: wait for the next gesture
  }
}

// The events that can start audio. HTML's "activation triggering input
// events" are keydown, mousedown, pointerup (touch/pen) and touchend —
// *not* touchstart or a touch pointerdown, so listening for those on a phone
// unlocks nothing. `click` is not on HTML's list but always follows one that
// is, and WebKit treats it as a gesture in its own right.
const GESTURES = ["keydown", "mousedown", "pointerup", "touchend", "click"] as const;
// capture: an app handler calling stopPropagation() must not keep audio locked
const CAPTURE = { capture: true, passive: true } as const;
const onGesture = (e: Event): void => {
  if ((e as KeyboardEvent).key !== "Escape") void unlock(); // Esc is not an activation
};

function listen(on: boolean): void {
  const w = win();
  if (!w || on === _listening) return;
  _listening = on;
  for (const type of GESTURES) {
    if (on) w.addEventListener(type, onGesture, CAPTURE);
    else w.removeEventListener(type, onGesture, CAPTURE);
  }
}

/**
 * Unlock audio on the user's first real gesture, so the first sound you play
 * is not the one that pays for starting the context.
 *
 * The listeners stay until the context is actually running — a first event
 * the browser does not count (a scroll, the Escape key) costs nothing — and
 * they come back if the context is later suspended or interrupted.
 */
export function armAutoUnlock(): void {
  if (_armed || !win()) return;
  _armed = true;
  if (!_ctx || _ctx.state !== "running") listen(true);
}

/** Coming back from another app, a lock screen or the back/forward cache,
 *  iOS can leave the context "interrupted" or "suspended". Once audio has
 *  been unlocked, resuming it needs no fresh gesture — so try. */
function watchPage(): void {
  const w = win();
  const d = doc();
  if (_watching || !w || !d) return;
  _watching = true;
  const wake = (): void => {
    if (_everRan && !d.hidden) void unlock();
  };
  d.addEventListener("visibilitychange", wake);
  w.addEventListener("pageshow", wake);
}

/** The session types of the Audio Session API (https://w3c.github.io/audio-session/). */
export type AudioSessionType =
  "auto" | "ambient" | "transient" | "transient-solo" | "playback" | "play-and-record";

/**
 * Tell the browser what kind of audio this *page* plays (Safari 16.4+,
 * `navigator.audioSession`). For an app whose only audio is UI sound, pin it:
 *
 *   setAudioSession("ambient");
 *
 * "ambient" maps to iOS's ambient category: the sounds mix with whatever the
 * user is listening to instead of pausing or ducking it, and they obey the
 * ring/silent switch.
 *
 * sonics does not do this for you, because the setting belongs to the whole
 * page, not to sonics. Left on the default "auto", WebKit already treats a
 * page that only uses Web Audio as ambient — but the moment an <audio> or
 * <video> element is audible it switches the page to "playback", which
 * silences other apps and ignores the silent switch. Pinning "ambient" stops
 * that; it also means a video on the same page falls silent when the phone
 * is on silent, which is why it is your call.
 *
 * Returns whether the type took effect. `false` everywhere the API does not
 * exist (Chrome, Firefox, Safari before 16.4) — nothing breaks, and those
 * browsers mix Web Audio with other apps anyway.
 */
export function setAudioSession(type: AudioSessionType): boolean {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  const session = (nav as { audioSession?: { type: string } } | undefined)?.audioSession;
  if (!session) return false;
  try {
    session.type = type;
    return session.type === type; // WebKit ignores the setter in some embedded frames
  } catch {
    return false;
  }
}

/** Mute everything: nothing new plays, and whatever is still ringing fades out. */
export function setMuted(m: boolean): void {
  _muted = !!m;
  level();
}
export function isMuted(): boolean {
  return _muted;
}

/** Master volume, 0..1 (or higher). Applied to every sound. */
export function setVolume(v: number): void {
  _volume = Math.max(0, +v || 0);
  level();
}
export function getVolume(): number {
  return _volume;
}

/** Move the master gain to where it should be — over ~30 ms, because a step
 *  in gain while a sound is ringing is itself a click. */
function level(): void {
  if (!_ctx || !_master || _ctx.state === "closed") return;
  const gain = _master.gain;
  const t = _ctx.currentTime;
  gain.cancelScheduledValues(t);
  gain.setTargetAtTime(_muted ? 0 : _volume, t, 0.01);
}

// The destination hard-clips at ±1. One sound peaks well under that, but a
// burst landing on the same instant can add up past it, and a hard clip on a
// click is a crackle. So the master bus ends in a soft clipper: exactly
// linear up to KNEE — a sound on its own passes through untouched — then
// easing into ±1 instead of slamming into it. A waveshaper adds no latency.
const KNEE = 0.7;
const HEADROOM = 4; // the curve covers sums up to ±4

function softClip(ctx: BaseAudioContext, src: AudioNode, dest: AudioNode): void {
  const half = 2048; // an odd-length table, so silence maps to exactly 0
  const curve = new Float32Array(2 * half + 1);
  for (let i = 0; i < curve.length; i++) {
    const x = ((i - half) / half) * HEADROOM;
    const over = Math.abs(x) - KNEE;
    curve[i] = over <= 0 ? x : Math.sign(x) * (KNEE + (1 - KNEE) * Math.tanh(over / (1 - KNEE)));
  }
  const scale = ctx.createGain();
  scale.gain.value = 1 / HEADROOM; // the shaper reads its table over -1..1
  const shaper = ctx.createWaveShaper();
  shaper.curve = curve;
  src.connect(scale).connect(shaper).connect(dest);
}

function whiteNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(
    1,
    Math.max(1, Math.floor(ctx.sampleRate * seconds)),
    ctx.sampleRate
  );
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

// ---------------------------------------------------------------------------
// Synthesis — the whole physical model lives here
// ---------------------------------------------------------------------------

function scheduleTick(
  ctx: BaseAudioContext,
  dest: AudioNode,
  start: number,
  raw: Tick,
  noiseBuf: AudioBuffer,
  rate = 1
): void {
  const t = { ...DEFAULT_TICK, ...raw };
  // `rate` is tape speed: every frequency × rate, every time × k.
  const k = 1 / rate;
  const freq = t.freq * rate;
  const decay = t.decay * k;
  const t0 = start + t.at * k;
  // Envelopes: rise over `attack`, then decay to silence. `decay` is measured
  // from the tick's start, so a long attack eats into it rather than
  // stretching the tick — the tick's length is what you asked for.
  const atk = Math.max(FLOOR, t.attack * k);
  const rise = (g: GainNode, to: number, at: number, over: number) => {
    if (t.curve === "exp") {
      g.gain.setValueAtTime(FLOOR, at);
      g.gain.exponentialRampToValueAtTime(Math.max(FLOOR * 2, to), at + over);
    } else {
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(to, at + over);
    }
  };
  const bodyEnd = t0 + Math.max(atk + FLOOR, decay);
  const tailEnd = t0 + Math.max(atk + FLOOR, decay * t.ring);

  // 1. impulse → resonant body: noise burst through a band-pass filter.
  if (t.noise > 0) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true; // slow beds outrun a single pass of the buffer
    const bp = ctx.createBiquadFilter();
    bp.type = t.filter;
    bp.frequency.value = freq;
    bp.Q.value = t.q;
    const g = ctx.createGain();
    rise(g, t.gain * t.noise, t0, atk);
    g.gain.exponentialRampToValueAtTime(FLOOR, bodyEnd);
    src.connect(bp).connect(g).connect(dest);
    src.start(t0);
    src.stop(bodyEnd + 0.02);
  }

  // 2. pure resonant tail: a sine at the resonant frequency (the bright
  //    horizontal line you see on the spectrogram).
  if (t.tail > 0) {
    const osc = ctx.createOscillator();
    osc.type = t.wave;
    osc.frequency.setValueAtTime(freq, t0);
    if (t.glideTo !== undefined && t.glideTo > 0) {
      const glide = Math.max(FLOOR, (t.glideTime ?? t.decay) * k);
      osc.frequency.exponentialRampToValueAtTime(t.glideTo * rate, t0 + glide);
    }
    const g = ctx.createGain();
    rise(g, t.gain * t.tail, t0, atk);
    g.gain.exponentialRampToValueAtTime(FLOOR, tailEnd);
    osc.connect(g).connect(dest);
    osc.start(t0);
    osc.stop(tailEnd + 0.02);
  }

  // 3. high attack transient: the crisp "tick" on top.
  if (t.bright > 0) {
    const osc = ctx.createOscillator();
    osc.type = t.wave;
    osc.frequency.value = freq * t.partial;
    const g = ctx.createGain();
    const end = t0 + atk * 0.75 + BRIGHT_SECONDS * k;
    rise(g, t.gain * 0.3 * t.bright, t0, atk * 0.75);
    g.gain.exponentialRampToValueAtTime(FLOOR, end);
    osc.connect(g).connect(dest);
    osc.start(t0);
    osc.stop(end + 0.02);
  }
}

// ---------------------------------------------------------------------------
// Shimmer — a short feedback delay, low-passed, that gives a sound some air
// ---------------------------------------------------------------------------

function attachShimmer(
  ctx: BaseAudioContext,
  src: AudioNode,
  dest: AudioNode,
  s: Shimmer,
  rate = 1
): [DelayNode, BiquadFilterNode, GainNode, GainNode] {
  const delay = ctx.createDelay(1);
  delay.delayTime.value = shimmerDelay(s, rate);

  const damp = ctx.createBiquadFilter();
  damp.type = "lowpass";
  damp.frequency.value = s.lowpass * rate;

  const fb = ctx.createGain();
  fb.gain.value = Math.min(0.95, Math.max(0, s.feedback)); // < 1 or it runs away

  const wet = ctx.createGain();
  wet.gain.value = Math.max(0, s.wet);

  src.connect(delay);
  delay.connect(damp);
  damp.connect(fb).connect(delay); // the loop
  damp.connect(wet).connect(dest);

  return [delay, damp, fb, wet];
}

/** The delay a shimmer actually runs at: the DelayNode holds at most 1 s. */
function shimmerDelay(s: Shimmer, rate: number): number {
  return Math.min(1, Math.max(0, s.delay / rate));
}

/** How long a shimmer keeps ringing before it drops below audibility. */
function shimmerDuration(s: Shimmer | undefined, rate: number): number {
  if (!s || s.feedback <= 0 || s.wet <= 0) return 0;
  const fb = Math.min(0.95, s.feedback);
  return shimmerDelay(s, rate) * (1 + Math.ceil(Math.log(FLOOR) / Math.log(fb)));
}

/**
 * How long a spec sounds at a given rate, in seconds — exactly what
 * `scheduleTick` and `attachShimmer` schedule, so the offline render is long
 * enough and a live voice is not released while it still rings.
 */
function specDuration(spec: Sound, rate = 1): number {
  const k = 1 / rate;
  let end = 0;
  for (const raw of spec.ticks ?? []) {
    const t = { ...DEFAULT_TICK, ...raw };
    // the noise body lasts `decay`, the tail `decay * ring`; either may be off
    const body = t.noise > 0 ? t.decay : 0;
    const tail = t.tail > 0 ? t.decay * t.ring : 0;
    end = Math.max(end, (t.at + Math.max(t.attack, body, tail)) * k + 0.03);
  }
  return (end || 0.05) + shimmerDuration(spec.shimmer, rate);
}

/** A usable rate: positive and finite, or 1. */
function tapeSpeed(rate: number | undefined): number {
  return rate !== undefined && rate > 0 && Number.isFinite(rate) ? rate : 1;
}

// ---------------------------------------------------------------------------
// Public play API
// ---------------------------------------------------------------------------

// A sound asked for while the context is not running waits for it — but not
// for long. Feedback that arrives a quarter of a second late is no longer
// feedback, and a queue of stale clicks must never burst out at once.
const STALE_MS = 250;
// Except the very first time the context starts: an iPhone waking its audio
// from cold, or a Bluetooth headset, can take longer than that, and the first
// tap would be silent. A sound asked for later (`when`) waits that much longer.
const FIRST_STALE_MS = 1000;
let _ran = false;
const MAX_PENDING = 8;
const LEAD = 0.005; // seconds of scheduling headroom, so an attack is never cut

interface Pending {
  spec: Sound;
  opts: PlayOptions;
  asked: number;
}
let _pending: Pending[] = [];

// Every play() is a voice: a handful of nodes that live until the sound has
// rung out. Holding a key down or scrubbing a list can ask for hundreds a
// second, so there is a ceiling on how many ring at once. Past it, of the
// voices ringing while the new one would, the one that ends soonest (the one
// that has mostly decayed already) is faded out to make room. A voice
// scheduled for later doesn't count against one ringing now: a jingle of
// twenty notes laid out ahead keeps all twenty.
const MAX_VOICES = 16;

interface Voice {
  nodes: AudioNode[];
  /** The gains its sound leaves through: the bus and, if any, the shimmer's wet. */
  outs: AudioParam[];
  timer: ReturnType<typeof setTimeout>;
  /** When it starts and has rung out, on the context's clock. */
  start: number;
  end: number;
}
const _voices = new Set<Voice>(); // in insertion order: the first is the oldest

function release(voice: Voice): void {
  _voices.delete(voice);
  clearTimeout(voice.timer);
  for (const n of voice.nodes) {
    try {
      n.disconnect();
    } catch {
      /* already gone */
    }
  }
}

function steal(ctx: AudioContext, voice: Voice): void {
  _voices.delete(voice);
  clearTimeout(voice.timer);
  // ~20 ms to silence: cutting it dead would click
  for (const out of voice.outs) out.setTargetAtTime(0, ctx.currentTime, 0.004);
  voice.timer = setTimeout(() => release(voice), 40);
}

function flush(ctx: AudioContext): void {
  const due = _pending;
  _pending = [];
  if (doc()?.hidden) return;
  const t = now();
  const grace = _ran ? STALE_MS : FIRST_STALE_MS;
  _ran = true;
  for (const p of due) {
    if (t - p.asked > grace + Math.max(0, p.opts.when || 0) * 1000) continue;
    try {
      schedule(ctx, p.spec, p.opts);
    } catch (err) {
      complain(p.spec, err);
    }
  }
}

// One console line per distinct problem, not one per click.
const _warned = new Set<string>();
function complain(sound: SoundInput, err: unknown): void {
  const what = typeof sound === "string" ? `"${sound.slice(0, 48)}"` : "a spec";
  const why = err instanceof Error ? err.message.replace(/^sonics: /, "") : String(err);
  const line = `sonics: play() skipped ${what} — ${why}`;
  if (_warned.has(line) || _warned.size >= 32) return;
  _warned.add(line);
  if (typeof console !== "undefined") console.warn(line);
}

/**
 * Play a sound now. `sound` is a spec, a preset name, or an encoded string.
 *
 * Never throws: it is called from click handlers, and a sound is never worth
 * a broken button. A name nobody registered, a mangled string or a spec the
 * browser rejects logs one `console.warn` and stays silent. Use `resolve()`
 * when you want the error instead.
 */
export function play(sound: SoundInput, opts: PlayOptions = {}): void {
  try {
    if (_muted || !ctor()) return;
    if (doc()?.hidden) return; // don't play in background tabs

    const spec = resolve(sound);
    if (!spec.ticks.length) return;

    const ctx = context();
    if (ctx.state === "running") {
      schedule(ctx, spec, opts);
      return;
    }
    // Suspended, or interrupted (iOS). Scheduling against a stopped clock
    // means the sound lands whenever the clock happens to restart, so ask for
    // a resume and schedule against the running clock once it is there.
    if (_pending.push({ spec, opts, asked: now() }) > MAX_PENDING) _pending.shift();
    void unlock();
  } catch (err) {
    complain(sound, err);
  }
}

function schedule(ctx: AudioContext, spec: Sound, opts: PlayOptions): void {
  const { volume = 1, humanize = 0 } = opts;
  const rate = tapeSpeed(opts.rate);
  const wait = Math.max(0, opts.when || 0) + LEAD;

  const start = ctx.currentTime + wait;
  const end = start + specDuration(spec, rate);
  const ringing = [..._voices].filter((v) => v.start < end && v.end > start);
  if (ringing.length >= MAX_VOICES)
    steal(
      ctx,
      ringing.reduce((a, b) => (b.end < a.end ? b : a))
    );

  const bus = ctx.createGain();
  // Release the voice once it has rung out: the wait before it starts, plus
  // what was actually scheduled at this rate, plus a little slack. Armed
  // first, so a spec the browser rejects half-way cannot leak its nodes.
  const voice: Voice = {
    nodes: [bus],
    outs: [bus.gain],
    timer: setTimeout(() => release(voice), (end - start + wait + 0.1) * 1000 || 0),
    start,
    end,
  };
  _voices.add(voice);

  bus.gain.value = (spec.volume ?? 0.9) * volume;
  bus.connect(_master!);
  if (spec.shimmer) {
    const air = attachShimmer(ctx, bus, _master!, spec.shimmer, rate);
    voice.nodes.push(...air);
    voice.outs.push(air[3].gain);
  }

  const jitter = (amt: number) => 1 + (Math.random() * 2 - 1) * amt;

  for (const raw of spec.ticks) {
    let tick = raw;
    if (humanize > 0) {
      tick = {
        ...raw,
        freq: (raw.freq ?? DEFAULT_TICK.freq) * jitter(0.03 * humanize),
        gain: (raw.gain ?? DEFAULT_TICK.gain) * jitter(0.12 * humanize),
      };
    }
    scheduleTick(ctx, bus, start, tick, _noiseBuf!, rate);
  }
}

/**
 * How long a sound lasts, in seconds, from its start until it has rung out
 * (shimmer included) — for lining an animation up with it.
 * Throws on a name or string that is not a sound, like `resolve()`.
 */
export function duration(sound: SoundInput, opts: Pick<PlayOptions, "rate"> = {}): number {
  return specDuration(resolve(sound), tapeSpeed(opts.rate));
}

/** Returns a bound trigger function for a sound. */
export function sound(soundOrName: SoundInput, opts?: PlayOptions): () => void {
  return () => play(soundOrName, opts);
}

// ---------------------------------------------------------------------------
// Offline render + WAV export (bake a spec into a file if you prefer)
// ---------------------------------------------------------------------------

/** Render a spec to a mono AudioBuffer without playing it. */
export async function render(sound: SoundInput, opts: RenderOptions = {}): Promise<AudioBuffer> {
  const { sampleRate = 44100, tail = 0.02 } = opts;
  const rate = tapeSpeed(opts.rate);
  const spec = resolve(sound);
  const dur = specDuration(spec, rate) + tail;
  const g = globalThis as typeof globalThis & {
    webkitOfflineAudioContext?: typeof OfflineAudioContext;
  };
  const OAC = g.OfflineAudioContext || g.webkitOfflineAudioContext;
  if (!OAC) throw new Error("sonics: OfflineAudioContext not available");
  const off = new OAC(1, Math.ceil(sampleRate * dur), sampleRate);
  const nb = whiteNoise(off, NOISE_SECONDS);
  const bus = off.createGain();
  bus.gain.value = spec.volume ?? 0.9;
  bus.connect(off.destination);
  if (spec.shimmer) attachShimmer(off, bus, off.destination, spec.shimmer, rate);
  for (const raw of spec.ticks) scheduleTick(off, bus, 0.001, raw, nb, rate);
  return off.startRendering();
}

/** Render a spec and return a 16-bit PCM WAV Blob you can download. */
export async function toWav(sound: SoundInput, opts?: RenderOptions): Promise<Blob> {
  return encodeWav(await render(sound, opts));
}

function encodeWav(buffer: AudioBuffer): Blob {
  const ch = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const n = ch.length;
  const ab = new ArrayBuffer(44 + n * 2);
  const dv = new DataView(ab);
  const ws = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i));
  };
  ws(0, "RIFF");
  dv.setUint32(4, 36 + n * 2, true);
  ws(8, "WAVE");
  ws(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 1, true); // mono
  dv.setUint32(24, sr, true);
  dv.setUint32(28, sr * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  ws(36, "data");
  dv.setUint32(40, n * 2, true);
  let off = 44;
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, ch[i]));
    dv.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    off += 2;
  }
  return new Blob([ab], { type: "audio/wav" });
}

// ---------------------------------------------------------------------------
// Encode / decode — share a sound as a compact string
// ---------------------------------------------------------------------------

/** Encode a spec to a URL-safe string you can save, share, or put in a link. */
export function encode(spec: Sound): string {
  const json = JSON.stringify(spec);
  // btoa handles Latin-1; the escape dance makes it UTF-8 safe.
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Decode a string produced by `encode` back into a spec. Throws if it is not one. */
export function decode(str: string): Sound {
  let spec: unknown;
  try {
    const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
    spec = JSON.parse(decodeURIComponent(escape(atob(b64))));
  } catch {
    /* not base64, not UTF-8 or not JSON — reported below */
  }
  if (!isSound(spec)) throw new Error("sonics: not an encoded sound");
  return spec;
}

function isSound(x: unknown): x is Sound {
  return !!x && typeof x === "object" && Array.isArray((x as Sound).ticks);
}

// ---------------------------------------------------------------------------
// Presets — tasteful defaults. All are plain specs; copy and tweak freely.
// ---------------------------------------------------------------------------

export const presets = {
  /** The ElevenLabs-style double click: two ticks, the release slightly louder. */
  click: {
    volume: 0.9,
    ticks: [
      { at: 0, gain: 0.5, freq: 3120, q: 7, decay: 0.0032 },
      { at: 0.0276, gain: 0.66, freq: 3120, q: 7, decay: 0.0032 },
    ],
  },
  /** A single soft tap — lighter than a full click. */
  tap: {
    volume: 0.8,
    ticks: [{ at: 0, gain: 0.55, freq: 2600, q: 6, decay: 0.004, bright: 0.4 }],
  },
  /** Tiny, dry — good for list/keyboard ticks. */
  tick: {
    volume: 0.7,
    ticks: [{ at: 0, gain: 0.4, freq: 4200, q: 9, decay: 0.0018, tail: 0.3, bright: 0.7 }],
  },
  /** Rounder, lower — a "pop". */
  pop: {
    volume: 0.9,
    ticks: [{ at: 0, gain: 0.6, freq: 1400, q: 5, decay: 0.006, bright: 0.25, tail: 0.8 }],
  },
  /** Two ticks rising in pitch = "on". */
  toggleOn: {
    volume: 0.85,
    ticks: [
      { at: 0, gain: 0.45, freq: 2600, q: 7, decay: 0.003 },
      { at: 0.03, gain: 0.6, freq: 3500, q: 7, decay: 0.0035 },
    ],
  },
  /** Two ticks falling in pitch = "off". */
  toggleOff: {
    volume: 0.85,
    ticks: [
      { at: 0, gain: 0.55, freq: 3200, q: 7, decay: 0.003 },
      { at: 0.03, gain: 0.45, freq: 2300, q: 7, decay: 0.0035 },
    ],
  },
  /** Gentle two-note rise for confirmations. */
  success: {
    volume: 0.85,
    ticks: [
      { at: 0, gain: 0.5, freq: 2637, q: 8, decay: 0.006, tail: 0.9, noise: 0.3 },
      { at: 0.09, gain: 0.55, freq: 3520, q: 8, decay: 0.008, tail: 0.9, noise: 0.3 },
    ],
  },
  /** Two low, close ticks for errors — dull, not harsh. */
  error: {
    volume: 0.85,
    ticks: [
      { at: 0, gain: 0.55, freq: 320, q: 4, decay: 0.02, tail: 0.9, noise: 0.2, bright: 0.05 },
      { at: 0.12, gain: 0.55, freq: 300, q: 4, decay: 0.02, tail: 0.9, noise: 0.2, bright: 0.05 },
    ],
  },
} satisfies Record<string, Sound>;

export type PresetName = keyof typeof presets;

// ---------------------------------------------------------------------------
// Registry — teach sonics extra names, so `play("chime")` works for your own
// sounds (and for add-on kits like `sonics/presets`).
// ---------------------------------------------------------------------------

const registry = new Map<string, Sound>();

/** Name one sound, or a whole kit at once. Names shadow the built-in presets. */
export function register(name: string, spec: Sound): void;
export function register(kit: Record<string, Sound>): void;
export function register(nameOrKit: string | Record<string, Sound>, spec?: Sound): void {
  if (typeof nameOrKit === "string") {
    if (spec) registry.set(nameOrKit, spec);
    return;
  }
  for (const [name, s] of Object.entries(nameOrKit)) registry.set(name, s);
}

/** Every name `play()` currently answers to — built-ins plus anything registered. */
export function registered(): Record<string, Sound> {
  return { ...presets, ...Object.fromEntries(registry) };
}

/**
 * Turn whatever `play()` accepts into a spec: a registered name, a built-in
 * preset name, an encoded string, or a spec itself.
 *
 * This is the strict path — it throws on a name nobody knows, a string that
 * does not decode, or an object that is not a sound. `play()` is the lenient
 * one: it catches that, warns once and stays silent.
 */
export function resolve(sound: SoundInput): Sound {
  if (typeof sound !== "string") {
    if (!isSound(sound)) throw new Error("sonics: not a sound spec (it needs a `ticks` array)");
    return sound;
  }
  const named =
    registry.get(sound) ??
    // own properties only: "toString" and "constructor" are not presets
    (Object.prototype.hasOwnProperty.call(presets, sound) ? presets[sound as PresetName] : null);
  if (named) return named;
  try {
    return decode(sound);
  } catch {
    throw new Error(
      `sonics: unknown sound "${sound.slice(0, 48)}" — not a preset, a registered name or an encoded spec`
    );
  }
}

// ---------------------------------------------------------------------------
// Default export: everything, plus callable shorthand `sonics("click")`.
// ---------------------------------------------------------------------------

export interface Sonics {
  (sound: SoundInput, opts?: PlayOptions): void;
  play: typeof play;
  sound: typeof sound;
  duration: typeof duration;
  presets: typeof presets;
  resolve: typeof resolve;
  register: typeof register;
  registered: typeof registered;
  render: typeof render;
  toWav: typeof toWav;
  encode: typeof encode;
  decode: typeof decode;
  context: typeof context;
  unlock: typeof unlock;
  armAutoUnlock: typeof armAutoUnlock;
  setAudioSession: typeof setAudioSession;
  isSupported: typeof isSupported;
  setMuted: typeof setMuted;
  isMuted: typeof isMuted;
  setVolume: typeof setVolume;
  getVolume: typeof getVolume;
  DEFAULT_TICK: typeof DEFAULT_TICK;
}

// `@__PURE__` lets bundlers drop this default-export object when a consumer
// only uses named imports — so `import { play }` tree-shakes away render/toWav/etc.
const sonics: Sonics = /* @__PURE__ */ Object.assign(
  (s: SoundInput, o?: PlayOptions) => play(s, o),
  {
    play,
    sound,
    duration,
    presets,
    resolve,
    register,
    registered,
    render,
    toWav,
    encode,
    decode,
    context,
    unlock,
    armAutoUnlock,
    setAudioSession,
    isSupported,
    setMuted,
    isMuted,
    setVolume,
    getVolume,
    DEFAULT_TICK,
  }
);

export default sonics;
