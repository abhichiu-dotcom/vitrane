export type Block = { x: number; z: number; w: number; d: number; h: number };
/** Colors are for the client only. Adding an arena means adding an entry here. */
export type Arena = {
  id: string; name: string; line: string;
  /** half the width, and how much of each corner is cut off (2 = a square, 1.5 = an octagon) */
  half: number; cut: number;
  blocks: Block[];
  sky: { top: string; mid: string; low: string; glow: string; fog: string; floor: string; inlay: string; lamp: string };
};

const ring = (n: number, r: number, w: number, h: number, turn = 0): Block[] =>
  Array.from({ length: n }, (_, i) => { const a = turn + (i / n) * Math.PI * 2; return { x: Math.round(Math.cos(a) * r), z: Math.round(Math.sin(a) * r), w, d: w, h }; });

export const arenas: Arena[] = [
  {
    id: "saltmirror", name: "Saltmirror", line: "An open salt lake at dusk, ringed by glassworks.",
    half: 120, cut: 1.5, blocks: ring(4, 52, 7, 13, Math.PI / 4),
    sky: { top: "#160b26", mid: "#5b2145", low: "#e8703a", glow: "#ffb067", fog: "#38162f", floor: "#120a18", inlay: "#c98a5a", lamp: "#ff9a4d" },
  },
  {
    id: "colonnade", name: "The Colonnade", line: "Close quarters between sixteen pillars.",
    half: 104, cut: 2, blocks: [-66, -22, 22, 66].flatMap((x) => [-66, -22, 22, 66].map((z) => ({ x, z, w: 6, d: 6, h: 20 }))),
    sky: { top: "#07131a", mid: "#123a3a", low: "#4f8a68", glow: "#c8e08a", fog: "#0c2426", floor: "#07110f", inlay: "#8fae74", lamp: "#d9ec8e" },
  },
  {
    id: "undertow", name: "Undertow", line: "Two long breakwaters split the lake in three.",
    half: 124, cut: 1.6, blocks: [{ x: -40, z: 0, w: 5, d: 96, h: 7 }, { x: 40, z: 0, w: 5, d: 96, h: 7 }, { x: 0, z: 74, w: 34, d: 5, h: 7 }, { x: 0, z: -74, w: 34, d: 5, h: 7 }],
    sky: { top: "#100817", mid: "#3b1230", low: "#b8304a", glow: "#ff8f9c", fog: "#2a0d22", floor: "#0f0711", inlay: "#c25a6c", lamp: "#ff7d8d" },
  },
];
export const arenaById = (id: string) => arenas.find((a) => a.id === id) ?? arenas[0];
