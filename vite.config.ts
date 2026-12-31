import { defineConfig } from "vite";
export default defineConfig({
  root: "client", publicDir: "../public", base: "./",
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 1500 },
  esbuild: { jsx: "automatic" },
  server: { port: 5173, proxy: { "/api": "http://localhost:8787", "/play": { target: "ws://localhost:8787", ws: true } } },
});
