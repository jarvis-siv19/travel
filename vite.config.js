import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, open: true },
  build: {
    // The geometry and three.js dominate the bundle; splitting them keeps the
    // app shell cacheable across deploys that only touch app code.
    rollupOptions: {
      output: {
        manualChunks: {
          three: ["three"],
          geo: ["d3-geo", "topojson-client"],
        },
      },
    },
  },
});
