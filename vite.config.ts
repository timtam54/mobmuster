import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  // Served as-is and copied into the build. Not public/: that folder holds the
  // reference footage, which must never be bundled.
  publicDir: "static",
  build: {
    // three.js alone is ~1 MB minified (~340 KB gzipped); that's expected for a 3D app.
    chunkSizeWarningLimit: 1500,
  },
  server: {
    port: 3000,
    // Listen on the LAN so the Quest browser can reach the dev server.
    host: true,
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
