import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeAudioContext, installFakeBrowser, uninstallFakeBrowser } from "./fake-audio";

type Core = typeof import("../src/index");
type Haptics = typeof import("../src/haptics/index");
let core: Core;
let haptics: Haptics;

/** A phone with a Vibration API: records every navigator.vibrate() call. */
function android() {
  const calls: (number | number[])[] = [];
  vi.stubGlobal("navigator", {
    vibrate: (pattern: number | number[]) => {
      calls.push(pattern);
      return true;
    },
  });
  return calls;
}

/** An iPhone: no Vibration API, but <input switch>. Records clicks on the hidden label. */
function iphone() {
  const clicks: number[] = [];
  const made: Record<string, unknown>[] = [];
  const element = (tag: string) => {
    const el: Record<string, unknown> = {
      tag,
      style: {} as Record<string, string>,
      attrs: {} as Record<string, string>,
      children: [] as unknown[],
      isConnected: false,
      listeners: [] as string[],
      setAttribute(k: string, v: string) {
        (el.attrs as Record<string, string>)[k] = v;
      },
      appendChild(child: Record<string, unknown>) {
        (el.children as unknown[]).push(child);
      },
      addEventListener(type: string) {
        (el.listeners as string[]).push(type);
      },
      click() {
        clicks.push(performance.now());
      },
    };
    made.push(el);
    return el;
  };
  const body = {
    children: [] as Record<string, unknown>[],
    appendChild(child: Record<string, unknown>) {
      child.isConnected = true;
      body.children.push(child);
    },
  };
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("document", { hidden: false, body, createElement: element });
  vi.stubGlobal(
    "HTMLInputElement",
    class {
      get switch() {
        return false;
      }
    }
  );
  return { clicks, made, body };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  installFakeBrowser();
  vi.resetModules();
  core = await import("../src/index");
  haptics = await import("../src/haptics/index");
});

afterEach(() => {
  vi.useRealTimers();
  uninstallFakeBrowser();
});

describe("the pattern table", () => {
  it("is web-haptics' eleven presets, value for value", () => {
    // read from lochie/web-haptics, packages/web-haptics/src/lib/web-haptics/patterns.ts
    expect(haptics.patterns).toEqual({
      success: [
        { duration: 30, intensity: 0.5 },
        { delay: 60, duration: 40, intensity: 1 },
      ],
      warning: [
        { duration: 40, intensity: 0.8 },
        { delay: 100, duration: 40, intensity: 0.6 },
      ],
      error: [
        { duration: 40, intensity: 0.7 },
        { delay: 40, duration: 40, intensity: 0.7 },
        { delay: 40, duration: 40, intensity: 0.9 },
        { delay: 40, duration: 50, intensity: 0.6 },
      ],
      light: [{ duration: 15, intensity: 0.4 }],
      medium: [{ duration: 25, intensity: 0.7 }],
      heavy: [{ duration: 35, intensity: 1 }],
      soft: [{ duration: 40, intensity: 0.5 }],
      rigid: [{ duration: 10, intensity: 1 }],
      selection: [{ duration: 8, intensity: 0.3 }],
      nudge: [
        { duration: 80, intensity: 0.8 },
        { delay: 80, duration: 50, intensity: 0.3 },
      ],
      buzz: [{ duration: 1000, intensity: 1 }],
    });
  });

  it("pulseStarts adds up the delays and durations before each pulse", () => {
    expect(haptics.pulseStarts(haptics.patterns.success)).toEqual([0, 90]);
    expect(haptics.pulseStarts(haptics.patterns.warning)).toEqual([0, 140]);
    expect(haptics.pulseStarts(haptics.patterns.error)).toEqual([0, 80, 160, 240]);
    expect(haptics.pulseStarts(haptics.patterns.nudge)).toEqual([0, 160]);
    expect(haptics.pulseStarts([{ delay: 5, duration: 10 }])).toEqual([5]);
  });
});

describe("toVibrate — a pattern as navigator.vibrate's on/off list", () => {
  const toVibrate: Haptics["toVibrate"] = (pulses) => haptics.toVibrate(pulses);

  it("full intensity is one solid run", () => {
    expect(toVibrate([{ duration: 35, intensity: 1 }])).toEqual([35]);
    expect(toVibrate([{ duration: 12 }])).toEqual([12]); // intensity defaults to 1
  });

  it("partial intensity is pulse-width modulated in 20 ms cycles", () => {
    // 40 ms at 0.5: two cycles of 10 on / 10 off, the trailing gap dropped
    expect(toVibrate([{ duration: 40, intensity: 0.5 }])).toEqual([10, 10, 10]);
    // 25 ms at 0.7: 14/6, then 5 ms left -> round(3.5) = 4 on
    expect(toVibrate([{ duration: 25, intensity: 0.7 }])).toEqual([14, 6, 4]);
    // even the faintest pulse runs the motor for at least 1 ms a cycle
    expect(toVibrate([{ duration: 8, intensity: 0.01 }])).toEqual([1]);
  });

  it("a delay becomes off-time, merged with what is already there", () => {
    expect(toVibrate(haptics.patterns.success)).toEqual([10, 10, 5, 65, 40]);
    //                                                   └ 30 ms @ 0.5 ┘  │   └ 40 ms @ 1
    //                                                      5 ms PWM gap + 60 ms delay
    expect(toVibrate([{ delay: 50, duration: 20 }])).toEqual([0, 50, 20]); // a leading gap
    expect(toVibrate([{ duration: 10 }, { duration: 10 }])).toEqual([20]); // back to back
  });

  it("zero intensity is silence, not a pulse", () => {
    expect(toVibrate([{ duration: 30, intensity: 0 }])).toEqual([]);
    expect(toVibrate([{ duration: 10 }, { duration: 30, intensity: 0 }, { duration: 10 }])).toEqual(
      [10, 30, 10]
    );
  });

  it("keeps every pulse start on its millisecond, with no drift from rounding", () => {
    // fractional onsets, as derived from a sound: 27.6 ms apart
    const list = toVibrate([
      { duration: 10 },
      { delay: 17.6, duration: 10 },
      { delay: 17.6, duration: 10 },
    ]);
    expect(list).toEqual([10, 18, 10, 17, 10]);
    expect(list.every(Number.isInteger)).toBe(true);
    // second pulse starts at 28 (27.6), third at 55 (55.2)
    expect(list[0] + list[1]).toBe(28);
    expect(list.slice(0, 4).reduce((a, b) => a + b)).toBe(55);
  });

  it("starts every pulse of every preset exactly where the pattern says", () => {
    for (const pulses of Object.values(haptics.patterns)) {
      const list = toVibrate(pulses);
      // walk the on/off list and collect where the motor turns on after being off for a real gap
      const onsets: number[] = [];
      let t = 0;
      list.forEach((ms, i) => {
        const isOn = i % 2 === 0;
        if (isOn && ms > 0 && (i === 0 || list[i - 1] >= 20)) onsets.push(t);
        t += ms;
      });
      expect(onsets).toEqual(haptics.pulseStarts(pulses));
    }
  });
});

describe("haptic() on a phone with navigator.vibrate", () => {
  it("fires presets by name", () => {
    const calls = android();
    expect(haptics.haptic("rigid")).toBe(true);
    expect(haptics.haptic("success")).toBe(true);
    expect(calls[0]).toEqual([10]);
    expect(haptics.hapticSupport()).toBe("vibrate");
  });

  it("accepts a duration, an on/off list, or pulses", () => {
    const calls = android();
    haptics.haptic(12);
    haptics.haptic([20, 30, 40]);
    haptics.haptic([{ duration: 15 }, { delay: 5, duration: 15 }]);
    expect(calls).toEqual([[12], [20, 30, 40], [15, 5, 15]]);
  });

  it("defaults to a medium tap", () => {
    const calls = android();
    haptics.haptic();
    expect(calls[0]).toEqual(haptics.toVibrate(haptics.patterns.medium));
  });

  it("a name means the sound registered under it — the pattern table covers the rest", () => {
    const calls = android();
    // "error" is a built-in sound (two low ticks 120 ms apart): its haptic follows it
    haptics.haptic("error");
    expect(calls[0]).toEqual(haptics.toVibrate(haptics.hapticOf("error")));
    expect(haptics.pulseStarts(haptics.hapticOf("error"))).toEqual([0, 120]);
    // "warning" is not a sound, so the pattern table answers
    haptics.haptic("warning");
    expect(calls[1]).toEqual(haptics.toVibrate(haptics.patterns.warning));
  });

  it("never throws, and warns once about a name it cannot place", () => {
    const calls = android();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(haptics.haptic("nope")).toBe(false);
    expect(haptics.haptic("nope")).toBe(false);
    expect(haptics.haptic({} as never)).toBe(false);
    expect(calls).toHaveLength(0);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('"nope"'))).toHaveLength(1);
    warn.mockRestore();
  });

  it("does nothing when disabled, when the page is hidden, or when vibrate throws", () => {
    const calls = android();
    haptics.setHapticsEnabled(false);
    expect(haptics.isHapticsEnabled()).toBe(false);
    expect(haptics.haptic("light")).toBe(false);
    // nothing was running, so nothing is cancelled: no stray vibrate() before a gesture
    expect(calls).toEqual([]);
    haptics.setHapticsEnabled(true);

    haptics.haptic("buzz");
    haptics.setHapticsEnabled(false); // turning haptics off stops a pattern that is running
    expect(calls).toEqual([[1000], 0]);
    haptics.setHapticsEnabled(true);
    calls.length = 0;

    vi.stubGlobal("document", { hidden: true });
    expect(haptics.haptic("light")).toBe(false);
    vi.stubGlobal("document", { hidden: false });

    vi.stubGlobal("navigator", {
      vibrate: () => {
        throw new Error("blocked");
      },
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => haptics.haptic("light")).not.toThrow();
    warn.mockRestore();
  });

  it("cancelHaptic stops a running pattern, and only a running one", () => {
    const calls = android();
    haptics.cancelHaptic();
    expect(calls).toEqual([]);

    haptics.haptic("buzz");
    haptics.cancelHaptic();
    expect(calls).toEqual([[1000], 0]);

    haptics.haptic("light"); // 15 ms
    vi.advanceTimersByTime(50); // long over
    haptics.cancelHaptic();
    expect(calls).toHaveLength(3);
  });
});

describe("haptic() on an iPhone — the switch", () => {
  it("builds one hidden, inert switch and clicks its label", () => {
    const { clicks, made, body } = iphone();
    expect(haptics.hapticSupport()).toBe("switch");
    expect(haptics.haptic("light")).toBe(true);
    haptics.haptic("light");

    expect(body.children).toHaveLength(1); // reused, not rebuilt
    const [label, input] = made;
    expect(label.tag).toBe("label");
    expect(label.attrs).toEqual({ "aria-hidden": "true" });
    expect((label.style as Record<string, string>).display).toBe("none");
    expect(input.tag).toBe("input");
    expect(input.type).toBe("checkbox");
    expect(input.attrs).toEqual({ switch: "" });
    expect(input.tabIndex).toBe(-1);
    expect(label.children).toEqual([input]);
    expect(label.listeners).toEqual(["click"]); // stops our synthetic click from bubbling
    expect(clicks).toHaveLength(2);
  });

  it("fires the first tick synchronously, inside the caller's gesture", () => {
    const { clicks } = iphone();
    haptics.haptic(haptics.patterns.success);
    expect(clicks).toEqual([0]); // before any timer has run
  });

  it("ticks at every pulse onset, and more often the stronger the pulse", () => {
    const { clicks } = iphone();
    haptics.haptic(haptics.patterns.success); // 30 ms @ 0.5, then 40 ms @ 1 starting at 90
    vi.advanceTimersByTime(1000);
    expect(clicks).toEqual([0, 90, 106, 122]);
    // 40 ms @ 0.9 is strong enough for a second tick 34 ms in; the others get one each
    expect(haptics.toTicks(haptics.patterns.error)).toEqual([0, 80, 160, 194, 240]);
    expect(haptics.toTicks(haptics.patterns.heavy)).toEqual([0, 16, 32]);
    for (const name of ["light", "medium", "soft", "rigid", "selection"] as const) {
      expect(haptics.toTicks(haptics.patterns[name])).toEqual([0]);
    }
  });

  it("sets each later tick as its own timer from inside the gesture, not as a chain", () => {
    iphone();
    const spy = vi.spyOn(globalThis, "setTimeout");
    haptics.haptic(haptics.patterns.error);
    // all four later ticks are scheduled before the call returns: WebKit only
    // forwards a user gesture to timers that were set while it was being handled
    expect(spy.mock.calls.map((c) => c[1])).toEqual([80, 160, 194, 240]);
    spy.mockRestore();
  });

  it("schedules nothing past the one second WebKit keeps a gesture alive", () => {
    const ticks = haptics.toTicks(haptics.patterns.buzz);
    expect(ticks[0]).toBe(0);
    expect(Math.max(...ticks)).toBeLessThan(1000);
    expect(ticks.length).toBeLessThanOrEqual(64);
    expect(haptics.toTicks([{ delay: 1200, duration: 20 }])).toEqual([]);
  });

  it("a new pattern replaces one that is still running", () => {
    const { clicks } = iphone();
    haptics.haptic(haptics.patterns.error);
    vi.advanceTimersByTime(100); // ticks at 0 and 80 have fired
    haptics.haptic("light");
    vi.advanceTimersByTime(1000);
    expect(clicks).toEqual([0, 80, 100]);
  });

  it("cancelHaptic and setHapticsEnabled(false) stop the remaining ticks", () => {
    const { clicks } = iphone();
    haptics.haptic(haptics.patterns.error);
    haptics.cancelHaptic();
    vi.advanceTimersByTime(1000);
    expect(clicks).toEqual([0]);

    haptics.haptic(haptics.patterns.error);
    haptics.setHapticsEnabled(false);
    vi.advanceTimersByTime(1000);
    expect(clicks).toEqual([0, 1000]); // only the synchronous first tick of the second pattern
  });
});

describe("where there is nothing to vibrate", () => {
  it("is a quiet no-op", () => {
    vi.stubGlobal("navigator", {});
    expect(haptics.hapticSupport()).toBe(null);
    expect(haptics.haptic("light")).toBe(false);
    vi.stubGlobal("navigator", undefined);
    expect(haptics.hapticSupport()).toBe(null);
    expect(() => haptics.feel("click")).not.toThrow();
    expect(() => haptics.cancelHaptic()).not.toThrow();
  });
});

describe("hapticOf — a sound's tactile half", () => {
  it("reads a pulse off every tick, starting exactly where the tick starts", () => {
    for (const name of Object.keys(core.presets) as (keyof Core["presets"])[]) {
      const spec: import("../src/index").Sound = core.presets[name];
      const onsets = [...new Set(spec.ticks.map((t) => (t.at ?? 0) * 1000))];
      const starts = haptics.pulseStarts(haptics.hapticOf(name));
      expect(starts).toHaveLength(onsets.length);
      starts.forEach((t, i) => expect(t).toBeCloseTo(onsets[i], 9));
    }
  });

  it("the click is a press and a harder release, 27.6 ms apart", () => {
    const [press, release] = haptics.hapticOf("click");
    expect(press).toEqual({ duration: 10, intensity: 0.68 });
    expect(release.intensity).toBe(0.89);
    expect(press.duration + (release.delay ?? 0)).toBeCloseTo(27.6, 9);
  });

  it("the toggles keep their shape: on rises, off falls", () => {
    const [a, b] = haptics.hapticOf("toggleOn");
    const [c, d] = haptics.hapticOf("toggleOff");
    expect(b.intensity!).toBeGreaterThan(a.intensity!);
    expect(d.intensity!).toBeLessThan(c.intensity!);
  });

  it("louder is stronger, longer rings longer, within what a motor can do", () => {
    const pulse = (tick: object) => haptics.hapticOf({ volume: 1, ticks: [tick] })[0];
    expect(pulse({ gain: 0.6 }).intensity!).toBeGreaterThan(pulse({ gain: 0.3 }).intensity!);
    expect(pulse({ decay: 0.016 }).duration).toBeGreaterThan(pulse({ decay: 0.006 }).duration);
    expect(pulse({ decay: 0.0005 }).duration).toBe(10);
    expect(pulse({ decay: 2 }).duration).toBe(60);
    expect(pulse({ gain: 5 }).intensity).toBe(1);
  });

  it("treats layered ticks as one strike, and never lets pulses overlap", () => {
    const layered = { ticks: [{ at: 0, gain: 0.3 }, { at: 0.002, gain: 0.6 }, { at: 0.05 }] };
    expect(haptics.hapticOf(layered)).toHaveLength(2);
    const tight = {
      ticks: [
        { at: 0, decay: 0.02 },
        { at: 0.02, decay: 0.02 },
      ],
    };
    const [first, second] = haptics.hapticOf(tight);
    expect(first.duration).toBe(16); // trimmed to leave a gap before the next one
    expect(second.delay).toBe(4);
  });

  it("prefers the pattern a sound carries", () => {
    const pattern = [{ duration: 20, intensity: 0.5 }];
    expect(haptics.hapticOf({ ticks: [{}], haptic: pattern })).toBe(pattern);
  });

  it("throws on a name that is not a sound", () => {
    expect(() => haptics.hapticOf("light")).toThrow(/unknown sound/);
  });
});

describe("feel() — the sound and its haptic, one call", () => {
  beforeEach(async () => {
    await core.unlock();
  });

  it("plays the sound and fires its own haptic", () => {
    const calls = android();
    haptics.feel("success");
    expect(FakeAudioContext.last.started.length).toBeGreaterThan(0);
    expect(calls).toEqual([haptics.toVibrate(haptics.hapticOf("success"))]);
  });

  it("uses the pattern a registered sound carries", () => {
    const calls = android();
    core.register("saved", { ticks: [{ at: 0 }, { at: 0.09 }], haptic: haptics.patterns.success });
    haptics.feel("saved");
    expect(calls).toEqual([haptics.toVibrate(haptics.patterns.success)]);
  });

  it("lets the caller choose the pairing, or drop the haptic", () => {
    const calls = android();
    haptics.feel("pop", { haptic: "rigid" });
    haptics.feel("pop", { haptic: 15 });
    haptics.feel("pop", { haptic: false });
    expect(calls).toEqual([[10], [15]]);
    expect(FakeAudioContext.last.of("source")).toHaveLength(3); // the sound played all three times
  });

  it("passes play options through to the sound", () => {
    android();
    haptics.feel("click", { volume: 0.25 });
    const bus = FakeAudioContext.last.of("gain").find((g) => g.gain.value === 0.9 * 0.25);
    expect(bus).toBeDefined();
  });

  it("keeps the haptic on the sound's timeline under rate and when", () => {
    const calls = android();
    haptics.feel("success", { rate: 2, when: 0.1 });
    const list = calls[0] as number[];
    // a 100 ms wait, the first pulse, then the second one at 100 + 90 / 2 = 145 ms
    expect(list[0]).toBe(0);
    expect(list[1]).toBe(100);
    expect(list.slice(0, 4).reduce((a, b) => a + b)).toBe(145);
  });

  it("the sound and the haptic are muted separately", () => {
    const calls = android();
    core.setMuted(true);
    haptics.feel("click");
    expect(FakeAudioContext.last.started).toHaveLength(0);
    expect(calls).toHaveLength(1); // still tapped

    core.setMuted(false);
    haptics.setHapticsEnabled(false);
    haptics.feel("click");
    expect(FakeAudioContext.last.started.length).toBeGreaterThan(0);
    expect(calls).toEqual([haptics.toVibrate(haptics.hapticOf("click")), 0]);
  });

  it("never throws, and a wrong name is reported once — by play()", () => {
    android();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => haptics.feel("sucess")).not.toThrow();
    expect(() => haptics.feel("sucess")).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("play() skipped");
    warn.mockRestore();
  });

  it("on an iPhone the first tick lands in the same turn as the call", () => {
    const { clicks } = iphone();
    haptics.feel("click");
    expect(clicks).toEqual([0]);
    vi.advanceTimersByTime(100);
    expect(clicks).toEqual([0, 28]); // the release, 27.6 ms later, on the nearest millisecond
  });
});
