/**
 * A fake Web Audio + DOM, just deep enough to test what sonics does with them.
 *
 * Nothing here makes sound. It records what was asked for — which nodes were
 * created, what was scheduled on them and when — and it lets a test drive the
 * things a real browser decides: whether `resume()` is allowed, when the
 * context is interrupted, when the page is hidden.
 */
import { vi } from "vitest";

export type AutomationEvent = { type: string; value?: number; time: number; extra?: number };

export class FakeParam {
  value: number;
  events: AutomationEvent[] = [];
  constructor(initial = 0) {
    this.value = initial;
  }
  private push(type: string, value: number | undefined, time: number, extra?: number): this {
    for (const n of [value, time, extra]) {
      if (n !== undefined && !Number.isFinite(n)) throw new TypeError(`non-finite ${type}`);
    }
    this.events.push({ type, value, time, extra });
    return this;
  }
  setValueAtTime(v: number, t: number) {
    return this.push("set", v, t);
  }
  linearRampToValueAtTime(v: number, t: number) {
    return this.push("linear", v, t);
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    if (v === 0) throw new RangeError("exponentialRampToValueAtTime: value must be non-zero");
    return this.push("exp", v, t);
  }
  setTargetAtTime(v: number, t: number, timeConstant: number) {
    return this.push("target", v, t, timeConstant);
  }
  cancelScheduledValues(t: number) {
    return this.push("cancel", undefined, t);
  }
  /** The last value an automation event aims for (or the plain `.value`). */
  get target(): number {
    for (let i = this.events.length - 1; i >= 0; i--) {
      const v = this.events[i].value;
      if (v !== undefined) return v;
    }
    return this.value;
  }
}

export class FakeNode {
  outputs: FakeNode[] = [];
  disconnected = false;
  // every node carries every param/field it might need; tests read what matters
  gain = new FakeParam(1);
  frequency = new FakeParam(440);
  Q = new FakeParam(1);
  delayTime = new FakeParam(0);
  type = "";
  buffer: unknown = null;
  loop = false;
  curve: Float32Array | null = null;
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  constructor(
    public kind: string,
    public ctx: FakeAudioContext
  ) {}
  connect(dest: FakeNode): FakeNode {
    this.outputs.push(dest);
    return dest;
  }
  disconnect(): void {
    this.outputs = [];
    this.disconnected = true;
  }
  start(t = 0): void {
    this.startedAt = t;
  }
  stop(t = 0): void {
    this.stoppedAt = t;
  }
}

type Listener = (e: { type: string }) => void;

class FakeTarget {
  listeners = new Map<string, Set<Listener>>();
  addEventListener(type: string, fn: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }
  dispatch(type: string, init: Record<string, unknown> = {}): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ type, ...init });
  }
  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

/** What the fake browser will do with the next `resume()`. */
export type ResumePolicy = "allow" | "reject" | "pending";

export class FakeAudioContext extends FakeTarget {
  static instances: FakeAudioContext[] = [];
  /** Applied to every context; flip it to model "no user gesture yet". */
  static policy: ResumePolicy = "allow";
  static get last(): FakeAudioContext {
    return FakeAudioContext.instances[FakeAudioContext.instances.length - 1];
  }
  static reset(): void {
    FakeAudioContext.instances = [];
    FakeAudioContext.policy = "allow";
  }

  state: "suspended" | "running" | "interrupted" | "closed" = "suspended";
  currentTime = 0;
  sampleRate = 48000;
  nodes: FakeNode[] = [];
  resumeCalls = 0;
  destination = new FakeNode("destination", this);

  constructor() {
    super();
    FakeAudioContext.instances.push(this);
  }

  private make(kind: string): FakeNode {
    const n = new FakeNode(kind, this);
    this.nodes.push(n);
    return n;
  }
  createGain = () => this.make("gain");
  createOscillator = () => this.make("oscillator");
  createBiquadFilter = () => this.make("biquad");
  createBufferSource = () => this.make("source");
  createDelay = () => this.make("delay");
  createWaveShaper = () => this.make("shaper");
  createBuffer(_channels: number, length: number, sampleRate: number) {
    const data = new Float32Array(length);
    return { length, sampleRate, getChannelData: () => data };
  }

  setState(state: FakeAudioContext["state"]): void {
    if (this.state === state) return;
    this.state = state;
    this.dispatch("statechange");
  }
  resume(): Promise<void> {
    this.resumeCalls++;
    const policy = FakeAudioContext.policy;
    if (policy === "reject") return Promise.reject(new Error("NotAllowedError"));
    if (policy === "pending") return new Promise(() => {});
    this.setState("running");
    return Promise.resolve();
  }
  suspend(): Promise<void> {
    this.setState("suspended");
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.setState("closed");
    return Promise.resolve();
  }

  /** Nodes of one kind, in creation order. */
  of(kind: string): FakeNode[] {
    return this.nodes.filter((n) => n.kind === kind);
  }
  /** Sources (oscillators + noise) that have been scheduled to start. */
  get started(): FakeNode[] {
    return this.nodes.filter((n) => n.startedAt !== null);
  }
}

export interface FakeBrowser {
  window: FakeTarget;
  document: FakeTarget & { hidden: boolean };
  navigator: Record<string, unknown>;
  /** Let pending promise callbacks run. */
  tick(): Promise<void>;
}

/**
 * Install the fake globals and return handles to them. Call from `beforeEach`,
 * then `await import("../src/index")` after `vi.resetModules()` so the module
 * under test starts from a clean slate.
 */
export function installFakeBrowser(extraNavigator: Record<string, unknown> = {}): FakeBrowser {
  FakeAudioContext.reset();
  const window = new FakeTarget();
  const document = Object.assign(new FakeTarget(), { hidden: false });
  const navigator = { ...extraNavigator };
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("navigator", navigator);
  return {
    window,
    document,
    navigator,
    tick: async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    },
  };
}

export function uninstallFakeBrowser(): void {
  vi.unstubAllGlobals();
}
