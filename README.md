# sonics 🔊

**Tiny, dependency-free UI sound effects for the web — with the haptic that goes with each.** Synthesise tactile clicks, taps, toggles, confirmations, and other microinteraction sounds live in the browser with the Web Audio API — no audio files, no network payload, 3.0 kB min+gzip for `import { play }`.

[Try the Web Audio API sound playground](https://peetzweg.github.io/sonics/) · [Read the library API](./packages/sonics/README.md) · `npm install sonics`

sonics is the audio sibling of a haptics library: a small kit for adding _tasteful_ microinteraction sounds (clicks, taps, toggles, confirmations) to a web UI. Every sound is a plain, serialisable object — so you can design one in the playground, copy the spec, and drop it in anywhere.

```js
import { play } from "sonics";
play("click"); // that's it
```

```js
import { feel } from "sonics/haptics";
save.onclick = () => feel("success"); // the sound and its haptic, one call
```

> The audio sibling of [`web-haptics`](https://github.com/lochie/web-haptics): haptic feedback ↔ sonic feedback for the web. `sonics/presets` ships a kit of eleven sounds that pair one to one with web-haptics' presets — same names, onsets lined up to the millisecond.

## Web Audio API UI sound effects

`sonics` is a JavaScript and TypeScript sound-effect library for websites and web apps. It generates short, tasteful interface sounds from small serialisable specs, with optional haptics and React bindings — ideal for buttons, switches, form feedback, navigation, and other UI microinteractions.

It is built for phones as much as for desktops: audio unlocks on the first real gesture and comes back after an interruption, UI sounds can be pinned to iOS's ambient session so they never pause the user's music and obey the silent switch, and a wrong sound name never breaks a button.

## The story

The ElevenLabs onboarding has a genuinely lovely click. It turns out to be a lazy-loaded `click.mp3` — a _recording_. We measured it: two damped resonant "ticks" ~27 ms apart, both near 3.1 kHz, decaying in ~3 ms. That's the acoustic signature of a small mechanical switch — press, then release.

Once you can describe a sound in a handful of numbers, you don't need the file. sonics synthesises it live: a short noise burst (the strike) excites a band-pass filter (the resonant body), which rings and decays. Stack two ticks and you get the tactile press-release. The default `click` preset _is_ that ElevenLabs sound, rebuilt from ~30 lines of Web Audio.

## This repo

A pnpm monorepo (structure inspired by [web-haptics](https://github.com/lochie/web-haptics)):

```
packages/sonics   → the library (published as "sonics"), built with tsup:
                     sonics          the synth — audio only
                     sonics/haptics  feel() and haptic(): Android vibration, the iOS switch
                     sonics/presets  sound kits: cuelume, tactile
                     sonics/react    provider and hooks
site             → the playground: design a sound, hear it, export it
apps/react-example
apps/vanilla-example
apps/vue-example
tests/consume    → imports the BUILT package as ESM and CJS, under node and bun
```

## Develop

```sh
pnpm install
pnpm build          # build the library (tsup → packages/sonics/dist)
pnpm site:dev       # open the playground (Vite; imports the lib source directly)
pnpm example:react  # run the React example
pnpm example:vanilla

pnpm --filter=sonics test      # vitest — Web Audio and the DOM are faked in test/fake-audio.ts
pnpm --filter=sonics lint:pkg  # publint + are-the-types-wrong
pnpm --filter=sonics size      # what each import shape costs, min + gzip (CI enforces budgets)
```

The `site` and examples alias `sonics` to the library **source**, so you can hack on the library and the playground together with no rebuild.

## The playground

`site/` is modelled on the design→export loop of [haptics.lochie.me](https://haptics.lochie.me/): pick a preset, shape it with per-tick sliders, watch the live waveform / spectrum, then export as a shareable string, a JS snippet, a permalink, or a baked WAV.

Its "pairs with web-haptics" section has a button for each of the eleven presets that plays the sound and fires the haptic together, with the pattern drawn as a timeline: haptic pulses as bars, sound ticks as lines on the same axis. Haptics need a phone — Chrome on Android, or Safari on iOS 18+.

## Library docs

See [`packages/sonics/README.md`](./packages/sonics/README.md) for the full API: presets, haptics and `feel()`, the tactile kit, what to know on phones, the tick spec, `encode`/`decode`, `toWav`, the React bindings, and the measured sizes.

## Credit

sonics occupies a specific empty cell: **synth-based** (not file playback), **tasteful UI** (not retro game SFX), tiny/zero-dep, with a designer. It stands on the shoulders of:

- **[ZzFX](https://github.com/KilledByAPixel/ZzFX)** — Frank Force. The sub-1 KB synth + designer + code-export pattern. (Aimed at retro game SFX.)
- **[web-haptics](https://github.com/lochie/web-haptics)** / **[haptics.lochie.me](https://haptics.lochie.me/)** — Lochie Axon, MIT. The sibling-modality library and the design→export loop this mirrors — and the source of everything in `sonics/haptics` that touches a phone: its eleven preset patterns (reproduced value for value in `src/haptics/patterns.ts`, which the `tactile` sound kit takes its timings from), pulse-width modulation over `navigator.vibrate`, and the hidden-switch trick for iOS. Reimplemented rather than depended on, because sonics has no dependencies; the ideas and the numbers are theirs.
- **[sfxr](https://www.drpetter.se/project_sfxr.html)** (DrPetter) and its web ports **[jsfxr](https://github.com/chr15m/jsfxr)** (chr15m) / **[jfxr](https://jfxr.frozenfractal.com/)** (ttencate).
- **[snd-lib](https://snd.dev/)** — DENTSU INC. + STARRYWORKS inc. The tasteful-UI-sound aesthetic (a crafted sample kit).
- **[use-sound](https://github.com/joshwcomeau/use-sound)** — Josh W. Comeau. For popularising "the web needs more (tasteful) sounds."
- **[cuelume](https://github.com/Danilaa1/cuelume)** — Daniel Belyi. Seventeen designed interaction sounds, MIT, ported into `sonics/presets` with the licence notice intact. cuelume builds a sound from layers (a tone with an envelope and an optional pitch glide, or filtered noise) rather than from struck resonators; teaching the sonics tick to do the same is what made the port possible. The sound design is theirs.
- **ElevenLabs** — whose onboarding click is the sound we reverse-engineered as the default preset.

## License

MIT © Philip Poloczek
