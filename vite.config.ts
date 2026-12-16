import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // When this version was built (shown small on the start screen, to check a device has the latest).
  define: {
    __BUILD_TIME__: JSON.stringify(
      new Date().toLocaleString("en-AU", {
        timeZone: "Australia/Brisbane",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }),
    ),
  },
  // `npm run dev:vr` serves over https with a self-signed certificate: the Quest browser only allows VR
  // on https (or localhost), so this is how the headset tries a local build before it's pushed.
  plugins: [react(), tailwindcss(), ...(process.env.VR_HTTPS ? [basicSsl()] : [])],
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
    // Over https Vite uses HTTP/2, which crashes this Node version (22.10) under load; any proxy entry
    // makes it use HTTP/1.1 instead. Nothing is served at this path.
    ...(process.env.VR_HTTPS ? { proxy: { "/__http1": "http://127.0.0.1:9" } } : {}),
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
