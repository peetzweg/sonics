import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "sonics/react": fileURLToPath(
        new URL("../../packages/sonics/src/react/index.tsx", import.meta.url)
      ),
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
