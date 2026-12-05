import { defineConfig, type Options } from "tsup";

export default defineConfig(() => {
  const shared: Partial<Options> = {
    format: ["cjs", "esm"],
    dts: true,
    target: "es2022",
    treeshake: true,
    // ship the library ESM unminified so consumers' bundlers can tree-shake it
    // (and so the /* @__PURE__ */ annotation on the default export survives)
    minify: false,
  };

  return [
    // Core — no dependencies
    {
      ...shared,
      entry: { index: "src/index.ts" },
      clean: true,
    },
    // Add-on preset kits — plain data, kept out of the core bundle
    {
      ...shared,
      entry: { "presets/index": "src/presets/index.ts" },
      external: ["sonics"],
    },
    // Haptics — the tactile half; shares the core's registry, so the core is external
    {
      ...shared,
      entry: { "haptics/index": "src/haptics/index.ts" },
      external: ["sonics"],
    },
    // React bindings — react is external
    {
      ...shared,
      entry: { "react/index": "src/react/index.tsx" },
      external: ["react", "react/jsx-runtime", "sonics", "sonics/haptics"],
      // Hooks and context: a client module for React Server Components. tsup's
      // extra tree-shaking pass (rollup) strips module-level directives, so it
      // is off for this entry — there is nothing in it to shake anyway, every
      // dependency is external.
      banner: { js: '"use client";' },
      treeshake: false,
    },
  ];
});
