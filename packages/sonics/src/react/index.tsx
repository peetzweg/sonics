/*!
 * sonics/react — tiny React bindings for sonics. React is a peer dependency.
 * License: MIT.
 */

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ElementType,
  type ReactNode,
} from "react";
import sonics, {
  play,
  armAutoUnlock,
  setAudioSession,
  setMuted,
  setVolume,
  type AudioSessionType,
  type SoundInput,
  type PlayOptions,
} from "sonics";
import { feel, setHapticsEnabled, type FeelOptions } from "sonics/haptics";

export interface SonicsControls {
  /** Is sound on? */
  enabled: boolean;
  setEnabled: (v: boolean) => void;
  /** Flip sound on/off. */
  toggle: () => void;
  /** Are haptics on? Independent of sound: a user can silence one and keep the other. */
  haptics: boolean;
  setHaptics: (v: boolean) => void;
  volume: number;
  setVolume: (v: number) => void;
  /** The OS asks for reduced motion, and the provider is honouring it. */
  reducedMotion: boolean;
  play: (sound: SoundInput, opts?: PlayOptions) => void;
}

const SonicsContext = createContext<SonicsControls | null>(null);

/** What the user has explicitly chosen. Nothing else is ever stored. */
interface Prefs {
  enabled?: boolean;
  haptics?: boolean;
  volume?: number;
}

function loadPrefs(key: string | false): Prefs {
  if (!key) return {};
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "{}") as Record<string, unknown>;
    const prefs: Prefs = {};
    if (typeof raw.enabled === "boolean") prefs.enabled = raw.enabled;
    if (typeof raw.haptics === "boolean") prefs.haptics = raw.haptics;
    if (typeof raw.volume === "number" && raw.volume >= 0) prefs.volume = raw.volume;
    return prefs;
  } catch {
    return {}; // no storage, or something else's data under our key
  }
}

function savePrefs(key: string | false, prefs: Prefs): void {
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    /* storage unavailable (private mode, quota) — the choice still holds for this visit */
  }
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
// useLayoutEffect warns during server rendering on React < 19; there is nothing to lay out there anyway
const useBrowserLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface SonicsProviderProps {
  children?: ReactNode;
  /** Sound on or off until the user chooses. Default: on, unless reduced motion is requested. */
  defaultEnabled?: boolean;
  /** Haptics on or off until the user chooses. Default: on, unless reduced motion is requested. */
  defaultHaptics?: boolean;
  /** Initial volume, 0..1. Default 1. */
  defaultVolume?: number;
  /**
   * The localStorage key the user's choices are kept under, or `false` to keep
   * nothing (when your app has its own settings store). Default "sonics:prefs".
   */
  storageKey?: string | false;
  /**
   * `prefers-reduced-motion` is the closest thing the web has to "less going
   * on, please". While it is set and the user has not chosen for themselves,
   * sound and haptics start off. Pass `false` to ignore it. Default true.
   */
  respectReducedMotion?: boolean;
  /**
   * Pin the page's audio session (Safari 16.4+). `"ambient"` is right for an
   * app whose only audio is UI sound: it mixes with the user's music and obeys
   * the iPhone's silent switch. Default: leave the page's session alone.
   */
  audioSession?: AudioSessionType;
}

/**
 * Optional provider: the user's sound / haptics / volume settings, in one
 * place.
 *
 * - A setting the user changes is remembered (localStorage). A default is
 *   not — so a default can still follow the OS, or a later release.
 * - Under `prefers-reduced-motion`, sound and haptics start off, live: the
 *   moment the OS setting flips, so do they — until the user decides.
 * - Arms audio auto-unlock on the first gesture.
 * - Safe to server-render: nothing is read from the browser until after
 *   mount, so the first client render matches the server's.
 */
export function SonicsProvider({
  children,
  defaultEnabled,
  defaultHaptics,
  defaultVolume = 1,
  storageKey = "sonics:prefs",
  respectReducedMotion = true,
  audioSession,
}: SonicsProviderProps) {
  const [prefs, setPrefs] = useState<Prefs>({});
  const [reduced, setReduced] = useState(false);

  const quiet = respectReducedMotion && reduced;
  const enabled = prefs.enabled ?? defaultEnabled ?? !quiet;
  const haptics = prefs.haptics ?? defaultHaptics ?? !quiet;
  const volume = prefs.volume ?? defaultVolume;

  // Keep the engine in step with the settings. A layout effect, so it has
  // happened before any child's effect can make a sound.
  useBrowserLayoutEffect(() => {
    setMuted(!enabled);
    setVolume(volume);
    setHapticsEnabled(haptics);
  }, [enabled, volume, haptics]);

  // Read what the browser knows — the stored choices and the OS setting —
  // after mount rather than during render, so hydration never mismatches.
  useBrowserLayoutEffect(() => {
    const stored = loadPrefs(storageKey);
    const mq = typeof window.matchMedia === "function" ? window.matchMedia(REDUCED_MOTION) : null;
    const startQuiet = respectReducedMotion && !!mq?.matches;
    // apply to the engine right now; the re-render below only catches React up
    setMuted(!(stored.enabled ?? defaultEnabled ?? !startQuiet));
    setHapticsEnabled(stored.haptics ?? defaultHaptics ?? !startQuiet);
    setVolume(stored.volume ?? defaultVolume);
    setPrefs(stored);
    if (!mq) return;
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    // Safari < 14 only has the deprecated addListener
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", onChange);
      else mq.removeListener(onChange);
    };
    // the defaults are read once, at mount, like every `default*` prop in React
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, respectReducedMotion]);

  useEffect(() => {
    armAutoUnlock();
  }, []);

  useEffect(() => {
    if (audioSession) setAudioSession(audioSession);
  }, [audioSession]);

  // The latest values, for the setters — which must stay stable.
  const latest = useRef({ prefs, enabled });
  latest.current = { prefs, enabled };

  const choose = useCallback(
    (choice: Prefs) => {
      const next = { ...latest.current.prefs, ...choice };
      // Both, so a second call in the same tick (toggle twice) sees the first one's result.
      latest.current = { prefs: next, enabled: choice.enabled ?? latest.current.enabled };
      setPrefs(next);
      savePrefs(storageKey, next);
    },
    [storageKey]
  );

  const value = useMemo<SonicsControls>(
    () => ({
      enabled,
      setEnabled: (v) => choose({ enabled: !!v }),
      toggle: () => choose({ enabled: !latest.current.enabled }),
      haptics,
      setHaptics: (v) => choose({ haptics: !!v }),
      volume,
      setVolume: (v) => choose({ volume: Math.max(0, +v || 0) }),
      reducedMotion: quiet,
      play,
    }),
    [enabled, haptics, volume, quiet, choose]
  );

  return createElement(SonicsContext.Provider, { value }, children);
}

const nothing = (): void => {};
const NO_PROVIDER: SonicsControls = {
  enabled: true,
  setEnabled: nothing,
  toggle: nothing,
  haptics: true,
  setHaptics: nothing,
  volume: 1,
  setVolume: nothing,
  reducedMotion: false,
  play,
};

/** Access the provider's controls. Falls back to a provider-less shim that
 *  always plays, so it's safe to call without a <SonicsProvider>. */
export function useSonics(): SonicsControls {
  return useContext(SonicsContext) ?? NO_PROVIDER;
}

/** Any DOM or React event — what a handler prop passes to its function. */
type EventLike = { currentTarget: unknown };

/**
 * A trigger from `useSound` / `useFeel`. Call it with per-call options, or
 * with nothing — or hand it straight to a handler prop: `onClick={trigger}`
 * passes it the click event, which it recognises and ignores.
 */
export type Trigger<Options> = (opts?: Options | EventLike) => void;

function asOptions<T extends object>(arg: T | EventLike | undefined): T | undefined {
  if (!arg || typeof arg !== "object" || "currentTarget" in arg) return undefined;
  return arg;
}

/**
 * The main hook. Returns a stable trigger you can drop onto any handler.
 *
 *   const click = useSound("click");
 *   <button onClick={click}>Save</button>
 *
 * The trigger never changes identity, and takes per-call options:
 * `click({ volume: 0.5 })`.
 */
export function useSound(sound: SoundInput, opts?: PlayOptions): Trigger<PlayOptions> {
  const ref = useRef({ sound, opts });
  ref.current = { sound, opts };
  return useCallback((overrideOpts) => {
    const { sound: s, opts: o } = ref.current;
    const extra = asOptions(overrideOpts);
    play(s, extra ? { ...o, ...extra } : o);
  }, []);
}

/**
 * `useSound`, with the haptic: a stable trigger that plays the sound and
 * fires the haptic that belongs to it (see `feel` in `sonics/haptics`).
 *
 *   const saved = useFeel("success");
 *   <button onClick={() => { save(); saved(); }}>Save</button>
 *
 *   const coin = useFeel(coinSound, { haptic: "rigid" });   // choose the pairing
 *
 * Call it from a gesture handler — that is the only place a phone will
 * honour a haptic. Sound and haptics follow the provider's two settings
 * independently.
 */
export function useFeel(sound: SoundInput, opts?: FeelOptions): Trigger<FeelOptions> {
  const ref = useRef({ sound, opts });
  ref.current = { sound, opts };
  return useCallback((overrideOpts) => {
    const { sound: s, opts: o } = ref.current;
    const extra = asOptions(overrideOpts);
    feel(s, extra ? { ...o, ...extra } : o);
  }, []);
}

export interface SonicsButtonProps {
  sound?: SoundInput;
  soundOpts?: PlayOptions;
  /** Which event fires the sound. Default "click". */
  on?: "click" | "pointerdown" | "hover";
  /** Element or component to render. Default "button". */
  as?: ElementType;
  onClick?: (e: unknown) => void;
  onPointerDown?: (e: unknown) => void;
  onPointerEnter?: (e: unknown) => void;
  children?: ReactNode;
  [prop: string]: unknown;
}

/** Drop-in button that plays a sound on click / pointerdown / hover. */
export function SonicsButton({
  sound = "click",
  soundOpts,
  on = "click",
  as = "button",
  onClick,
  onPointerDown,
  onPointerEnter,
  children,
  ...rest
}: SonicsButtonProps) {
  const trigger = useSound(sound, soundOpts);
  return createElement(
    as,
    {
      ...rest,
      onClick: (e: unknown) => {
        if (on === "click") trigger();
        onClick?.(e);
      },
      onPointerDown: (e: unknown) => {
        if (on === "pointerdown") trigger();
        onPointerDown?.(e);
      },
      onPointerEnter: (e: unknown) => {
        if (on === "hover") trigger();
        onPointerEnter?.(e);
      },
    },
    children
  );
}

export { sonics };
export default useSonics;
