import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  // Prebundle the lazy video player dependency before the first preview opens.
  optimizeDeps: { include: ["hls.js"] },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/admin": "http://127.0.0.1:8080",
      "/api": "http://127.0.0.1:8080",
      "/media": "http://127.0.0.1:8080",
      "/legal": "http://127.0.0.1:8080",
    },
  },
});
