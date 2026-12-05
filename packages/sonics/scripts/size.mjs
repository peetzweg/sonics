// What does sonics cost an app? Bundles a few real import shapes against the
// BUILT package (run `pnpm build` first), minifies them the way an app's
// bundler would, and reports min / gzip / brotli.
//
//   node scripts/size.mjs            print the table
//   node scripts/size.mjs --check    also fail if a shape outgrows its budget
//
// The numbers in the READMEs come from here. If you change one, change both.

import { build } from "esbuild";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, gzipSync } from "node:zlib";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
if (!existsSync(dist + "index.mjs")) {
  console.error("size: no build found — run `pnpm build` first");
  process.exit(1);
}

const entry = {
  sonics: dist + "index.mjs",
  "sonics/haptics": dist + "haptics/index.mjs",
  "sonics/presets": dist + "presets/index.mjs",
  "sonics/react": dist + "react/index.mjs",
};

/**
 * Each shape: what an app writes, what is left out of the count (`external`),
 * and the gzip budget in bytes. `absent` are strings that must NOT survive
 * tree-shaking.
 */
const shapes = [
  {
    name: "core · import { play }",
    code: `import { play } from "sonics"; play("click");`,
    budget: 3200,
    absent: ["RIFF", "OfflineAudioContext", "audioSession"],
  },
  {
    name: "core · everything (default import)",
    code: `import sonics from "sonics"; sonics("click");`,
    budget: 4400,
  },
  {
    name: "haptics · { feel }, on top of the core",
    code: `import { feel } from "sonics/haptics"; feel("success");`,
    external: ["sonics"],
    budget: 2100,
  },
  {
    name: "haptics · { feel } + core, all in",
    code: `import { feel } from "sonics/haptics"; feel("success");`,
    budget: 5000,
    absent: ["RIFF"],
  },
  {
    name: "presets · { tactile }",
    code: `import { tactile } from "sonics/presets"; console.log(tactile);`,
    budget: 1000,
    absent: ["sparkle"],
  },
  {
    name: "presets · { cuelume }",
    code: `import { cuelume } from "sonics/presets"; console.log(cuelume);`,
    budget: 1200,
    absent: ["nudge"],
  },
  {
    name: "react · { useSound }, on top of the core",
    code: `import { useSound } from "sonics/react"; console.log(useSound);`,
    external: ["sonics", "react"],
    budget: 400,
    absent: ["vibrate"],
  },
  {
    name: "react · provider + useSound, on top of the core",
    code: `import { SonicsProvider, useSound, useSonics } from "sonics/react"; console.log(SonicsProvider, useSound, useSonics);`,
    external: ["sonics", "react"],
    budget: 1300,
    absent: ["aria-hidden"], // the haptics engine: only its on/off switch may come along
  },
  {
    name: "react · provider + useFeel, with haptics",
    code: `import { SonicsProvider, useFeel, useSonics } from "sonics/react"; console.log(SonicsProvider, useFeel, useSonics);`,
    external: ["sonics", "react"],
    budget: 3200,
  },
];

const check = process.argv.includes("--check");
const kb = (n) => (n / 1000).toFixed(2).padStart(6) + " kB";
let failed = false;

console.log(`\n${"".padEnd(46)}     min      gzip    brotli    budget (gzip)`);
for (const shape of shapes) {
  const external = shape.external ?? ["react"];
  const alias = Object.fromEntries(
    Object.entries(entry).filter(([name]) => !external.includes(name))
  );
  const result = await build({
    stdin: { contents: shape.code, resolveDir: dist, loader: "js" },
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    write: false,
    legalComments: "none",
    logLevel: "silent",
    external,
    alias,
  });
  const out = result.outputFiles[0].contents;
  const gzip = gzipSync(out, { level: 9 }).length;
  const brotli = brotliCompressSync(out).length;
  const text = Buffer.from(out).toString();
  const leaked = (shape.absent ?? []).filter((s) => text.includes(s));
  const over = gzip > shape.budget;
  if (over || leaked.length) failed = true;
  console.log(
    `${shape.name.padEnd(46)} ${kb(out.length)} ${kb(gzip)} ${kb(brotli)}   ${kb(shape.budget)}` +
      (over ? "  ✗ over budget" : "") +
      (leaked.length ? `  ✗ not tree-shaken: ${leaked.join(", ")}` : "")
  );
}
console.log("");

if (check && failed) {
  console.error("size: a shape is over its budget or carries code it should not. See above.");
  process.exit(1);
}
