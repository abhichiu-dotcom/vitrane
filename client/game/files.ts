/**
 * Fetches models, pictures and sounds. The server may name a delivery network that has the same files; if that one
 * is slow, blocked or down, everything comes from the game's own server instead. A hiccup is tried again quietly.
 */
const own = import.meta.env.BASE_URL, named = document.querySelector<HTMLMetaElement>('meta[name="vitrane-files"]')?.content ?? "";
let far = named.startsWith("https://") ? named : "";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** quiet: stop if not a single byte arrives for this long. */
async function once(url: string, got: (n: number) => void, quiet: number): Promise<Uint8Array<ArrayBuffer>> {
  const stop = new AbortController(); let t = setTimeout(() => stop.abort(), quiet), n = 0;
  try {
    const r = await fetch(url, { signal: stop.signal }); if (!r.ok) throw new Error(`${r.status} for ${url}`); if (!r.body) return new Uint8Array(await r.arrayBuffer());
    const parts: Uint8Array[] = [], read = r.body.getReader(); for (;;) { const { done, value } = await read.read(); if (done) break; clearTimeout(t); t = setTimeout(() => stop.abort(), quiet); parts.push(value); n += value.length; got(value.length); }
    const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
  } catch (e) { got(-n); throw e; } finally { clearTimeout(t); }
}
/** version marks our own copy, which browsers keep for a day. The network's copy is tied to one version already. */
export async function bytes(path: string, got: (n: number) => void = () => {}, version = "") {
  if (far) { try { return await once(far + path, got, 9000); } catch { far = ""; } } // one failure is enough to stop asking it
  for (let i = 0; ; i++) { try { return await once(own + path + version, got, 25000); } catch (e) { if (i >= 3) throw e; await wait(600 * 3 ** i); } }
}
/** Points a picture on the page at whichever place has it. */
export function shot(i: HTMLImageElement, name: string) { if (far) i.onerror = () => { i.onerror = null; i.src = `${own}shots/${name}`; }; i.src = `${far || own}shots/${name}`; }
