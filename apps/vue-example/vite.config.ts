import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      "sonics/haptics": fileURLToPath(
        new URL("../../packages/sonics/src/haptics/index.ts", import.meta.url)
      ),
      "sonics/presets": fileURLToPath(
        new URL("../../packages/sonics/src/presets/index.ts", import.meta.url)
      ),
      sonics: fileURLToPath(new URL("../../packages/sonics/src/index.ts", import.meta.url)),
    },
  },
});
