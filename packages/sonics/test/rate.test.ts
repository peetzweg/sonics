import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FakeAudioContext,
  installFakeBrowser,
  uninstallFakeBrowser,
  type FakeNode,
} from "./fake-audio";

type Core = typeof import("../src/index");
let core: Core;
let ctx: FakeAudioContext;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  installFakeBrowser();
  vi.resetModules();
  core = await import("../src/index");
  await core.unlock();
  ctx = FakeAudioContext.last;
});

afterEach(() => {
  vi.useRealTimers();
  uninstallFakeBrowser();
});

/** Play one spec on a fresh timeline and describe what was scheduled. */
function schedule(spec: import("../src/index").Sound, opts?: import("../src/index").PlayOptions) {
  const before = ctx.nodes.length;
  ctx.currentTime = 10;
  core.play(spec, opts);
  const nodes = ctx.nodes.slice(before);
  const find = (kind: string) => nodes.filter((n) => n.kind === kind);
  return { nodes, find, bus: nodes[0] };
}

// One tick that exercises every time and every frequency in the spec.
const VOICE = {
  volume: 1,
  ticks: [
    {
      at: 0.1,
      freq: 1000,
      decay: 0.2,
      attack: 0.02,
      glideTo: 500,
      glideTime: 0.1,
      ring: 1.5,
      partial: 3,
      noise: 1,
      tail: 1,
      bright: 1,
    },
  ],
  shimmer: { delay: 0.1, feedback: 0.5, wet: 0.5, lowpass: 4000 },
} satisfies import("../src/index").Sound;

const LEAD = 0.005;
const times = (n: FakeNode, param: "gain" | "frequency") => n[param].events.map((e) => e.time);

describe("rate", () => {
  it("at rate 1 schedules the spec as written", () => {
    const { find } = schedule(VOICE);
    const t0 = 10 + LEAD + 0.1;
    const [noise] = find("source");
    const [tail, bright] = find("oscillator");
    const [damp, filter] = find("biquad"); // the shimmer is wired up first
    const [delay] = find("delay");

    expect(noise.startedAt).toBeCloseTo(t0, 9);
    expect(filter.frequency.value).toBe(1000);
    expect(tail.frequency.events).toEqual([
      { type: "set", value: 1000, time: expect.closeTo(t0, 9), extra: undefined },
      { type: "exp", value: 500, time: expect.closeTo(t0 + 0.1, 9), extra: undefined },
    ]);
    expect(bright.frequency.value).toBe(3000);
    expect(delay.delayTime.value).toBe(0.1);
    expect(damp.frequency.value).toBe(4000);
  });

  it("multiplies every frequency and divides every time", () => {
    const rate = 2;
    const { find, bus } = schedule(VOICE, { rate });
    const t0 = 10 + LEAD + 0.1 / rate;
    const [noise] = find("source");
    const [tail, bright] = find("oscillator");
    const [damp, filter] = find("biquad"); // the shimmer is wired up first
    const [delay] = find("delay");
    // gains in creation order after the bus: shimmer feedback + wet, then noise, tail, bright
    const gains = find("gain").filter((g) => g !== bus);
    const [noiseGain, tailGain, brightGain] = gains.slice(-3);

    // onset
    for (const n of [noise, tail, bright]) expect(n.startedAt).toBeCloseTo(t0, 9);

    // pitch: resonance, glide target, high partial, shimmer damping
    expect(filter.frequency.value).toBe(2000);
    expect(tail.frequency.events[0].value).toBe(2000);
    expect(tail.frequency.events[1].value).toBe(1000);
    expect(bright.frequency.value).toBe(6000);
    expect(damp.frequency.value).toBe(8000);

    // time: attack, decay, ring, glide time, shimmer delay
    expect(times(noiseGain, "gain")).toEqual([
      expect.closeTo(t0, 9),
      expect.closeTo(t0 + 0.02 / rate, 9), // attack
      expect.closeTo(t0 + 0.2 / rate, 9), // decay
    ]);
    expect(times(tailGain, "gain")[2]).toBeCloseTo(t0 + (0.2 * 1.5) / rate, 9); // decay * ring
    expect(tail.frequency.events[1].time).toBeCloseTo(t0 + 0.1 / rate, 9); // glideTime
    expect(times(brightGain, "gain")[1]).toBeCloseTo(t0 + (0.02 * 0.75) / rate, 9);
    expect(times(brightGain, "gain")[2]).toBeCloseTo(t0 + (0.02 * 0.75 + 0.004) / rate, 9);
    expect(delay.delayTime.value).toBeCloseTo(0.1 / rate, 9);
  });

  it("glideTime falls back to the (scaled) decay", () => {
    const { find } = schedule(
      { ticks: [{ freq: 800, glideTo: 400, decay: 0.3, noise: 0, bright: 0 }] },
      { rate: 3 }
    );
    const [tail] = find("oscillator");
    expect(tail.frequency.events[1].time).toBeCloseTo(10 + LEAD + 0.3 / 3, 9);
    expect(tail.frequency.events[1].value).toBe(1200);
  });

  it("treats a nonsense rate as 1 instead of scheduling NaN", () => {
    for (const rate of [0, -1, NaN, Infinity]) {
      const { find } = schedule(VOICE, { rate });
      expect(find("biquad")[1].frequency.value).toBe(1000);
    }
  });
});

describe("releasing a voice", () => {
  const busOf = (spec: import("../src/index").Sound, opts?: import("../src/index").PlayOptions) =>
    schedule(spec, opts).bus;

  it("waits for exactly what was scheduled — shimmer included — at any rate", () => {
    for (const rate of [0.5, 1, 2, 4]) {
      const bus = busOf(VOICE, { rate });
      const dur = core.duration(VOICE, { rate });
      // the last thing scheduled: the ringing tail, then the shimmer repeats
      const ticksEnd = (0.1 + 0.2 * 1.5) / rate + 0.03;
      const shimmer = (0.1 / rate) * (1 + Math.ceil(Math.log(0.0001) / Math.log(0.5)));
      expect(dur).toBeCloseTo(ticksEnd + shimmer, 9);

      vi.advanceTimersByTime((LEAD + dur) * 1000 - 1);
      expect(bus.disconnected).toBe(false); // still ringing
      vi.advanceTimersByTime(110);
      expect(bus.disconnected).toBe(true);
    }
  });

  it("the shimmer tail at rate 2 is not cut at half its length", () => {
    // 0.2: the bug this guards against divided the whole duration by `rate`,
    // while the shimmer delay itself was not scaled.
    const bus = busOf(VOICE, { rate: 2 });
    const stillRinging = core.duration(VOICE, { rate: 2 }) * 0.9;
    vi.advanceTimersByTime(stillRinging * 1000);
    expect(bus.disconnected).toBe(false);
  });

  it("counts the `when` delay, so a sound scheduled for later is not released before it starts", () => {
    const bus = busOf({ ticks: [{}] }, { when: 2 });
    vi.advanceTimersByTime(2000);
    expect(bus.disconnected).toBe(false);
    vi.advanceTimersByTime(300);
    expect(bus.disconnected).toBe(true);
  });

  it("outlasts a noise body that rings longer than a short tail", () => {
    // ring < 1: the tail ends before the body does
    const spec = { ticks: [{ decay: 0.4, ring: 0.25, attack: 0.001 }] };
    expect(core.duration(spec)).toBeCloseTo(0.4 + 0.03, 9);
  });
});

describe("duration", () => {
  it("is exact for the built-in presets", () => {
    // click: second tick at 27.6 ms, decay 3.2 ms ringing 1.25x, plus the 30 ms pad
    expect(core.duration("click")).toBeCloseTo(0.0276 + 0.0032 * 1.25 + 0.03, 9);
    expect(core.duration("click", { rate: 2 })).toBeCloseTo((0.0276 + 0.004) / 2 + 0.03, 9);
  });

  it("throws on a name that is not a sound", () => {
    expect(() => core.duration("nope-not-a-sound")).toThrow();
  });
});
