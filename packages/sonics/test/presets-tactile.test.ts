import { beforeEach, describe, expect, it, vi } from "vitest";
import { decode, duration, encode, presets, type Sound, type Tick } from "../src/index";
import { patterns, pulseStarts } from "../src/haptics/patterns";
import { cuelume } from "../src/presets/cuelume";
import { tactile, tactileNames } from "../src/presets/tactile";

const NAMES = Object.keys(patterns) as (keyof typeof patterns)[];
const sound = (name: keyof typeof tactile): Sound => tactile[name];
/** A tick's onset in ms, to the microsecond (0.09 s * 1000 is 90.00000000000001). */
const ms = (t: Tick) => Math.round((t.at ?? 0) * 1e6) / 1e3;

describe("the tactile kit", () => {
  it("has one sound for each of web-haptics' eleven presets, under the same name", () => {
    expect(tactileNames).toEqual([
      "success",
      "warning",
      "error",
      "light",
      "medium",
      "heavy",
      "soft",
      "rigid",
      "selection",
      "nudge",
      "buzz",
    ]);
    expect(tactileNames).toEqual(NAMES);
  });

  it("carries its haptic pattern — the very one from the shared table", () => {
    for (const name of NAMES) expect(sound(name).haptic).toBe(patterns[name]);
  });

  // The point of the kit: the ear and the hand get one event.
  describe("every tick starts exactly when its haptic pulse starts", () => {
    for (const name of NAMES) {
      it(name, () => {
        const starts = pulseStarts(patterns[name]);
        const onsets = [...new Set(sound(name).ticks.map(ms))].sort((a, b) => a - b);
        // the sound's distinct onsets are the pattern's pulse starts: none missing, none extra
        expect(onsets).toEqual(starts);
        // and there is not a single tick anywhere else
        for (const t of sound(name).ticks) expect(starts).toContain(ms(t));
      });
    }
  });

  it("pins the onsets, so a change to the table is a deliberate one", () => {
    const onsets = Object.fromEntries(
      NAMES.map((name) => [name, [...new Set(sound(name).ticks.map(ms))]])
    );
    expect(onsets).toEqual({
      success: [0, 90],
      warning: [0, 140],
      error: [0, 80, 160, 240],
      light: [0],
      medium: [0],
      heavy: [0],
      soft: [0],
      rigid: [0],
      selection: [0],
      nudge: [0, 160],
      buzz: [0],
    });
  });

  it("is plain, serialisable data: every sound round-trips through encode/decode, haptic and all", () => {
    for (const name of NAMES) {
      const back = decode(encode(sound(name)));
      expect(back).toEqual(sound(name));
      expect(back.haptic).toEqual(patterns[name]);
    }
  });

  it("every tick is well-formed", () => {
    for (const name of NAMES) {
      for (const t of sound(name).ticks) {
        expect(t.freq!).toBeGreaterThan(0);
        expect(t.gain!).toBeGreaterThan(0);
        expect(t.decay!).toBeGreaterThan(t.attack ?? 0.0004);
      }
    }
  });

  it("is short: a tap is over in a blink, and nothing outlasts its pattern by much", () => {
    for (const name of NAMES) {
      const pattern = patterns[name];
      const starts = pulseStarts(pattern);
      const hapticEnd = (starts[starts.length - 1] + pattern[pattern.length - 1].duration) / 1000;
      const length = duration(sound(name));
      expect(length).toBeGreaterThan(0.03);
      expect(length).toBeLessThan(hapticEnd + 0.4);
    }
    for (const name of ["light", "medium", "heavy", "soft", "rigid", "selection"] as const) {
      expect(duration(sound(name))).toBeLessThan(0.08);
    }
  });
});

describe("character follows the pattern", () => {
  /**
   * How loud pulse `i` is voiced: the resonant body of its tick(s) — gain x tail, summed over the
   * layers — as it leaves the sound. (It tracks the rendered peak closely: 0.15 / 0.27 / 0.41 here
   * against 0.15 / 0.30 / 0.42 measured for light / medium / heavy.)
   */
  const level = (name: keyof typeof tactile, i = 0) => {
    const at = pulseStarts(patterns[name])[i];
    const layers = sound(name).ticks.filter((t) => ms(t) === at);
    const body = layers.reduce((sum, t) => sum + t.gain! * (t.tail ?? 0.6), 0);
    return body * (sound(name).volume ?? 0.9);
  };
  const lead = (name: keyof typeof tactile, i = 0) => {
    const at = pulseStarts(patterns[name])[i];
    return sound(name).ticks.filter((t) => ms(t) === at)[0];
  };

  it("light, medium, heavy are one family: more weight, less pitch, longer body", () => {
    const family = (["light", "medium", "heavy"] as const).map((n) => lead(n));
    const [l, m, h] = family;
    expect(level("light")).toBeLessThan(level("medium"));
    expect(level("medium")).toBeLessThan(level("heavy"));
    expect(l.freq!).toBeGreaterThan(m.freq!);
    expect(m.freq!).toBeGreaterThan(h.freq!);
    expect(l.decay!).toBeLessThan(m.decay!);
    expect(m.decay!).toBeLessThan(h.decay!);
    // and the order is the pattern's own: 15/0.4, 25/0.7, 35/1
    expect(patterns.light[0].duration).toBeLessThan(patterns.medium[0].duration);
    expect(patterns.medium[0].intensity).toBeLessThan(patterns.heavy[0].intensity);
  });

  it("rigid is hard, dry and bright; soft is round and dull", () => {
    const rigid = lead("rigid");
    const soft = lead("soft");
    expect(rigid.decay!).toBeLessThan(0.003);
    expect(rigid.bright!).toBeGreaterThan(0.8);
    expect(rigid.freq!).toBeGreaterThan(3000);
    expect(soft.bright).toBe(0);
    expect(soft.attack!).toBeGreaterThan(0.001); // no edge
    expect(soft.freq!).toBeLessThan(1000);
    expect(soft.decay!).toBeGreaterThan(rigid.decay! * 4);
  });

  it("selection is the faintest and shortest of all", () => {
    for (const name of NAMES.filter((n) => n !== "selection" && n !== "buzz")) {
      expect(level("selection")).toBeLessThan(level(name));
    }
    expect(lead("selection").decay!).toBeLessThan(0.002);
  });

  it("success rises, in pitch and in confidence", () => {
    expect(lead("success", 1).freq!).toBeGreaterThan(lead("success", 0).freq!);
    expect(level("success", 1)).toBeGreaterThan(level("success", 0));
  });

  it("warning hesitates: the second tap is lower and quieter", () => {
    expect(lead("warning", 1).freq!).toBeLessThan(lead("warning", 0).freq!);
    expect(level("warning", 1)).toBeLessThan(level("warning", 0));
  });

  it("error is low and dull, with the third knock the hardest", () => {
    const levels = [0, 1, 2, 3].map((i) => level("error", i));
    expect(Math.max(...levels)).toBe(levels[2]);
    for (const t of sound("error").ticks) {
      expect(t.freq!).toBeLessThan(400);
      expect(t.bright!).toBeLessThan(0.1);
    }
  });

  it("nudge is a strong tap, then a soft one", () => {
    expect(level("nudge", 1)).toBeLessThan(level("nudge", 0) / 2);
  });

  it("intensity is loudness across the single-pulse sounds", () => {
    // selection 0.3 < light 0.4 < medium 0.7 < heavy 1 — and the levels keep that order
    const byIntensity = (["selection", "light", "medium", "heavy"] as const).map((n) => level(n));
    expect([...byIntensity].sort((a, b) => a - b)).toEqual(byIntensity);
  });

  it("buzz is a quiet, low hum that lasts as long as the buzz does", () => {
    const hum = sound("buzz");
    for (const t of hum.ticks) {
      expect(t.freq!).toBeLessThan(250);
      expect(t.noise).toBe(0);
    }
    expect(Math.max(...hum.ticks.map((t) => t.decay!))).toBeGreaterThanOrEqual(1);
    // five layers at ~0.06 peak between them: far quieter than any tap
    expect(hum.ticks.reduce((sum, t) => sum + t.gain!, 0) * hum.volume!).toBeLessThan(0.2);
  });
});

describe("the two names it shares with the built-in presets", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("are exactly success and error", () => {
    expect(NAMES.filter((n) => n in presets)).toEqual(["success", "error"]);
    // …which the cuelume kit also has: kits shadow, they do not merge
    expect(NAMES.filter((n) => n in cuelume)).toEqual(["success", "error"]);
  });

  it("leaves the built-ins alone until the kit is registered", async () => {
    const core = await import("../src/index");
    const haptics = await import("../src/haptics/index");
    const kit = (await import("../src/presets/tactile")).tactile;

    expect(core.resolve("error")).toBe(core.presets.error);
    // the built-in error is two ticks 120 ms apart, and its haptic follows *it*
    expect(haptics.pulseStarts(haptics.hapticOf("error"))).toEqual([0, 120]);
    expect(() => core.resolve("warning")).toThrow(/unknown sound/);

    core.register(kit);
    expect(core.resolve("error")).toBe(kit.error);
    expect(core.resolve("warning")).toBe(kit.warning);
    // now sound and haptic are web-haptics' error: four pulses, 80 ms apart
    expect(haptics.hapticOf("error")).toBe(haptics.patterns.error);
    expect(haptics.pulseStarts(haptics.hapticOf("error"))).toEqual([0, 80, 160, 240]);
    expect(core.presets.error.ticks).toHaveLength(2); // the preset itself is untouched
  });

  it("feel() plays a matched pair with or without registering", async () => {
    const haptics = await import("../src/haptics/index");
    const kit = (await import("../src/presets/tactile")).tactile;
    for (const name of NAMES) {
      const spec: Sound = kit[name];
      expect(haptics.hapticOf(spec)).toBe(haptics.patterns[name]);
    }
  });
});
