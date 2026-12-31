export type Block = { x: number; z: number; w: number; d: number; h: number };
/** Colors are for the client only. Adding an arena means adding an entry here. */
export type Arena = {
  id: string; name: string; line: string;
  /** half the width, and how much of each corner is cut off (2 = a square, 1.5 = an octagon) */
  half: number; cut: number;
  blocks: Block[];
  /** rib: which colossal structure stands around it. key: the main light (color, compass bearing, height, strength). wet: how much water lies on the floor. */
  sky: { rib: 0 | 1 | 2; ribs: number; key: [string, number, number, number]; fill: [string, number]; lamp: string; floor: string; wet: number; gain: number; fog: number; thumb: [string, string, string] };
};

const ring = (n: number, r: number, w: number, h: number, turn = 0): Block[] =>
  Array.from({ length: n }, (_, i) => { const a = turn + (i / n) * Math.PI * 2; return { x: Math.round(Math.cos(a) * r), z: Math.round(Math.sin(a) * r), w, d: w, h }; });

export const arenas: Arena[] = [
  {
    id: "saltmirror", name: "Saltmirror", line: "An open basin at last light, under a ring of ribs.",
    half: 120, cut: 1.5, blocks: ring(4, 52, 7, 13, Math.PI / 4),
    sky: { rib: 0, ribs: 14, key: ["#ffc79c", 20, 19, 2.2], fill: ["#5f86c9", 0.85], lamp: "#ffb469", floor: "#33363d", wet: 0.62, gain: 1.15, fog: 0.0026, thumb: ["#141d33", "#b8643a", "#1b1a1f"] },
  },
  {
    id: "colonnade", name: "The Colonnade", line: "Close quarters between sixteen piers, by moonlight.",
    half: 104, cut: 2, blocks: [-66, -22, 22, 66].flatMap((x) => [-66, -22, 22, 66].map((z) => ({ x, z, w: 6, d: 6, h: 20 }))),
    sky: { rib: 1, ribs: 16, key: ["#bfe6d8", -35, 40, 2.1], fill: ["#5f8f8a", 0.4], lamp: "#d8ffe9", floor: "#353a39", wet: 0.72, gain: 1.35, fog: 0.0032, thumb: ["#0c1c1f", "#5d8f86", "#121a1a"] },
  },
  {
    id: "undertow", name: "Undertow", line: "Two long breakwaters split the basin below the dam.",
    half: 124, cut: 1.6, blocks: [{ x: -40, z: 0, w: 5, d: 96, h: 7 }, { x: 40, z: 0, w: 5, d: 96, h: 7 }, { x: 0, z: 74, w: 34, d: 5, h: 7 }, { x: 0, z: -74, w: 34, d: 5, h: 7 }],
    sky: { rib: 2, ribs: 12, key: ["#ffb3a0", 165, 21, 2.6], fill: ["#6f86c4", 1.1], lamp: "#ffc79a", floor: "#363a43", wet: 0.55, gain: 1.45, fog: 0.0029, thumb: ["#1c0f1d", "#a8392f", "#1a1216"] },
  },
];
export const arenaById = (id: string) => arenas.find((a) => a.id === id) ?? arenas[0];
