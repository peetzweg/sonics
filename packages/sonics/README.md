# sonics

**Tiny, dependency-free UI sounds you can feel.** Clicks, taps, toggles and confirmations, synthesised in the browser with the Web Audio API — no audio files, no network payload — and the haptic that goes with each one.

Every sound is a plain, serialisable object, so you can design one in the [playground](https://peetzweg.github.io/sonics/), copy the spec, and replay it anywhere.

```js
import { play } from "sonics";

play("click"); // that's it
```

```js
import { feel } from "sonics/haptics";

save.addEventListener("click", () => feel("success")); // the sound and its haptic, one call
```

## Install

```sh
npm install sonics
```

Zero dependencies. Four entry points, and you only pay for the ones you import:

| import           | what                                           | min + gzip                  |
| ---------------- | ---------------------------------------------- | --------------------------- |
| `sonics`         | the synth: `play`, presets, the spec, export   | 3.0 kB for `{ play }`       |
| `sonics/haptics` | `feel` and `haptic`: Android vibration, iOS    | + 2.0 kB                    |
| `sonics/presets` | sound kits: `cuelume` (17), `tactile` (11)     | 1.0 kB / 0.9 kB per kit     |
| `sonics/react`   | provider and hooks; React is a peer dependency | + 0.3 kB for `{ useSound }` |

[How those numbers are measured.](#size)

## Quick start

```js
import { play, sound, armAutoUnlock } from "sonics";

// Browsers keep audio locked until a user gesture. Call once at startup:
armAutoUnlock();

play("click"); // a built-in preset

const tap = sound("tap"); // a reusable trigger
button.addEventListener("click", tap);

play("click", { volume: 0.6, rate: 1.2, humanize: 0.5 }); // tweak per play
```

**Presets:** `click` · `tap` · `tick` · `pop` · `toggleOn` · `toggleOff` · `success` · `error`

`play()` is safe to call from anywhere, with anything. It never throws: a name nobody registered, a mangled string or a spec the browser rejects logs **one** `console.warn` and stays silent — a typo in a sound name must not take the button down with it. It is also a no-op on the server, in a hidden tab, and while muted.

| play option | meaning                                                        | default |
| ----------- | -------------------------------------------------------------- | ------- |
| `volume`    | multiplier for this play                                       | `1`     |
| `rate`      | tape speed: every frequency × rate, every time ÷ rate          | `1`     |
| `humanize`  | 0..1 — random pitch/level jitter, so repeats are not identical | `0`     |
| `when`      | delay before playing, in seconds                               | `0`     |

## Haptics

```js
import { feel, haptic } from "sonics/haptics";

feel("success"); // play the sound and fire the haptic that belongs to it
feel("toggleOn", { volume: 0.7 }); // play options pass through
feel(coin, { haptic: "rigid" }); // choose the pairing yourself
feel("tick", { haptic: false }); // just the sound

haptic("light"); // a haptic on its own
haptic("click"); // …or the haptic of a sound
haptic(12); // 12 ms
haptic([
  { duration: 30, intensity: 0.5 },
  { delay: 60, duration: 40 },
]);
```

**Every sound is a matched pair.** `feel(sound)` fires the sound's own haptic: its `haptic` field if it has one, otherwise a pattern read off its ticks — one pulse per strike, starting exactly where the tick starts, as strong as the tick is loud and as long as it rings. So the built-in `click` is a press and a harder release 27.6 ms apart in the hand as well as in the ear, `toggleOn` rises and `toggleOff` falls — and your own sounds get a haptic without you writing one.

A name means the same thing to `play`, `haptic` and `feel`: the sound registered under it. `haptic()` also answers to eleven pattern names that are not sounds — `light` · `medium` · `heavy` · `soft` · `rigid` · `selection` · `success` · `warning` · `error` · `nudge` · `buzz` (the built-in `success` and `error` sounds take precedence for those two; see [the tactile kit](#the-tactile-kit--pairs-with-web-haptics)).

Call these from a user gesture — a click, a keydown, a `touchend`. That is the only place a phone will honour a haptic.

- `feel(sound, opts?)` — sound + haptic. `opts` are the play options plus `haptic`.
- `haptic(input?, opts?)` — a haptic alone. Returns whether the device was asked to do anything.
- `hapticOf(sound)` — the pattern that belongs to a sound, as data.
- `cancelHaptic()` — stop a pattern that is still running.
- `setHapticsEnabled(on)` / `isHapticsEnabled()` — the tactile counterpart of `setMuted`. Sound and haptics are muted separately: someone with sound off still gets the tap.
- `hapticSupport()` — `"vibrate"`, `"switch"` or `null`: how this browser would be asked.
- `patterns`, `pulseStarts(pulses)`, `toVibrate(pulses)`, `toTicks(pulses)` — the pattern table and what a pattern turns into, for inspection and tests.

Like `play()`, none of them throw, and all of them are no-ops where there is nothing to vibrate.

### How it reaches the phone, and what is not verified

There is no haptics API for the web. There are two workarounds, both taken from [web-haptics](https://github.com/lochie/web-haptics) by Lochie Axon, and sonics picks one by feature detection:

|                                                                          | mechanism                                                                                                                         | what a pattern becomes                                                                                                                  |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Android** (Chrome, and anything with the Vibration API)                | `navigator.vibrate`                                                                                                               | one on/off list. A motor is on or off, so intensity is pulse-width modulation: in each 20 ms cycle it runs for `intensity` of the time. |
| **iOS 18+** (Safari, and the other iOS browsers, which share its engine) | a hidden `<input type="checkbox" switch>`, toggled by clicking its `<label>` — Safari ticks the Taptic Engine when a switch flips | a train of identical ticks: one at each pulse's onset, more for a longer or stronger pulse. There is no intensity and no duration.      |

What that means in practice, stated plainly:

- **Android.** Chrome only vibrates once the user has touched the page. Short PWM pulses feel different on every motor; some phones do not answer to anything under ~10 ms. The patterns are approximations.
- **iOS, the first tick.** It fires synchronously inside your handler. Since Safari 18.4 WebKit only ticks while it is handling a user gesture ([WebKit 288403@main](https://commits.webkit.org/288403@main): "it should not be possible to generate haptic feedback from script alone"), so a `feel()` from a timer, a promise or an effect is silent on an iPhone.
- **iOS, the rest of a pattern.** WebKit hands a gesture on to timers for one second from the gesture's start. sonics therefore sets every later tick as its own timer from inside your handler, and schedules nothing past that second. Reading WebKit's source this should work — web-haptics relies on the same thing — but **it has not been verified on a device by this project**: treat everything after the first tick as best effort.
- **iOS, from `pointerdown` / `touchstart`.** Not verified. A touch that has not ended yet may not count as a gesture for this purpose; `click` and `touchend` do.
- **Installed PWAs, and iOS versions newer than this release.** Not verified. The whole mechanism is a side effect of a form control, not an API, and WebKit may narrow it further.
- Desktop browsers: Chrome has `navigator.vibrate` and nothing happens; Safari supports `switch` and nothing ticks.
- The iOS switch is one hidden, inert `<label>` appended to `document.body` on first use (`aria-hidden`, `display: none`, not focusable). Its synthetic clicks are stopped at the label, so they do not reach delegated `click` handlers; a capture-phase listener on `document` or `window` will still see them, with `event.isTrusted === false`.

## The tactile kit — pairs with web-haptics

`sonics/presets` ships `tactile`: eleven sounds, one for each of [web-haptics](https://github.com/lochie/web-haptics)' presets, under the same names.

```js
import { play, register } from "sonics";
import { tactile } from "sonics/presets";
import { feel } from "sonics/haptics";

feel(tactile.success); // a matched pair, no setup

register(tactile); // or teach sonics the eleven names…
feel("nudge"); // …and use them everywhere

haptics.trigger("warning"); // already using web-haptics? keep it,
play("warning"); //            and add the sound that fits
```

`success` · `warning` · `error` · `light` · `medium` · `heavy` · `soft` · `rigid` · `selection` · `nudge` · `buzz`

- **Same onsets, to the millisecond.** A tick in this kit has no start time of its own: it is computed from the pattern's pulses, out of the one table both the kit and `sonics/haptics` read. A test asserts, per sound, that the tick onsets _are_ the pulse starts.
- **Same character.** Intensity is loudness and brightness; duration is body — a longer pulse is a lower, rounder note that rings longer. `rigid` (10 ms, full) is a hard dry tick; `soft` (40 ms, half) a dull thud with no edge; `light` → `medium` → `heavy` one family gaining weight and losing pitch. `success` rises a fifth, `warning` falls a minor third after its hesitation, `error` is four low knocks, `nudge` a firm tap and then a small one, `buzz` a quiet second of low hum.
- **Each sound carries its pattern** in `haptic`, in web-haptics' own shape — `trigger(tactile.error.haptic)` works too.

**`success` and `error`** are also built-in presets, which sound different and are timed differently (the built-in `error` is two ticks; web-haptics' is four). Nothing is overwritten until you ask: the kit is a separate import, and `register(tactile)` makes its eleven the ones `play()`, `haptic()` and `feel()` answer to — the same shadowing `register(cuelume)` does. Either way `feel()` is a matched pair, because it always fires the haptic of the sound it actually plays.

## On phones

**Unlocking.** A browser keeps audio locked until a user gesture. `armAutoUnlock()` listens for the events that actually count as one — `keydown`, `mousedown`, `pointerup`, `touchend`, `click` — and keeps listening until the context is really running. (`touchstart` and a touch `pointerdown` are _not_ activations in the HTML spec; listening for those unlocks nothing on a phone.) Without it, the first `play()` inside a click handler unlocks audio itself, a few milliseconds later than it otherwise would.

**Playing from `pointerdown`.** Fine, and instant, once audio is unlocked. The very first tap is the exception: its `pointerdown` cannot start audio, so that one sound waits for the `pointerup` and plays then — or is dropped if that took longer than 250 ms, because feedback that late is not feedback. Call `armAutoUnlock()` so that this is the only tap it happens to.

**Interruptions.** After a phone call, Siri or a trip to another app, iOS leaves the audio context `"interrupted"` or `"suspended"`. sonics resumes it on the next `play()`, on the next gesture, and when the page comes back (`visibilitychange`, `pageshow`), and schedules against the running clock — the first sound after a resume is neither lost nor played late.

**The user's music, and the silent switch.** If UI sound is the only audio your app plays, say so:

```js
import { setAudioSession } from "sonics";

setAudioSession("ambient");
```

On Safari 16.4+ this sets `navigator.audioSession.type`. `"ambient"` is iOS's ambient category: the sounds mix with whatever the user is listening to instead of pausing or ducking it, and they obey the ring/silent switch. It returns `false`, and changes nothing, in every browser without the API — where Web Audio mixes with other apps anyway.

sonics does not set this for you, because the setting belongs to your whole page, not to sonics. Left alone (`"auto"`), WebKit already treats a page that only uses Web Audio as ambient — but the moment an `<audio>` or `<video>` on the page is audible, the page becomes `"playback"`: other apps go quiet and the silent switch is ignored. Pinning `"ambient"` prevents that; it also means a video on the same page is silenced by the switch, which is why it is your call.

## Roll your own

A sound is a spec — nothing more:

```js
const doorbell = {
  volume: 0.9,
  ticks: [
    { at: 0, gain: 0.5, freq: 2637, q: 8, decay: 0.006, tail: 0.9 }, // E7
    { at: 0.09, gain: 0.55, freq: 3520, q: 8, decay: 0.008, tail: 0.9 }, // A7
  ],
};
play(doorbell);
```

The model, per tick: a short burst of noise strikes a resonant body (a band-pass filter), which rings at `freq` and decays in `decay` seconds. Two ticks a few milliseconds apart are the press and release of a mechanical switch.

| Tick field | meaning                                  | default  |
| ---------- | ---------------------------------------- | -------- |
| `at`       | start time (s), relative to sound start  | `0`      |
| `gain`     | loudness of this tick (0..1)             | `0.5`    |
| `freq`     | resonant frequency (Hz)                  | `3120`   |
| `q`        | band-pass Q — higher = more tonal/ringy  | `7`      |
| `decay`    | amplitude decay time constant (s)        | `0.0032` |
| `noise`    | noise-burst "breath" mix (0..1)          | `1`      |
| `tail`     | pure resonant sine tail level (0..1)     | `0.6`    |
| `bright`   | high attack "tick" transient (0..1)      | `0.55`   |
| `partial`  | high-partial multiplier (`freq*partial`) | `3.3`    |

Beyond the struck-resonator core, a tick can also be a plain voice — a tone
that swells, glides, or breathes:

| Tick field  | meaning                                      | default      |
| ----------- | -------------------------------------------- | ------------ |
| `attack`    | fade-in time (s) — raise it for swells       | `0.0004`     |
| `curve`     | fade-in shape: `"linear"` or `"exp"`         | `"linear"`   |
| `wave`      | oscillator shape for tail + partial          | `"sine"`     |
| `filter`    | filter type for the noise burst              | `"bandpass"` |
| `glideTo`   | glide the tail from `freq` to this Hz        | —            |
| `glideTime` | how long the glide takes (s)                 | `decay`      |
| `ring`      | how much longer the tail rings than the body | `1.25`       |

`decay` is measured from the tick's start, so a long `attack` eats into it
rather than stretching the tick. Set `ring: 1` when you want a plain tone whose
decay means exactly what it says.

A whole sound can also carry a `shimmer` — a short low-passed feedback delay,
the "air" that makes a chime sound like it is in a room rather than in a wire:

```js
play({
  volume: 0.5,
  ticks: [
    {
      freq: 1046.5,
      gain: 0.36,
      attack: 0.006,
      curve: "exp",
      decay: 0.23,
      noise: 0,
      tail: 1,
      bright: 0,
      ring: 1,
    },
  ],
  shimmer: { delay: 0.12, feedback: 0.25, wet: 0.18, lowpass: 4000 },
});
```

…and a `haptic`: the pattern `feel()` fires with it, when the one read off the ticks is not what you want. Pulses are in **milliseconds** (the one place a spec is not in seconds — it is the shape `navigator.vibrate` and web-haptics use):

```js
const saved = {
  ticks: [
    { at: 0, freq: 1760 },
    { at: 0.09, freq: 2637, gain: 0.6 },
  ],
  haptic: [
    { duration: 30, intensity: 0.5 },
    { delay: 60, duration: 40, intensity: 1 },
  ],
};
```

`register(name, spec)` gives a sound a name that `play()`, `haptic()` and `feel()` answer to. Registered names shadow the built-in presets, and `registered()` returns everything currently known.

## The cuelume kit

Seventeen designed interaction sounds by [Daniel Belyi](https://github.com/Danilaa1/cuelume)
(MIT), ported to sonics specs and shipped from a separate subpath so the core
stays small — you only pay the 1.0 kB gzipped if you import it:

```js
import { play, register } from "sonics";
import { cuelume } from "sonics/presets";

play(cuelume.chime); // pass the spec directly — always works

register(cuelume); // or teach sonics the names
play("arrival");
```

`chime` · `sparkle` · `droplet` · `bloom` · `whisper` · `tick` · `press` ·
`release` · `toggle` · `success` · `error` · `page` · `loading` · `ready` ·
`pulse` · `scan` · `arrival`

Because they are ordinary specs, they behave like everything else here: open one
in the playground and drag its sliders, `encode()` it into a permalink, `toWav()`
it into a file, or `feel()` it.

## Design & export

```js
import { encode, decode, resolve, duration, render, toWav } from "sonics";

const str = encode(mySpec); // URL-safe, shareable string
play(str); // an encoded string plays like a name
play(decode(str)); // …or decode it back into a spec

duration("success"); // seconds until it has rung out — for lining up an animation
const blob = await toWav("click"); // bake to a 16-bit WAV Blob if you prefer a file
const buffer = await render(mySpec, { sampleRate: 48000 }); // or an AudioBuffer
```

These are the strict half of the API: where `play()` warns and stays silent, `resolve()`, `decode()`, `duration()`, `render()` and `toWav()` throw (or reject) on a name nobody knows, a string that does not decode, or an object that is not a sound.

## React

React is a peer dependency; nothing else is added.

```jsx
import { SonicsProvider, useSound, useFeel, useSonics, SonicsButton } from "sonics/react";

function App() {
  return (
    <SonicsProvider audioSession="ambient">
      <Toolbar />
    </SonicsProvider>
  );
}

function Toolbar() {
  const click = useSound("click"); // a stable trigger — hand it straight to a handler
  const saved = useFeel("success"); // the sound and its haptic
  const { enabled, toggle, haptics, setHaptics } = useSonics();
  return (
    <>
      <button onClick={click}>Next</button>
      <button
        onClick={() => {
          save();
          saved();
        }}
      >
        Save
      </button>
      <SonicsButton sound="toggleOn" onClick={next}>
        Toggle
      </SonicsButton>
      <label>
        <input type="checkbox" checked={enabled} onChange={toggle} /> Sound
      </label>
      <label>
        <input type="checkbox" checked={haptics} onChange={(e) => setHaptics(e.target.checked)} />{" "}
        Haptics
      </label>
    </>
  );
}
```

- `useSound(sound, opts?)` — a stable trigger. `click()`, `click({ volume: 0.5 })`, or `onClick={click}`.
- `useFeel(sound, opts?)` — the same, with the haptic. `opts.haptic` chooses the pairing.
- `useSonics()` — `{ enabled, setEnabled, toggle, haptics, setHaptics, volume, setVolume, reducedMotion, play }`. Works without a provider.
- `<SonicsButton>` — a button (or any `as=` element) that plays on `click` / `pointerdown` / `hover`.
- `<SonicsProvider>` — optional. The user's settings, in one place:

**Muting, and reduced motion.** The provider keeps two settings, sound and haptics, plus a volume.

- What the user _chooses_ — `setEnabled`, `toggle`, `setHaptics`, `setVolume` — is remembered in localStorage and always wins.
- Everything else is a default, and a default is not stored. `prefers-reduced-motion` is the closest thing the web has to "less going on, please", so while it is set and the user has not chosen, sound and haptics start **off** — live: when the OS setting flips, so do they. `useSonics().reducedMotion` lets you say why it is quiet.
- Nothing is read from the browser until after mount, so server rendering and hydration agree.

| provider prop          | meaning                                                           | default          |
| ---------------------- | ----------------------------------------------------------------- | ---------------- |
| `defaultEnabled`       | sound on/off until the user chooses                               | on\*             |
| `defaultHaptics`       | haptics on/off until the user chooses                             | on\*             |
| `defaultVolume`        | initial volume                                                    | `1`              |
| `respectReducedMotion` | \* start both off under `prefers-reduced-motion`                  | `true`           |
| `storageKey`           | where choices are kept; `false` if your app has its own settings  | `"sonics:prefs"` |
| `audioSession`         | pin the page's audio session — `"ambient"` for UI-sound-only apps | —                |

If your app already has a settings store, skip the provider: `setMuted()`, `setVolume()` and `setHapticsEnabled()` are plain functions, and the hooks work without it.

## What it does without being asked

- **Never breaks the caller.** `play`, `feel` and `haptic` do not throw.
- **Stays out of the way.** Nothing plays in a hidden tab. No `AudioContext` exists until the first sound or gesture. Importing sonics on a server does nothing.
- **One shared `AudioContext`**, resumed from `"suspended"` and `"interrupted"`, replaced if something closes it.
- **Stays clean under a pile-up.** At most 16 sounds ring at once; past that the oldest fades out. The master bus ends in a soft clipper that is exactly linear below 0.7 — one sound passes through untouched — and eases into full scale above it, so a burst of overlapping clicks saturates gently instead of crackling.
- **No clicks of its own.** `setVolume()` glides; `setMuted(true)` fades out what is still ringing; a stolen voice is faded, not cut.

## Size

Measured, not estimated: `pnpm --filter=sonics size` bundles the import shapes an app actually writes against the built package, minifies them with esbuild, and CI fails if one outgrows its budget or still contains code that should have been tree-shaken away.

| what an app imports                               | min     | min + gzip |
| ------------------------------------------------- | ------- | ---------- |
| `import { play } from "sonics"`                   | 6.9 kB  | **3.0 kB** |
| `import sonics from "sonics"` (everything)        | 9.1 kB  | 3.9 kB     |
| `import { feel } from "sonics/haptics"`, on top   | 4.3 kB  | 2.0 kB     |
| …the two together                                 | 11.2 kB | 4.6 kB     |
| `import { tactile } from "sonics/presets"`        | 2.4 kB  | 0.9 kB     |
| `import { cuelume } from "sonics/presets"`        | 5.3 kB  | 1.0 kB     |
| `import { useSound } from "sonics/react"`, on top | 0.6 kB  | 0.3 kB     |

`import { play }` carries no WAV encoder, no offline renderer and no audio-session code; each preset kit comes without the other; `useSound` alone brings no haptics. (npm's "unpacked size" is much larger: the tarball holds CommonJS, ES modules and type declarations for all four entry points, unminified so your bundler can tree-shake them.)

## API at a glance

```ts
// sonics
play(sound, opts?)                 sound(sound, opts?) → trigger
presets                            DEFAULT_TICK
register(name, spec) / register(kit)    registered()
resolve(sound) → Sound             duration(sound, { rate }?) → seconds
encode(spec) → string              decode(string) → Sound
render(sound, opts?) → Promise<AudioBuffer>      toWav(sound, opts?) → Promise<Blob>
armAutoUnlock()                    unlock() → Promise<void>
setAudioSession(type) → boolean
setMuted(bool) / isMuted()         setVolume(n) / getVolume()
isSupported()                      context() → AudioContext

// sonics/haptics
feel(sound, opts?)                 haptic(input?, opts?) → boolean
hapticOf(sound) → Pulse[]          cancelHaptic()
setHapticsEnabled(bool) / isHapticsEnabled()     hapticSupport() → "vibrate" | "switch" | null
patterns                           pulseStarts(pulses) / toVibrate(pulses) / toTicks(pulses)

// sonics/presets
cuelume, cuelumeNames              tactile, tactileNames

// sonics/react
<SonicsProvider>  useSonics()  useSound(sound, opts?)  useFeel(sound, opts?)  <SonicsButton>
```

`sound` is always one of: a spec, a preset or registered name, or an encoded string. Everything is typed; the default export `sonics` is `play` with the whole core API hanging off it.

## Credit

`sonics` occupies a specific empty cell: **synth-based** (not file playback), **tasteful UI** (not retro game SFX), tiny/zero-dep, with a designer. It stands on the shoulders of [ZzFX](https://github.com/KilledByAPixel/ZzFX) (Frank Force), [sfxr](https://www.drpetter.se/project_sfxr.html) (DrPetter) and its web ports [jsfxr](https://github.com/chr15m/jsfxr) / [jfxr](https://jfxr.frozenfractal.com/), [snd-lib](https://snd.dev/), and [use-sound](https://github.com/joshwcomeau/use-sound) (Josh W. Comeau). The default `click` preset was reverse-engineered from the ElevenLabs onboarding sound. See the root README for the full story.

**[web-haptics](https://github.com/lochie/web-haptics)** by Lochie Axon (MIT) is the sibling this library was modelled on, and `sonics/haptics` owes it directly: the eleven haptic patterns in `src/haptics/patterns.ts` are its presets, value for value; the pulse-width-modulation cycle, the tick spacing, and both mechanisms — `navigator.vibrate` with PWM, and the hidden switch for iOS — are its ideas. They are reimplemented here, because sonics has no dependencies, with the licence notice in the source. The sounds of the `tactile` kit are original to sonics; their names and timings are web-haptics'.

The seventeen sounds in the `cuelume` kit are the [cuelume](https://github.com/Danilaa1/cuelume)
palette — designed by **Daniel Belyi**, MIT-licensed, ported here with the
licence notice kept intact in `src/presets/cuelume.ts`. The sound design is
theirs; only the translation into sonics specs is ours.

## License

MIT © Philip Poloczek
