import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url));

export default defineConfig({
  // the entry points import each other by package name, exactly as the built files do
  resolve: {
    alias: [
      { find: /^sonics\/haptics$/, replacement: src("haptics/index.ts") },
      { find: /^sonics$/, replacement: src("index.ts") },
    ],
  },
  test: {
    // Node, no DOM: test/fake-audio.ts supplies a fake Web Audio + window where a test needs one
    environment: "node",
    include: ["test/**/*.test.{ts,tsx}"],
  },
});
