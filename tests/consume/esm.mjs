// ESM consumption of the BUILT package — must work under node and bun.
import assert from "node:assert/strict";
import sonics, { play, sound, presets, encode, decode, isSupported, register, registered } from "sonics";
import { cuelume, cuelumeNames, tactile, tactileNames } from "sonics/presets";
import { feel, haptic, hapticOf, hapticSupport, patterns, pulseStarts, toVibrate } from "sonics/haptics";

assert.equal(typeof sonics, "function", "default export is callable");
assert.equal(typeof sonics.play, "function", "default carries the api");
assert.ok(Object.keys(presets).length >= 8, "presets present");
assert.deepEqual(decode(encode(presets.click)), presets.click, "encode/decode round-trips");
assert.equal(typeof isSupported(), "boolean", "isSupported returns a boolean");
assert.doesNotThrow(() => play("click"), "play is safe without audio");
assert.equal(typeof sound("tap"), "function", "sound returns a trigger");

// The add-on kit resolves through its own subpath and is plain, shareable data.
assert.equal(cuelumeNames.length, 17, "cuelume kit ships 17 sounds");
assert.deepEqual(decode(encode(cuelume.arrival)), cuelume.arrival, "kit specs round-trip");
assert.ok(cuelume.droplet.ticks[0].glideTo > 0, "glide survives the build");
assert.ok(cuelume.chime.shimmer.feedback > 0, "shimmer survives the build");

register(cuelume);
assert.equal(registered().arrival, cuelume.arrival, "register() teaches play() the kit");
assert.doesNotThrow(() => play("arrival"), "registered names are safe without audio");

// A wrong name must never break the handler it is called from.
assert.doesNotThrow(() => play("definitely-not-a-sound"), "play never throws");

// Haptics: its own subpath, sharing the core's registry; a no-op without a device.
assert.equal(hapticSupport(), null, "nothing to vibrate under node/bun");
assert.equal(haptic("light"), false, "haptic is a no-op without a device");
assert.doesNotThrow(() => feel("success"), "feel is safe without audio or a motor");
assert.deepEqual(pulseStarts(patterns.error), [0, 80, 160, 240], "the pattern table survives the build");
assert.deepEqual(toVibrate(patterns.heavy), [35], "patterns flatten for navigator.vibrate");
assert.equal(hapticOf("click").length, 2, "a sound's haptic is read through the shared core");

// The tactile kit: web-haptics' eleven names, each sound carrying its pattern.
assert.equal(tactileNames.length, 11, "tactile kit ships 11 sounds");
assert.deepEqual(tactile.success.haptic, patterns.success, "kit sounds carry their haptic");
assert.deepEqual(
  [...new Set(tactile.error.ticks.map((t) => Math.round(t.at * 1000)))],
  pulseStarts(patterns.error),
  "kit onsets are the pattern's pulse starts"
);
register(tactile);
assert.deepEqual(hapticOf("error"), patterns.error, "registering the kit pairs the names");

console.log(
  `[esm] ok — ${Object.keys(presets).length} presets + ${cuelumeNames.length} cuelume + ${tactileNames.length} tactile, runtime: ${globalThis.Bun ? "bun" : "node"}`
);
