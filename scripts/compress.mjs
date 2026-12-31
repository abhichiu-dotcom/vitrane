// After a build: packs scripts and styles once, as small as they get, so the server never has to do it for a visitor.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
const dir = "dist/assets/"; for (const f of readdirSync(dir)) if (/\.(js|css)$/.test(f)) { const b = readFileSync(dir + f); writeFileSync(dir + f + ".br", brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } })); writeFileSync(dir + f + ".gz", gzipSync(b, { level: 9 })); }
