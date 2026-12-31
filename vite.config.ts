import { resolve } from "node:path";
import { defineConfig } from "vite";
/** Where the pages about privacy and terms are, for a copy that comes without them. */
const LIVE = "https://vitrane.onrender.com/";
const page = (n: string) => resolve(import.meta.dirname, "client", n + ".html");
export default defineConfig(({ mode }) => ({
  root: "client", publicDir: "../public", base: "./",
  // the server fills these in for the real site; a copy without that server loads its files from beside itself
  plugins: [{ name: "alone", apply: () => true, transformIndexHtml: (html) => (mode === "production" ? html : html.replaceAll("__FILES__", "").replaceAll("__SITE__/", "./").replaceAll("./privacy.html", LIVE + "privacy").replaceAll("./terms.html", LIVE + "terms")) }],
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 1500, rollupOptions: { input: mode === "practice" ? page("index") : Object.fromEntries(["index", "privacy", "terms", "404"].map((n) => [n, page(n)])) } },
  esbuild: { jsx: "automatic" },
  server: { port: 5173, proxy: { "/api": "http://localhost:8787", "/play": { target: "ws://localhost:8787", ws: true } } },
}));
