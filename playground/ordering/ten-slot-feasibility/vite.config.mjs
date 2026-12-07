import { defineConfig } from "vite";
import cesium from "vite-plugin-cesium";

// Keep concurrent production edits from reloading an in-progress measurement.
export default defineConfig({
  plugins: [cesium()],
  optimizeDeps: { include: ["cesium"] },
  server: { host: "127.0.0.1", port: 7893, strictPort: true, hmr: false },
});
