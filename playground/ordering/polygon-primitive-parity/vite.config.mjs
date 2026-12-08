import { defineConfig } from "vite";
import cesium from "vite-plugin-cesium";

export default defineConfig({
  plugins: [cesium()],
  optimizeDeps: { include: ["cesium"] },
  server: { host: "127.0.0.1", port: 7897, strictPort: true, hmr: false },
});

