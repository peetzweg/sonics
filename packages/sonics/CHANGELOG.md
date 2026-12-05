# sonics

## 0.3.0

### Minor Changes

- 8438358: Make sonics dependable on phones, and let you feel it: haptics, a sound kit that pairs with web-haptics, and a round of fixes to unlocking, `rate`, and error handling.

  ### New
  - **`sonics/haptics`** — a separate entry point, so the core stays audio-only. `feel(sound)` plays a sound and fires the haptic that belongs to it: the sound's `haptic` field (new, optional, on the spec) or a pattern read off its ticks, so every sound is a matched pair. `haptic(input)` fires one alone. Uses `navigator.vibrate` on Android and the hidden `<input switch>` trick on iOS 18+; both, and the eleven pattern presets, come from [web-haptics](https://github.com/lochie/web-haptics) by Lochie Axon (MIT) and are reimplemented with credit. Also `hapticOf`, `cancelHaptic`, `setHapticsEnabled`, `hapticSupport`, `patterns`.
  - **`tactile`** in `sonics/presets` — eleven sounds named and timed after web-haptics' presets (`success`, `warning`, `error`, `light`, `medium`, `heavy`, `soft`, `rigid`, `selection`, `nudge`, `buzz`). Tick onsets are computed from the haptic patterns, so they line up to the millisecond. `success` and `error` only replace the built-ins if you `register(tactile)`.
  - **`setAudioSession("ambient")`** — pins the page's audio session on Safari 16.4+, so UI sounds mix with the user's music and obey the iPhone's silent switch. Explicit, because the setting is page-wide; a no-op where the API does not exist.
  - **`resolve(sound)`** and **`duration(sound, { rate })`** are exported; `render()` takes a `rate`.
  - **React:** `useFeel`, a `haptics` / `setHaptics` setting and `reducedMotion` on `useSonics()`, and `storageKey`, `respectReducedMotion`, `defaultHaptics`, `audioSession` props on the provider.

  ### Fixed
  - **Auto-unlock did not work on phones.** `armAutoUnlock()` listened for `touchstart` and `pointerdown`, which are not user activations for touch, and removed its listeners after the first event. It now listens for `keydown`, `mousedown`, `pointerup`, `touchend` and `click`, and keeps listening until the context is running.
  - **iOS `"interrupted"`.** `play()` and `unlock()` resume from every non-running state, on the next gesture and on `visibilitychange` / `pageshow`. A sound asked for while the context is stopped is scheduled against the running clock once it resumes, or dropped after 250 ms (1 s the very first time the context starts, and longer by its `when`) — never played late.
  - **`rate` now means one thing**: every frequency × rate, every time ÷ rate. It used to skip `glideTo`, `glideTime`, `attack` and the shimmer.
  - **Sounds cut short or never heard:** the cleanup timer ignored `when` (a sound scheduled further ahead than its own length was disconnected before it started), cut the shimmer tail early at `rate` > 1, and under-measured ticks with `ring` < 1.
  - **React:** the provider no longer stores defaults as if the user had chosen them (which made "off, because of reduced motion" permanent), no longer reads storage during render (hydration), and `useSound`'s trigger is now really stable and can be passed straight to `onClick`.
  - **`sonics/react` ships its `"use client"` directive.** It was configured but stripped by the build, so importing the provider or a hook from a React Server Component failed.
  - The playground's built-in `tick` / `success` / `error` buttons loaded the cuelume sounds of the same name.

  ### Changed — worth a look when upgrading
  - **`play()` no longer throws.** An unknown name, a bad encoded string or a spec the browser rejects logs one `console.warn` and stays silent, so a typo cannot break a click handler. If you relied on the throw, call `resolve()` first.
  - **`decode()` is stricter**: it throws on valid JSON that is not a sound spec.
  - **`unlock()` never rejects.**
  - **`setMuted(true)` also fades out what is still ringing**, and `setVolume()` glides instead of stepping.
  - **Overlapping sounds:** at most 16 ring at once (of those ringing, the one that ends soonest fades out; a sound scheduled for later doesn't count against one ringing now), and the master bus ends in a soft clipper that is linear below 0.7. A single sound is unchanged — every built-in and cuelume preset renders to the same samples as 0.2.0.
  - **The core is bigger.** `import { play }` is 3.0 kB min+gzip (it was 1.8 kB); everything is 3.9 kB (was 2.7 kB). That is the price of the fixes above. The README's "~3 KB" was never measured; sizes now come from `pnpm --filter=sonics size`, which CI holds to a budget.
  - **`armAutoUnlock()` resumes a context that stops**, on the next key or click, including one you suspended yourself with `context().suspend()`. The React provider always arms it.
  - React: stored preferences from 0.2 are read as the user's choices. `SonicsControls` has three new fields.

## 0.2.0

### Minor Changes

- 380392f: Extend the tick spec so a sound can be more than a struck resonator, and ship the cuelume palette as an add-on kit.

  `Tick` gains six optional fields — `attack`, `curve`, `wave`, `filter`, `glideTo`/`glideTime`, and `ring` — and `Sound` gains `shimmer`, a short low-passed feedback delay. Every one of them is optional and defaults to the previous behaviour, so existing specs, encoded strings and presets are unchanged; the built-in presets render bit-identically.

  New `register(name, spec)` / `register(kit)` teaches `play()` extra names, and `registered()` lists everything it answers to.

  New `sonics/presets` subpath exports `cuelume`: the seventeen interaction sounds designed by Daniel Belyi for [cuelume](https://github.com/Danilaa1/cuelume) (MIT), ported to sonics specs so they can be tweaked in the playground, shared as encoded strings, and baked to WAV. It is a separate entry point, so the core bundle only grows for consumers who import it.

### Patch Changes

- 081fcda: Packaging fixes for correct types + tree-shaking:

  - Split the `exports` `types` per condition (`import` → `.d.mts`, `require` → `.d.ts`) so ESM consumers get ESM-interpreted types.
  - The React bindings now import the core by package name, so an ESM consumer loads the ESM core (one shared `AudioContext`, not a duplicate CJS instance).
  - Ship the library ESM **unminified** and mark the default export `/* @__PURE__ */`, so bundlers can tree-shake: `import { play }` now drops unused code like `render`/`toWav`.
  - Add `type`/`engines` fields. Verified with `publint` and `are-the-types-wrong`.

## 0.1.0

### Minor Changes

- b726df7: Initial release. `sonics` synthesises tasteful, dependency-free UI microinteraction sounds in the browser with the Web Audio API — no audio files. Ships a small set of presets (click, tap, tick, pop, toggle on/off, success, error), a serialisable sound spec with `encode`/`decode`, WAV export, and React bindings (`sonics/react`).
