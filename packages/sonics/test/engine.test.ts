import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FakeAudioContext,
  installFakeBrowser,
  uninstallFakeBrowser,
  type FakeBrowser,
} from "./fake-audio";

type Core = typeof import("../src/index");

let browser: FakeBrowser;
let core: Core;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  browser = installFakeBrowser();
  vi.resetModules();
  core = await import("../src/index");
});

afterEach(() => {
  vi.useRealTimers();
  uninstallFakeBrowser();
});

const GESTURES = ["keydown", "mousedown", "pointerup", "touchend", "click"];

describe("armAutoUnlock", () => {
  it("listens for the events that actually count as a user activation", () => {
    core.armAutoUnlock();
    for (const type of GESTURES) expect(browser.window.count(type)).toBe(1);
    // touchstart and a touch pointerdown are not activations: listening for
    // them unlocks nothing on a phone
    expect(browser.window.count("touchstart")).toBe(0);
    expect(browser.window.count("pointerdown")).toBe(0);
  });

  it("does not create an AudioContext until there is a gesture", () => {
    core.armAutoUnlock();
    expect(FakeAudioContext.instances).toHaveLength(0);
    browser.window.dispatch("pointerup");
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it("keeps listening when the first event does not unlock, and stops once running", async () => {
    core.armAutoUnlock();

    // e.g. a touchend that ended a scroll: the browser refuses to start audio
    FakeAudioContext.policy = "reject";
    browser.window.dispatch("touchend");
    await browser.tick();
    expect(FakeAudioContext.last.state).toBe("suspended");
    for (const type of GESTURES) expect(browser.window.count(type)).toBe(1);

    // the next real tap works, and only then do the listeners go away
    FakeAudioContext.policy = "allow";
    browser.window.dispatch("pointerup");
    await browser.tick();
    expect(FakeAudioContext.last.state).toBe("running");
    for (const type of GESTURES) expect(browser.window.count(type)).toBe(0);
  });

  it("ignores Escape, which is not an activation", () => {
    core.armAutoUnlock();
    browser.window.dispatch("keydown", { key: "Escape" });
    expect(FakeAudioContext.instances).toHaveLength(0);
    browser.window.dispatch("keydown", { key: "Enter" });
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it("re-arms when the context stops running again", async () => {
    core.armAutoUnlock();
    browser.window.dispatch("click");
    await browser.tick();
    expect(browser.window.count("click")).toBe(0);

    FakeAudioContext.last.setState("interrupted"); // a phone call
    expect(browser.window.count("click")).toBe(1);

    browser.window.dispatch("touchend");
    await browser.tick();
    expect(FakeAudioContext.last.state).toBe("running");
    expect(browser.window.count("click")).toBe(0);
  });

  it("is idempotent", () => {
    core.armAutoUnlock();
    core.armAutoUnlock();
    expect(browser.window.count("click")).toBe(1);
  });
});

describe("unlock", () => {
  it("resumes from every state that is not running", async () => {
    await core.unlock();
    const ctx = FakeAudioContext.last;
    expect(ctx.state).toBe("running");

    for (const state of ["suspended", "interrupted"] as const) {
      ctx.setState(state);
      await core.unlock();
      expect(ctx.state).toBe("running");
    }
  });

  it("never rejects, even when the browser refuses", async () => {
    FakeAudioContext.policy = "reject";
    await expect(core.unlock()).resolves.toBeUndefined();
  });

  it("starts over with a fresh context after one was closed", async () => {
    await core.unlock();
    const first = core.context();
    await first.close();
    await core.unlock();
    expect(core.context()).not.toBe(first);
    expect(core.context().state).toBe("running");
  });
});

describe("play on a context that is not running", () => {
  it("schedules against the running clock once it resumes", async () => {
    core.play("click"); // first sound ever: the context starts suspended
    const ctx = FakeAudioContext.last;
    await browser.tick();
    expect(ctx.state).toBe("running");
    expect(ctx.started.length).toBeGreaterThan(0);
  });

  it("resumes an interrupted context (iOS) instead of scheduling into the void", async () => {
    await core.unlock();
    const ctx = FakeAudioContext.last;
    ctx.setState("interrupted");
    ctx.currentTime = 12; // the clock stood still at 12s

    FakeAudioContext.policy = "pending";
    core.play("tap");
    expect(ctx.resumeCalls).toBe(2);
    expect(ctx.started).toHaveLength(0); // nothing queued on the dead clock

    // the interruption ends 100ms later; the clock is somewhere new
    vi.advanceTimersByTime(100);
    ctx.currentTime = 12.4;
    ctx.setState("running");
    expect(ctx.started.length).toBeGreaterThan(0);
    for (const n of ctx.started) expect(n.startedAt!).toBeGreaterThanOrEqual(12.4);
  });

  it("drops a sound that waited too long, rather than playing it late", async () => {
    FakeAudioContext.policy = "pending"; // no gesture yet
    core.play("click");
    core.play("click");
    const ctx = FakeAudioContext.last;

    vi.advanceTimersByTime(2000); // the user finally taps two seconds later
    ctx.setState("running");
    expect(ctx.started).toHaveLength(0);

    core.play("click"); // …and from here on sounds play immediately
    expect(ctx.started.length).toBeGreaterThan(0);
  });

  it("gives the very first start longer: a cold iPhone or a headset can take over 250ms", async () => {
    FakeAudioContext.policy = "pending";
    core.play("click");
    const ctx = FakeAudioContext.last;
    vi.advanceTimersByTime(600);
    ctx.setState("running");
    expect(ctx.started.length).toBeGreaterThan(0);

    // Once it has run, a sound kept waiting as long is late, and dropped.
    const before = ctx.started.length;
    ctx.setState("interrupted");
    core.play("click");
    vi.advanceTimersByTime(600);
    ctx.setState("running");
    expect(ctx.started).toHaveLength(before);
  });

  it("lets a sound asked for later wait as much longer", async () => {
    await core.unlock();
    const ctx = FakeAudioContext.last;
    ctx.setState("interrupted");
    FakeAudioContext.policy = "pending";
    core.play("click", { when: 1 });
    vi.advanceTimersByTime(600); // still before it was due
    ctx.setState("running");
    expect(ctx.started.length).toBeGreaterThan(0);
  });

  it("plays a just-requested sound when a later gesture unlocks audio", async () => {
    // pointerdown on a phone is not an activation: play() cannot start audio
    // there, but the pointerup a moment later can.
    core.armAutoUnlock();
    FakeAudioContext.policy = "reject";
    core.play("tap");
    await browser.tick();
    const ctx = FakeAudioContext.last;
    expect(ctx.started).toHaveLength(0);

    vi.advanceTimersByTime(80);
    FakeAudioContext.policy = "allow";
    browser.window.dispatch("pointerup");
    await browser.tick();
    expect(ctx.started.length).toBeGreaterThan(0);
  });

  it("does not play in a hidden tab", async () => {
    await core.unlock();
    browser.document.hidden = true;
    core.play("click");
    expect(FakeAudioContext.last.started).toHaveLength(0);
  });
});

describe("page lifecycle", () => {
  it("resumes on visibilitychange and pageshow once audio has been unlocked", async () => {
    await core.unlock();
    const ctx = FakeAudioContext.last;

    ctx.setState("interrupted");
    browser.document.dispatch("visibilitychange");
    await browser.tick();
    expect(ctx.state).toBe("running");

    ctx.setState("suspended");
    browser.window.dispatch("pageshow"); // restored from the back/forward cache
    await browser.tick();
    expect(ctx.state).toBe("running");
  });

  it("does not try before the first unlock, or while hidden", async () => {
    FakeAudioContext.policy = "pending";
    core.play("click"); // creates the context, cannot start it
    const ctx = FakeAudioContext.last;
    const calls = ctx.resumeCalls;
    browser.document.dispatch("visibilitychange");
    expect(ctx.resumeCalls).toBe(calls);

    FakeAudioContext.policy = "allow";
    await core.unlock();
    ctx.setState("interrupted");
    browser.document.hidden = true;
    const before = ctx.resumeCalls;
    browser.document.dispatch("visibilitychange");
    expect(ctx.resumeCalls).toBe(before);
  });
});

describe("setAudioSession", () => {
  it("sets navigator.audioSession.type where the API exists", () => {
    const audioSession = { type: "auto" };
    vi.stubGlobal("navigator", { audioSession });
    expect(core.setAudioSession("ambient")).toBe(true);
    expect(audioSession.type).toBe("ambient");
  });

  it("is a harmless no-op where it does not", () => {
    vi.stubGlobal("navigator", {});
    expect(core.setAudioSession("ambient")).toBe(false);
    vi.stubGlobal("navigator", undefined);
    expect(core.setAudioSession("ambient")).toBe(false);
  });

  it("reports false when the browser ignores or refuses the type", () => {
    // WebKit drops the assignment in a frame without the microphone policy
    const ignoring = Object.defineProperty({}, "type", { get: () => "auto", set: () => {} });
    vi.stubGlobal("navigator", { audioSession: ignoring });
    expect(core.setAudioSession("ambient")).toBe(false);

    const throwing = Object.defineProperty({}, "type", {
      get: () => "auto",
      set: () => {
        throw new TypeError("not a valid enum value");
      },
    });
    vi.stubGlobal("navigator", { audioSession: throwing });
    expect(core.setAudioSession("ambient")).toBe(false);
  });

  it("is never applied behind the app's back", async () => {
    const audioSession = { type: "auto" };
    vi.stubGlobal("navigator", { audioSession });
    core.armAutoUnlock();
    await core.unlock();
    core.play("click");
    expect(audioSession.type).toBe("auto");
  });
});
