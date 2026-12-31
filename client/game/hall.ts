/**
 * The hall: the room behind the arena where bikes stand between matches. The garage, profiles, leaderboards and
 * lobbies are all set here. It is built in code from a few dark forms and lines of light, and the wet floor of the
 * arena runs on underneath, so every lamp shows twice.
 */
import * as THREE from "three";

const R = 13.5, H = 8.4, WHITE = new THREE.Color("#ffffff");
export class Hall {
  group = new THREE.Group(); env: THREE.Texture; private lines: THREE.MeshBasicMaterial; private accent: THREE.MeshBasicMaterial; private target: THREE.WebGLRenderTarget; private rings: THREE.Mesh[] = []; private dish: THREE.MeshBasicMaterial; private wash: THREE.PointLight[] = [];
  constructor(gl: THREE.WebGLRenderer) {
    const steel = new THREE.MeshStandardMaterial({ color: "#3a3f49", metalness: 0.72, roughness: 0.38 }), dark = new THREE.MeshStandardMaterial({ color: "#0b0d11", metalness: 0.5, roughness: 0.62 }), g = this.group;
    this.lines = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffd9b0").multiplyScalar(2.4) }); this.accent = new THREE.MeshBasicMaterial({ color: "#ffffff" }); this.dish = new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff3e2").multiplyScalar(5), side: THREE.DoubleSide });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; g.add(o); return o; };
    add(new THREE.CylinderGeometry(R + 1.4, R + 1.4, H, 32, 1, true).translate(0, H / 2, 0), new THREE.MeshStandardMaterial({ color: "#1b1f27", metalness: 0.55, roughness: 0.52, side: THREE.BackSide }));
    add(new THREE.CircleGeometry(R + 1.6, 32).rotateX(Math.PI / 2), dark, 0, H, 0);
    // ribs lean in like the arena's own, with a line of light behind every second one
    const n = 24, rib = new THREE.BoxGeometry(0.34, H, 1.5), slit = new THREE.BoxGeometry(0.05, H * 0.72, 0.05), low = new THREE.BoxGeometry(3.1, 0.07, 0.07), ribs = new THREE.InstancedMesh(rib, steel, n), slits = new THREE.InstancedMesh(slit, this.lines, n / 2), kerbs = new THREE.InstancedMesh(low, this.accent, n), M = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2; M.position.set(Math.sin(a) * R, H / 2, Math.cos(a) * R); M.rotation.set(0, a, 0); M.rotateX(0.07); M.scale.set(1, 1, 1); M.updateMatrix(); ribs.setMatrixAt(i, M.matrix);
      const b = a + Math.PI / n; if (i % 2) { M.position.set(Math.sin(b) * (R + 0.9), H * 0.5, Math.cos(b) * (R + 0.9)); M.rotation.set(0, b, 0); M.updateMatrix(); slits.setMatrixAt((i - 1) / 2, M.matrix); }
      M.position.set(Math.sin(b) * (R + 0.6), 0.12, Math.cos(b) * (R + 0.6)); M.rotation.set(0, b, 0); M.updateMatrix(); kerbs.setMatrixAt(i, M.matrix);
    }
    g.add(ribs, slits, kerbs);
    // the lamp overhead: two rings, one inside the other, hung on thin rods
    for (const [r, y, t] of [[3.1, 5.6, 0.045], [2.05, 6.15, 0.03]]) { const ring = add(new THREE.TorusGeometry(r, t, 8, 96).rotateX(Math.PI / 2), this.dish, 0, y, -1.3); this.rings.push(ring); add(new THREE.TorusGeometry(r, t * 2.4, 6, 96).rotateX(Math.PI / 2), steel, 0, y + t * 2.6, -1.3); for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + r; add(new THREE.CylinderGeometry(0.012, 0.012, H - y), steel, Math.sin(a) * r, (H + y) / 2, -1.3 + Math.cos(a) * r); } }
    // where the bike stands: one line of its own color, let into the floor
    const turn = add(new THREE.RingGeometry(2.72, 2.76, 128).rotateX(-Math.PI / 2), this.accent, 0, 0.012, -1.4); turn.name = "stand"; const ticks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.02, 0.16).rotateX(-Math.PI / 2), this.accent, 60); for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2; M.position.set(Math.sin(a) * 2.95, 0.012, -1.4 + Math.cos(a) * 2.95); M.rotation.set(0, a, 0); M.scale.set(1, 1, i % 5 ? 0.45 : 1); M.updateMatrix(); ticks.setMatrixAt(i, M.matrix); } ticks.name = "stand"; g.add(ticks);
    const spot = (c: string, k: number, x: number, y: number, z: number, far = 26) => { const l = new THREE.PointLight(c, k, far, 1.7); l.position.set(x, y, z); g.add(l); return l; };
    spot("#ffe6cc", 46, -1.5, 5.2, 3.4); spot("#cfe0ff", 26, 4.6, 3.6, -5.2); this.wash = [spot("#ffffff", 30, 8.5, 1.1, -6.5, 16), spot("#ffffff", 30, -8.5, 1.1, -6.5, 16), spot("#ffffff", 22, 0, 1.1, -10.5, 16)]; // the last three color the walls
    // what the bodywork reflects: long soft lamps in a black room
    const room = new THREE.Scene(), box = (w: number, h: number, x: number, y: number, z: number, c: string, k: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0.6, 0); room.add(m); };
    room.add(new THREE.Mesh(new THREE.SphereGeometry(40, 24, 12), new THREE.MeshBasicMaterial({ color: "#07090d", side: THREE.BackSide }))); box(9, 1.3, 0, 7, 1.5, "#fff2e0", 9); box(1, 6, 9, 3, 2, "#cfe0ff", 5); box(1, 6, -9, 3, -2, "#ffc896", 5); box(10, 0.5, 0, 2.4, -11, "#ffffff", 4); box(7, 0.4, 2, 1.3, 11, "#bcd0ff", 3); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; box(0.25, 5, Math.sin(a) * 14, 3, Math.cos(a) * 14, "#ffd9b0", 4); }
    const pm = new THREE.PMREMGenerator(gl); this.target = pm.fromScene(room, 0.01, 0.1, 80); this.env = this.target.texture; pm.dispose(); room.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  }
  /** single: one bike on the stand, or a row of them without it. */
  dress(c: THREE.Color, single: boolean, t: number) { for (const l of this.wash) l.color.copy(c).lerp(WHITE, 0.15); this.accent.color.copy(c).multiplyScalar(1.7 + 0.25 * Math.sin(t * 0.8)); for (const o of this.group.children) if (o.name === "stand") o.visible = single; this.rings.forEach((r, i) => (r.position.y += ((i ? 6.15 : 5.6) + Math.sin(t * 0.35 + i * 1.7) * 0.05 - r.position.y) * 0.1)); }
  dispose() { this.target.dispose(); this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); }
}
