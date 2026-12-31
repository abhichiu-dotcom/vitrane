/** Sends the built page: small, cached where that is safe, and with the rules browsers use to keep it to itself. */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { pipeline } from "node:stream";

const dist = resolve("dist"), types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json", ".glb": "model/gltf-binary", ".mp3": "audio/mpeg", ".txt": "text/plain; charset=utf-8" };

/**
 * Models, textures and sounds are about 20 MB, and Render's free plan allows 5 GB of traffic a month. They are the same
 * files as in the public repository, so on Render they come from jsDelivr instead, a free delivery network for open
 * source projects, pinned to the exact commit that is running. ASSETS_URL points somewhere else, or turns it off when
 * empty. If that network can't be reached, the browser asks this server.
 */
const { RENDER_GIT_REPO_SLUG: repo, RENDER_GIT_COMMIT: commit } = process.env;
const files = process.env.ASSETS_URL ?? (repo && commit ? `https://cdn.jsdelivr.net/gh/${repo}@${commit}/public/` : "");
const site = (process.env.RENDER_EXTERNAL_URL ?? "").replace(/\/$/, ""), elsewhere = files ? " " + new URL(files).origin : "";
const rules = {
  "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()", "cross-origin-opener-policy": "same-origin",
  // blob: is how the model loader hands pictures to the graphics card; wasm is its unpacker. Styles set from code need 'unsafe-inline'.
  "content-security-policy": `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:${elsewhere}; media-src 'self'${elsewhere}; connect-src 'self' ws: wss: data: blob:${elsewhere}; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'`,
  ...(process.env.RENDER ? { "strict-transport-security": "max-age=31536000" } : {}),
};
const pages = new Map<string, { at: number; body: Buffer }>();
/** The page with this server's own address and the address of the big files filled in. */
function page(path: string, lost = false) { const at = statSync(path).mtimeMs, have = pages.get(path); if (have?.at === at) return have.body; const body = Buffer.from(readFileSync(path, "utf8").replaceAll("__FILES__", files).replaceAll("__SITE__", site).replaceAll('"./', lost ? '"/' : '"./')); pages.set(path, { at, body }); return body; }

export function serve(req: IncomingMessage, res: ServerResponse, path: string) {
  const head = req.method === "HEAD", want = path === "/" ? "/index.html" : /^\/(privacy|terms)\/?$/.test(path) ? path.replace(/\/$/, "") + ".html" : path; let file = normalize(join(dist, want)), code = 200;
  if (!file.startsWith(dist + sep)) file = "";
  if (!file || !existsSync(file) || !statSync(file).isFile()) { file = join(dist, "404.html"); code = 404; if (!existsSync(file)) { res.writeHead(404, { "content-type": "text/plain" }); return void res.end(existsSync(dist) ? "Not found" : "Run `npm run build` first."); } }
  const ext = extname(file), type = types[ext] ?? "application/octet-stream", keep = file.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : /[\\/](models|tex|sky|audio)[\\/]/.test(file) ? "public, max-age=86400" : "no-cache";
  if (ext === ".html") { const body = page(file, code === 404); res.writeHead(code, { ...rules, "content-type": type, "content-length": body.length, "cache-control": "no-cache" }); return void res.end(head ? undefined : body); }
  const said = String(req.headers["accept-encoding"] ?? ""), how = /\bbr\b/.test(said) && existsSync(file + ".br") ? "br" : /\bgzip\b/.test(said) && existsSync(file + ".gz") ? "gzip" : "", from = how ? file + (how === "br" ? ".br" : ".gz") : file, s = statSync(from), tag = `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`;
  const headers: Record<string, string | number> = { "x-content-type-options": "nosniff", "access-control-allow-origin": "*", "content-type": type, "cache-control": keep, etag: tag, vary: "accept-encoding", ...(how ? { "content-encoding": how } : {}) };
  if (code === 200 && req.headers["if-none-match"] === tag) { res.writeHead(304, headers); return void res.end(); }
  res.writeHead(code, { ...headers, "content-length": s.size }); if (head) return void res.end();
  pipeline(createReadStream(from), res, () => {}); // closes the file whatever happens: a visitor leaving halfway, or a disk that fails
}
