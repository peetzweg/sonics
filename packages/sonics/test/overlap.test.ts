import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeAudioContext, installFakeBrowser, uninstallFakeBrowser } from "./fake-audio";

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

/** Gain nodes wired straight into the master bus: one per live voice (plus shimmer wets). */
const master = () => ctx.of("gain")[0];
const feeding = () =>
  ctx.nodes.filter((n) => n.kind === "gain" && n.outputs.includes(master()) && !n.disconnected);

const LONG = { ticks: [{ decay: 2, noise: 0, bright: 0 }] }; // rings for seconds

describe("many rapid plays", () => {
  it("caps the number of live voices and fades the oldest out instead of cutting it", () => {
    for (let i = 0; i < 16; i++) core.play(LONG);
    expect(feeding()).toHaveLength(16);
    const oldest = feeding()[0];
    expect(oldest.gain.events).toHaveLength(0);

    core.play(LONG); // the seventeenth
    // the oldest is told to fade, not disconnected on the spot
    expect(oldest.disconnected).toBe(false);
    expect(oldest.gain.events).toEqual([
      { type: "target", value: 0, time: ctx.currentTime, extra: 0.004 },
    ]);
    vi.advanceTimersByTime(50);
    expect(oldest.disconnected).toBe(true);
    expect(feeding()).toHaveLength(16);
  });

  it("doesn't steal a voice scheduled for later: twenty notes laid out ahead all play", () => {
    for (let i = 0; i < 20; i++) core.play("click", { when: i * 0.1 });
    expect(feeding()).toHaveLength(20);
    expect(feeding().every((g) => g.gain.events.length === 0)).toBe(true);
  });

  it("holds the ceiling through a burst of hundreds", () => {
    for (let i = 0; i < 300; i++) core.play("click");
    vi.advanceTimersByTime(50);
    expect(feeding().length).toBeLessThanOrEqual(16);
  });

  it("releases every node once the sounds have rung out", () => {
    for (let i = 0; i < 40; i++) core.play("success");
    vi.advanceTimersByTime(5000);
    expect(feeding()).toHaveLength(0);
  });

  it("fades a stolen voice's shimmer too — it does not leave through the bus", () => {
    const chime = {
      ticks: [{ decay: 2, noise: 0, bright: 0 }],
      shimmer: { delay: 0.1, feedback: 0.5, wet: 0.4, lowpass: 4000 },
    };
    core.play(chime);
    const [bus, wet] = feeding();
    // (Sounds that ring on longer than the chime, so it's the one that ends soonest, and the one to go.)
    for (let i = 0; i < 16; i++) core.play({ ticks: [{ decay: 8, noise: 0, bright: 0 }] });
    expect(bus.gain.target).toBe(0);
    expect(wet.gain.target).toBe(0);
  });
});

describe("the master bus", () => {
  it("ends in a soft clipper that leaves a single sound untouched", () => {
    const [shaper] = ctx.of("shaper");
    const scale = master().outputs[0];
    expect(scale.outputs).toEqual([shaper]);
    expect(shaper.outputs).toEqual([ctx.destination]);

    const curve = shaper.curve!;
    const headroom = 1 / scale.gain.value;
    const at = (x: number) => {
      // what a WaveShaperNode does: linear interpolation across the table
      const v = ((x / headroom + 1) / 2) * (curve.length - 1);
      const k = Math.min(curve.length - 2, Math.floor(v));
      return curve[k] + (v - k) * (curve[k + 1] - curve[k]);
    };
    expect(curve.length % 2).toBe(1);
    expect(at(0)).toBe(0); // silence stays silence: no DC
    // identity below the knee — the loudest built-in preset peaks at 0.45
    for (const x of [-0.69, -0.45, -0.1, 0.001, 0.2, 0.45, 0.69]) expect(at(x)).toBeCloseTo(x, 6);
    // above it the curve bends, stays monotonic, and never passes full scale
    let last = at(0.7);
    for (let x = 0.71; x <= 4; x += 0.01) {
      const y = at(x);
      expect(y).toBeGreaterThanOrEqual(last);
      expect(y).toBeLessThanOrEqual(1);
      last = y;
    }
    expect(at(1)).toBeCloseTo(0.7 + 0.3 * Math.tanh(1), 3); // two clicks at once: 0.93, not a clip
    expect(at(-1.3)).toBeCloseTo(-at(1.3), 6); // symmetric: no even harmonics, no DC
  });

  it("moves volume smoothly instead of stepping it", () => {
    core.setVolume(0.5);
    expect(core.getVolume()).toBe(0.5);
    const events = master().gain.events;
    expect(events[events.length - 1]).toMatchObject({ type: "target", value: 0.5 });
  });

  it("mute fades out what is still ringing, and unmute brings the volume back", () => {
    core.setVolume(0.8);
    core.play(LONG);
    core.setMuted(true);
    expect(master().gain.target).toBe(0);
    core.play("click");
    expect(feeding()).toHaveLength(1); // nothing new while muted
    core.setMuted(false);
    expect(master().gain.target).toBe(0.8);
  });

  it("a context created while muted starts silent", async () => {
    vi.resetModules();
    FakeAudioContext.reset();
    const fresh = await import("../src/index");
    fresh.setMuted(true);
    fresh.setVolume(0.3);
    await fresh.unlock();
    expect(FakeAudioContext.last.of("gain")[0].gain.value).toBe(0);
    fresh.setMuted(false);
    expect(FakeAudioContext.last.of("gain")[0].gain.target).toBe(0.3);
  });

  it("ignores a volume that is not a number", () => {
    core.setVolume(NaN);
    expect(core.getVolume()).toBe(0);
    core.setVolume(-3);
    expect(core.getVolume()).toBe(0);
  });
});
