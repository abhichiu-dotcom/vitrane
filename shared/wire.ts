/**
 * Positions and trail points travel as numbers packed into bytes, less than half of what the same thing takes as text.
 * They are nearly all of what a match sends: 20 times a second to every rider. Everything else is rare and stays JSON.
 *
 *   1 byte kind, 4 tick, 2 arena size, 1 how many riders, 1 how many trail points
 *   24 bytes for each rider, 15 for each trail point, then the other events and the scores as JSON
 *
 * Each trail point also says how many other events came before it, because their order matters.
 */
import type { Ev } from "./sim.ts";
import type { Row, ToClient } from "./protocol.ts";

type Snap = Extract<ToClient, { t: "s" }>; type Point = Extract<Ev, { 0: "p" }>;
const HEAD = 9, EACH = 24, POINT = 15, near = (v: number, k: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v * k)));

export function encode(m: Snap): Uint8Array {
  const { c, g, x } = m, points: [Point, number][] = [], rest: Ev[] = []; for (const e of m.e ?? []) if (e[0] === "p" && points.length < 255) points.push([e, rest.length]); else rest.push(e);
  const tail = rest.length || c || g || x !== undefined ? new TextEncoder().encode(JSON.stringify({ e: rest.length ? rest : undefined, c, g, x })) : null, out = new Uint8Array(HEAD + m.r.length * EACH + points.length * POINT + (tail?.length ?? 0)), v = new DataView(out.buffer);
  v.setUint8(0, 1); v.setUint32(1, m.k); v.setUint16(5, near(m.h, 250, 0, 65535)); v.setUint8(7, m.r.length); v.setUint8(8, points.length); let o = HEAD;
  const at = (o: number, px: number, pz: number) => { v.setInt16(o, near(px, 250, -32767, 32767)); v.setInt16(o + 2, near(pz, 250, -32767, 32767)); };
  for (const [id, px, pz, yaw, w, bar, speed, heat, along, steer, flags] of m.r) {
    v.setUint16(o, id); at(o + 2, px, pz); v.setFloat32(o + 6, yaw); v.setInt16(o + 10, near(w, 1e4, -32767, 32767)); v.setInt16(o + 12, near(bar, 1e4, -32767, 32767));
    v.setUint16(o + 14, near(speed, 900, 0, 65535)); v.setUint16(o + 16, near(heat, 100, 0, 65535)); v.setFloat32(o + 18, along); v.setInt8(o + 22, near(steer, 100, -100, 100)); v.setUint8(o + 23, flags); o += EACH;
  }
  for (const [[, id, px, pz, yaw, along], before] of points) { v.setUint8(o, Math.min(255, before)); v.setUint16(o + 1, id); at(o + 3, px, pz); v.setFloat32(o + 7, yaw); v.setFloat32(o + 11, along); o += POINT; }
  if (tail) out.set(tail, o); return out;
}
export function decode(data: ArrayBuffer | Uint8Array): Snap {
  const b = data instanceof Uint8Array ? data : new Uint8Array(data), v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (v.getUint8(0) !== 1) throw new Error("unknown message");
  const r: Row[] = [], points: [Point, number][] = []; let o = HEAD; const at = (o: number): [number, number] => [v.getInt16(o) / 250, v.getInt16(o + 2) / 250];
  for (let i = v.getUint8(7); i > 0; i--, o += EACH) r.push([v.getUint16(o), ...at(o + 2), v.getFloat32(o + 6), v.getInt16(o + 10) / 1e4, v.getInt16(o + 12) / 1e4, v.getUint16(o + 14) / 900, v.getUint16(o + 16) / 100, v.getFloat32(o + 18), v.getInt8(o + 22) / 100, v.getUint8(o + 23)]);
  for (let i = v.getUint8(8); i > 0; i--, o += POINT) points.push([["p", v.getUint16(o + 1), ...at(o + 3), v.getFloat32(o + 7), v.getFloat32(o + 11)], v.getUint8(o)]);
  const m: Snap = { t: "s", k: v.getUint32(1), h: v.getUint16(5) / 250, r, ...(o < b.length ? JSON.parse(new TextDecoder().decode(b.subarray(o))) : {}) };
  if (points.length) { const rest = m.e ?? [], e: Ev[] = []; let p = 0; for (let i = 0; i <= rest.length; i++) { while (p < points.length && points[p][1] <= i) e.push(points[p++][0]); if (i < rest.length) e.push(rest[i]); } m.e = e; } return m;
}
