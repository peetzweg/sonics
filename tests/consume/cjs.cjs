// CJS consumption of the BUILT package — must work under node and bun.
const assert = require("node:assert/strict");
const sonics = require("sonics");

const api = sonics.default ?? sonics;
assert.equal(typeof api, "function", "default export is callable");
assert.equal(typeof sonics.play, "function", "named play present");
assert.ok(Object.keys(sonics.presets).length >= 8, "presets present");
assert.deepEqual(
  sonics.decode(sonics.encode(sonics.presets.tap)),
  sonics.presets.tap,
  "encode/decode round-trips"
);
assert.doesNotThrow(() => sonics.play("tap"), "play is safe without audio");

const { cuelume, cuelumeNames } = require("sonics/presets");
assert.equal(cuelumeNames.length, 17, "cuelume kit ships 17 sounds");
assert.deepEqual(sonics.decode(sonics.encode(cuelume.chime)), cuelume.chime, "kit specs round-trip");
sonics.register(cuelume);
assert.equal(sonics.registered().chime, cuelume.chime, "register() teaches play() the kit");

assert.doesNotThrow(() => sonics.play("definitely-not-a-sound"), "play never throws");

const haptics = require("sonics/haptics");
const { tactile, tactileNames } = require("sonics/presets");
assert.equal(haptics.hapticSupport(), null, "nothing to vibrate under node/bun");
assert.doesNotThrow(() => haptics.feel("click"), "feel is safe without audio or a motor");
assert.equal(tactileNames.length, 11, "tactile kit ships 11 sounds");
assert.deepEqual(tactile.nudge.haptic, haptics.patterns.nudge, "kit sounds carry their haptic");
// the CJS haptics entry must share the CJS core's registry, not load a second copy
sonics.register("mine", { ticks: [{ at: 0 }, { at: 0.05 }] });
assert.equal(haptics.hapticOf("mine").length, 2, "haptics reads the same registry as the core");

console.log(`[cjs] ok — runtime: ${globalThis.Bun ? "bun" : "node"}`);
