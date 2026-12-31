/** A bike in the scene: detail levels, moving parts, and the weight and springs that make it feel like a machine. */
import * as THREE from "three";
import { assets, type BikeModel } from "./assets.ts";
import { fracture, surface, type SurfaceUniforms } from "./surface.ts";

/** A damped spring. freq is how quickly it answers, damp how soon it settles (1 = no overshoot). */
class Spring { v = 0; constructor(public x = 0, public freq = 3, public damp = 0.7) {} to(target: number, dt: number) { const w = this.freq * Math.PI * 2, n = Math.max(1, Math.ceil(dt * 240)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (w * w * (target - this.x) - 2 * this.damp * w * this.v) * h; this.x += this.v * h; } return this.x; } }
const wrap = (a: number) => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wrecks = new Map<number, THREE.BufferGeometry>();

export class Bike {
  group = new THREE.Group(); model: BikeModel; color: THREE.Color; mat: THREE.MeshPhysicalMaterial; u: SurfaceUniforms;
  /** heading and how fast it is changing */ yaw = 0; private turn = new Spring(0, 15, 0.86); private roll = new Spring(0, 3.1, 0.52); private squat = new Spring(0, 2.6, 0.42); private front = new Spring(0, 5.2, 0.34); private rear = new Spring(0, 4.6, 0.36); private crouch = new Spring(0, 1.8, 0.8); private steer = new Spring(0, 6, 0.8);
  private lean = new THREE.Group(); private chassis = new THREE.Group(); private body: THREE.Mesh; private rider: THREE.Mesh; private wheels: { hub: THREE.Group; mesh: THREE.Mesh; r: number; front: boolean }[] = []; private shade: THREE.Mesh; private flame: THREE.Mesh; private last = 0; private road = 0; private lod = -1; private accel = 0; private wreckMesh: THREE.Mesh | null = null; private wreckMat: THREE.MeshPhysicalMaterial | null = null;
  get leaning() { return this.roll.x; } get spin() { return this.turn.v; }

  constructor(public design: number, hex: string, glow = 0) {
    this.model = assets.bikes[design]; this.color = new THREE.Color(hex); this.mat = surface("bike", { tint: this.color, glow }); this.u = this.mat.userData.own;
    this.body = new THREE.Mesh(this.model.body[0], this.mat); this.rider = new THREE.Mesh(this.model.rider[0], this.mat); this.body.castShadow = this.rider.castShadow = true; this.body.receiveShadow = this.rider.receiveShadow = true;
    this.chassis.add(this.body, this.rider); this.lean.add(this.chassis);
    for (const w of this.model.wheels) { const hub = new THREE.Group(), mesh = new THREE.Mesh(w.lod[0], this.mat); mesh.castShadow = true; hub.position.copy(w.at); hub.add(mesh); this.lean.add(hub); this.wheels.push({ hub, mesh, r: w.r, front: w.at.z > -1.2 }); }
    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 4.3).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, uniforms: { t: { value: this.model.shadow }, k: { value: 1 } }, vertexShader: "varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "uniform sampler2D t; uniform float k; varying vec2 u; void main(){ float a=1.-texture2D(t,vec2(u.x,1.-u.y)).r; vec2 e=smoothstep(vec2(0.),vec2(.12,.06),min(u,1.-u)); gl_FragColor=vec4(0.,0.,0.,clamp(a*1.05,0.,.94)*e.x*e.y*k); }" }));
    this.shade.position.set(0, 0.012, -1.6); this.shade.renderOrder = 1; this.shade.name = "contact";
    this.flame = new THREE.Mesh(new THREE.ConeGeometry(0.075, 1, 14, 6, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { c: { value: this.color }, k: { value: 0 }, t: { value: 0 } }, vertexShader: "uniform float k,t; varying float z; varying vec3 n,v; void main(){ z=-position.z; vec3 p=position; p.xy*=1.+.25*sin(z*18.-t*60.)*z; p.z*=.35+k*1.5+.12*sin(t*71.); vec4 m=modelViewMatrix*vec4(p,1.); v=normalize(-m.xyz); n=normalize(normalMatrix*normal); gl_Position=projectionMatrix*m; }", fragmentShader: "uniform vec3 c; uniform float k; varying float z; varying vec3 n,v; void main(){ float f=pow(abs(dot(n,v)),1.5); gl_FragColor=vec4(mix(vec3(1.,.95,.88),c,smoothstep(0.,.45,z))*pow(1.-z,1.6)*f*k*3.2,1.); }" }));
    this.flame.position.copy(this.model.tail); this.flame.visible = false; this.chassis.add(this.flame); this.group.add(this.lean, this.shade); this.detail(0);
  }
  detail(l: number) { if (l === this.lod) return; this.lod = l; this.body.geometry = this.model.body[l]; this.rider.geometry = this.model.rider[l]; this.wheels.forEach((w, i) => (w.mesh.geometry = this.model.wheels[i].lod[l])); }
  /** Points the bike without any motion, for the start line. */
  face(yaw: number) { this.yaw = this.turn.x = yaw; this.turn.v = 0; }

  /**
   * want: where the nose should point. speed in m/s. Everything below is for show: the rules never look at it.
   * The turn has inertia, the lean follows from how hard the bike is turning, and braking and boosting shift weight.
   */
  update(dt: number, time: number, want: number, speed: number, heat: number, boost: boolean, hot: boolean, idle = false) {
    if (dt > 0) {
      const err = wrap(want - this.turn.x); this.yaw = this.turn.to(this.turn.x + err, dt); const rate = this.turn.v;
      this.accel += ((speed - this.last) / dt - this.accel) * Math.min(1, dt * 14); this.last = speed;
      this.roll.to(clamp(-rate * 0.085, -0.95, 0.95), dt);
      this.squat.to(clamp(this.accel * 0.0016, -0.07, 0.075), dt); this.crouch.to(boost ? 1 : 0, dt); this.steer.to(clamp(rate * 0.028, -0.32, 0.32), dt);
      const before = this.road; this.road += speed * dt; // every joint in the paving taps the suspension
      const hit = Math.floor(this.road / 2.7) !== Math.floor(before / 2.7), rough = Math.min(1, speed / 40); if (hit) { this.front.v += (0.05 + Math.random() * 0.1) * rough; this.rear.v += (0.04 + Math.random() * 0.09) * rough; }
      this.front.to(-Math.abs(this.roll.x) * 0.045 + (idle ? Math.sin(time * 43) * 0.0008 : 0), dt); this.rear.to(-Math.abs(this.roll.x) * 0.05 + (idle ? Math.sin(time * 43 + 1) * 0.001 : 0), dt);
      for (const w of this.wheels) { w.mesh.rotation.x += (speed / w.r) * dt; if (w.front) w.hub.rotation.y = this.steer.x; }
    }
    this.group.rotation.y = this.yaw; this.lean.rotation.z = this.roll.x;
    const f = clamp(this.front.x, -0.05, 0.03), r = clamp(this.rear.x, -0.05, 0.03); this.chassis.position.y = (f + r) / 2 + 0.004; this.chassis.rotation.x = -this.squat.x + (r - f) / 1.8; this.chassis.position.z = 0;
    // the rider moves later than the machine, hangs into the turn and tucks in when boosting
    this.rider.rotation.z = this.roll.x * 0.10; this.rider.position.set(-this.roll.x * 0.035, -this.crouch.x * 0.012 - Math.abs(this.roll.x) * 0.01, this.crouch.x * 0.02 - this.squat.x * 0.35); this.rider.rotation.x = this.crouch.x * 0.012;
    this.u.heat.value += (heat - this.u.heat.value) * Math.min(1, dt * 8); this.u.boost.value += ((boost ? 1 : 0) - this.u.boost.value) * Math.min(1, dt * 9); this.u.hot.value += ((hot ? 1 : 0) - this.u.hot.value) * Math.min(1, dt * 16);
    const fl = this.flame.material as THREE.ShaderMaterial; fl.uniforms.k.value = Math.max(this.u.boost.value, 0.12 * Math.min(1, speed / 30)); fl.uniforms.t.value = time; this.flame.visible = fl.uniforms.k.value > 0.02;
  }
  /** Swaps the machine for its fragments and throws them. kick is in the bike's own frame. */
  wreck(kick: THREE.Vector3) {
    let g = wrecks.get(this.design);
    if (!g) { const parts = [this.model.body[1], this.model.rider[1], ...this.model.wheels.map((w) => w.lod[1].clone().translate(w.at.x, w.at.y, w.at.z))].map((x) => fracture(x)); g = new THREE.BufferGeometry(); for (const k of ["position", "normal", "uv", "color", "pivot"]) { const s = parts[0].attributes[k].itemSize, arr = new Float32Array(parts.reduce((n, p) => n + p.attributes[k].count * s, 0)); let o = 0; for (const p of parts) { const a = p.attributes[k]; for (let i = 0; i < a.count; i++) for (let j = 0; j < s; j++) arr[o++] = a.getComponent(i, j); } g.setAttribute(k, new THREE.BufferAttribute(arr, s)); } wrecks.set(this.design, g); }
    this.wreckMat = surface("bike", { tint: this.color, fracture: true }); (this.wreckMat.userData.uniforms.kick.value as THREE.Vector3).copy(kick); this.wreckMesh = new THREE.Mesh(g, this.wreckMat); this.wreckMesh.frustumCulled = false; this.group.add(this.wreckMesh); this.lean.visible = this.shade.visible = false;
  }
  wreckAge(t: number) { if (!this.wreckMat || !this.wreckMesh) return; this.wreckMat.userData.uniforms.shat.value.x = t; if (t > 3.2) { this.group.remove(this.wreckMesh); this.wreckMat.dispose(); this.wreckMat = null; this.wreckMesh = null; this.group.visible = false; } }
  get wrecked() { return !!this.wreckMesh; }
  dispose() { this.mat.dispose(); this.wreckMat?.dispose(); (this.flame.material as THREE.Material).dispose(); this.flame.geometry.dispose(); (this.shade.material as THREE.Material).dispose(); this.shade.geometry.dispose(); }
}
