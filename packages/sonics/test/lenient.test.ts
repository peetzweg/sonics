import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeAudioContext, installFakeBrowser, uninstallFakeBrowser } from "./fake-audio";

type Core = typeof import("../src/index");
let core: Core;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  installFakeBrowser();
  vi.resetModules();
  core = await import("../src/index");
  await core.unlock();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
  vi.useRealTimers();
  uninstallFakeBrowser();
});

describe("play() never breaks the button it is attached to", () => {
  it("stays silent on a name nobody registered, and says so once", () => {
    for (let i = 0; i < 5; i++) expect(() => core.play("sucess")).not.toThrow();
    expect(FakeAudioContext.last.started).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('"sucess"');
    expect(warn.mock.calls[0][0]).toContain("unknown sound");
  });

  it("warns once per distinct name, and caps the total", () => {
    core.play("nope-a");
    core.play("nope-b");
    core.play("nope-a");
    expect(warn).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 100; i++) core.play(`nope-${i}`);
    expect(warn.mock.calls.length).toBeLessThanOrEqual(32);
  });

  it("stays silent on a mangled encoded string", () => {
    const good = core.encode(core.presets.click);
    expect(() => core.play(good.slice(0, good.length - 7))).not.toThrow();
    expect(() => core.play("!!!not-base64!!!")).not.toThrow();
    expect(FakeAudioContext.last.started).toHaveLength(0);
  });

  it("does not mistake Object.prototype for a preset", () => {
    for (const name of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
      expect(() => core.play(name)).not.toThrow();
      expect(() => core.resolve(name)).toThrow(/unknown sound/);
    }
    expect(FakeAudioContext.last.started).toHaveLength(0);
  });

  it("stays silent on things that are not sounds at all", () => {
    for (const junk of [null, undefined, 42, {}, { ticks: "many" }, []]) {
      expect(() => core.play(junk as never)).not.toThrow();
    }
    expect(FakeAudioContext.last.started).toHaveLength(0);
  });

  it("survives a spec the browser rejects, and still releases its nodes", () => {
    // a non-finite time makes every AudioParam method throw
    expect(() => core.play({ ticks: [{ at: NaN }] })).not.toThrow();
    expect(() => core.play({ ticks: [{ decay: Infinity }] })).not.toThrow();
    expect(warn).toHaveBeenCalled();
    vi.runAllTimers();
    const buses = FakeAudioContext.last.nodes.filter(
      (n) => n.outputs.length === 0 && n.kind === "gain"
    );
    expect(buses.some((n) => n.disconnected)).toBe(true);
  });

  it("still plays everything that is fine", () => {
    core.play("click");
    core.play(core.encode(core.presets.tap));
    core.play({ ticks: [{}] });
    expect(warn).not.toHaveBeenCalled();
    expect(FakeAudioContext.last.started.length).toBeGreaterThan(0);
  });

  it("the bound trigger from sound() is just as safe", () => {
    expect(() => core.sound("nope")()).not.toThrow();
  });
});

describe("the strict path", () => {
  it("resolve() returns the spec for names, encoded strings and specs", () => {
    expect(core.resolve("click")).toBe(core.presets.click);
    expect(core.resolve(core.encode(core.presets.pop))).toEqual(core.presets.pop);
    const spec = { ticks: [{ freq: 440 }] };
    expect(core.resolve(spec)).toBe(spec);
    core.register("mine", spec);
    expect(core.resolve("mine")).toBe(spec);
  });

  it("resolve() throws on anything else", () => {
    expect(() => core.resolve("sucess")).toThrow(/unknown sound "sucess"/);
    expect(() => core.resolve({} as never)).toThrow(/not a sound spec/);
    expect(() => core.resolve(null as never)).toThrow(/not a sound spec/);
  });

  it("decode() throws on garbage and on valid JSON that is not a sound", () => {
    expect(() => core.decode("!!!not-base64!!!")).toThrow(/not an encoded sound/);
    expect(() => core.decode(btoa("42"))).toThrow(/not an encoded sound/);
    expect(() => core.decode(btoa('{"volume":1}'))).toThrow(/not an encoded sound/);
    expect(() => core.decode(btoa("null"))).toThrow(/not an encoded sound/);
  });

  it("render() and duration() reject rather than render silence", async () => {
    await expect(core.render("sucess")).rejects.toThrow(/unknown sound/);
    expect(() => core.duration("sucess")).toThrow(/unknown sound/);
  });
});
