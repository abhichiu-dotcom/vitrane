/** A bike in the scene: detail levels, moving parts, and the weight and springs that make it feel like a machine. */
import * as THREE from "three";
import { assets, type BikeModel } from "./assets.ts";
import { surface, type SurfaceUniforms } from "./surface.ts";
import { Wreck } from "./wreck.ts";

/** A damped spring. freq is how quickly it answers, damp how soon it settles (1 = no overshoot). */
class Spring { v = 0; constructor(public x = 0, public freq = 3, public damp = 0.7) {} to(target: number, dt: number) { const w = this.freq * Math.PI * 2, n = Math.max(1, Math.ceil(dt * 240)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (w * w * (target - this.x) - 2 * this.damp * w * this.v) * h; this.x += this.v * h; } return this.x; } }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** body and lights in their own colors. trail is the color everyone knows the rider by. */
export type Dress = { bike: number; body: string; trail: string; wheels: string; paint: number; glow: number; fx: number };
export const plainDress = (bike: number, hex: string): Dress => ({ bike, body: hex, trail: hex, wheels: hex, paint: 0, glow: 0, fx: 0 });
export type Motion = { yaw: number; w: number; bar: number; speed: number; accel: number; heat: number; boost: boolean; slow: boolean; hot: boolean; idle?: boolean; /** protection left, 1 to 0 */ ward?: number };
export class Bike {
  group = new THREE.Group(); model: BikeModel; color: THREE.Color; mat: THREE.MeshPhysicalMaterial; u: SurfaceUniforms; design: number; private paintC: THREE.Color; private rims: THREE.MeshPhysicalMaterial; private ru: SurfaceUniforms;
  yaw = 0; private spinning = 0; private roll = new Spring(0, 2.7, 0.78); private hang = new Spring(0, 2.2, 0.72); private squat = new Spring(0, 2.6, 0.42); private front = new Spring(0, 5.2, 0.34); private rear = new Spring(0, 4.6, 0.36); private crouch = new Spring(0, 1.8, 0.8); private steer = new Spring(0, 5, 0.85);
  private lean = new THREE.Group(); private chassis = new THREE.Group(); private body: THREE.Mesh; private rider: THREE.Mesh; private wheels: { hub: THREE.Group; mesh: THREE.Mesh; r: number; front: boolean }[] = []; private shade: THREE.Mesh; private flame: THREE.Mesh; private last = 0; private road = 0; private lod = -1; private rest: Wreck | null = null; private birth: Wreck | null = null; private halo: THREE.Mesh;
  get leaning() { return this.roll.x; } get spin() { return this.spinning; }

  constructor(public dress: Dress) {
    const design = (this.design = dress.bike); this.model = assets.bikes[design]; this.color = new THREE.Color(dress.trail); this.paintC = new THREE.Color(dress.body); this.mat = surface("bike", { tint: this.paintC, lit: this.color, paint: dress.paint, glow: dress.glow }); this.u = this.mat.userData.own; this.rims = surface("bike", { tint: this.paintC, lit: new THREE.Color(dress.wheels), paint: dress.paint, glow: dress.glow }); this.ru = this.rims.userData.own;
    this.body = new THREE.Mesh(this.model.body[0], this.mat); this.rider = new THREE.Mesh(this.model.rider[0], this.mat); this.body.castShadow = this.rider.castShadow = true; this.body.receiveShadow = this.rider.receiveShadow = true;
    this.chassis.add(this.body, this.rider); this.lean.add(this.chassis);
    for (const w of this.model.wheels) { const hub = new THREE.Group(), mesh = new THREE.Mesh(w.lod[0], this.rims); mesh.castShadow = true; hub.position.copy(w.at); hub.add(mesh); this.lean.add(hub); this.wheels.push({ hub, mesh, r: w.r, front: w.at.z > -1.2 }); }
    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 4.3).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, uniforms: { t: { value: this.model.shadow }, k: { value: 1 } }, vertexShader: "varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "uniform sampler2D t; uniform float k; varying vec2 u; void main(){ float a=1.-texture2D(t,vec2(u.x,1.-u.y)).r; vec2 e=smoothstep(vec2(0.),vec2(.12,.06),min(u,1.-u)); gl_FragColor=vec4(0.,0.,0.,clamp(a*1.05,0.,.94)*e.x*e.y*k); }" }));
    this.shade.position.set(0, 0.012, -1.6); this.shade.renderOrder = 1; this.shade.name = "contact";
    this.flame = new THREE.Mesh(new THREE.ConeGeometry(0.075, 1, 14, 6, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { c: { value: this.color }, k: { value: 0 }, t: { value: 0 } }, vertexShader: "uniform float k,t; varying float z; varying vec3 n,v; void main(){ z=-position.z; vec3 p=position; p.xy*=1.+.25*sin(z*18.-t*60.)*z; p.z*=.35+k*1.5+.12*sin(t*71.); vec4 m=modelViewMatrix*vec4(p,1.); v=normalize(-m.xyz); n=normalize(normalMatrix*normal); gl_Position=projectionMatrix*m; }", fragmentShader: "uniform vec3 c; uniform float k; varying float z; varying vec3 n,v; void main(){ float f=pow(abs(dot(n,v)),1.5); gl_FragColor=vec4(mix(vec3(1.,.95,.88),c,smoothstep(0.,.45,z))*pow(1.-z,1.6)*f*k*3.2,1.); }" }));
    this.flame.position.copy(this.model.tail); this.flame.visible = false; this.chassis.add(this.flame); this.group.add(this.lean, this.shade); this.detail(0);
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, uniforms: { c: { value: this.color }, k: { value: 0 }, t: { value: 0 } }, vertexShader: "varying vec2 p; void main(){ p=position.xz/3.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "uniform vec3 c; uniform float k,t; varying vec2 p; void main(){ float r=length(p), a=atan(p.x,p.y)/6.2831853+.5; float ring=exp(-pow((r-.86)/.012,2.)); float left=step(a,k); float soft=exp(-pow((r-.86)/.09,2.))*.22; float tick=step(.5,fract(a*48.))*exp(-pow((r-.93)/.012,2.))*.5; gl_FragColor=vec4(mix(c,vec3(1.),.45)*(ring*(left*1.9+.12)+soft*left+tick*left)*smoothstep(0.,.06,k),1.); }" })); // the ring that runs down while they are protected
    this.halo.position.set(0, 0.03, -1.4); this.halo.visible = false; this.halo.renderOrder = 3; this.group.add(this.halo);
  }
  detail(l: number) { if (l === this.lod) return; this.lod = l; this.body.geometry = this.model.body[l]; this.rider.geometry = this.model.rider[l]; this.wheels.forEach((w, i) => (w.mesh.geometry = this.model.wheels[i].lod[l])); }

  /**
   * Dresses the ride. Where the bike is and where it points come from the rules; this adds what the forces do to
   * the machine: it banks as far as the corner demands, sits down under power, dives on the brakes, and the rider
   * shifts their weight a moment before the bike follows.
   */
  update(dt: number, time: number, m: Motion) {
    const { speed, w, heat, boost, hot, idle } = m; this.yaw = m.yaw; this.spinning = w;
    if (dt > 0) {
      const push = (speed * w) / 95; this.roll.to(-Math.atan(push) * 1.04, dt); this.hang.to(m.bar, dt); // sideways g decides the bank, exactly as on a real motorcycle
      this.squat.to(clamp(m.accel * 0.0019, -0.075, 0.08), dt); this.crouch.to(boost ? 1 : m.slow ? -0.45 : 0, dt); this.steer.to(clamp(-m.bar * 0.10 * Math.min(1, 40 / Math.max(speed, 20)) - this.roll.v * 0.018, -0.2, 0.2), dt);
      const before = this.road; this.road += speed * dt; // every joint in the paving taps the suspension
      const hit = Math.floor(this.road / 2.7) !== Math.floor(before / 2.7), rough = Math.min(1, speed / 40); if (hit) { this.front.v += (0.05 + Math.random() * 0.1) * rough; this.rear.v += (0.04 + Math.random() * 0.09) * rough; }
      this.front.to(-Math.abs(this.roll.x) * 0.045 + (idle ? Math.sin(time * 43) * 0.0008 : 0) + this.squat.x * 0.12, dt); this.rear.to(-Math.abs(this.roll.x) * 0.05 + (idle ? Math.sin(time * 43 + 1) * 0.001 : 0) - this.squat.x * 0.2, dt);
      for (const w of this.wheels) { w.mesh.rotation.x += (speed / w.r) * dt; if (w.front) w.hub.rotation.y = this.steer.x; }
    }
    const fast = clamp((speed - 30) / 34, 0, 1), buzz = fast * fast * 0.0016; this.group.rotation.y = this.yaw; this.lean.rotation.z = this.roll.x + Math.sin(time * 61) * buzz * 0.8;
    const f = clamp(this.front.x, -0.05, 0.03), r = clamp(this.rear.x, -0.05, 0.03); this.chassis.position.y = (f + r) / 2 + 0.004 + Math.sin(time * 83) * buzz; this.chassis.rotation.x = -this.squat.x + (r - f) / 1.8; this.chassis.position.z = 0;
    // the rider moves later than the machine, hangs into the turn and tucks in when boosting
    const hang = this.hang.x; this.rider.rotation.z = this.roll.x * 0.07 + hang * 0.085; this.rider.rotation.y = -hang * 0.05; this.rider.position.set(-hang * 0.05, -this.crouch.x * 0.014 - Math.abs(hang) * 0.014, this.crouch.x * 0.022 - this.squat.x * 0.4); this.rider.rotation.x = this.crouch.x * 0.014 + this.squat.x * 0.12;
    const ward = m.ward ?? 0; this.u.ward.value += ((ward > 0 ? 0.55 + 0.45 * Math.sin(time * 7) ** 2 : 0) - this.u.ward.value) * Math.min(1, dt * 10); this.halo.visible = ward > 0; if (ward > 0) (this.halo.material as THREE.ShaderMaterial).uniforms.k.value = ward;
    this.u.heat.value += (heat - this.u.heat.value) * Math.min(1, dt * 8); this.u.boost.value += ((boost ? 1 : 0) - this.u.boost.value) * Math.min(1, dt * 9); this.u.hot.value += ((hot ? 1 : 0) - this.u.hot.value) * Math.min(1, dt * 16);
    for (const k of ["heat", "boost", "hot", "ward"] as const) this.ru[k].value = this.u[k].value;
    const fl = this.flame.material as THREE.ShaderMaterial; fl.uniforms.k.value = Math.max(this.u.boost.value, 0.12 * Math.min(1, speed / 30)); fl.uniforms.t.value = time; this.flame.visible = fl.uniforms.k.value > 0.02;
  }
  /** Swaps the machine for its fragments and throws them. kick is in the bike's own frame. */
  wreck(kick: THREE.Vector3, sun: THREE.Vector3) { this.rest = new Wreck(this.design, this.paintC, kick, sun, false, this.color); this.group.add(this.rest.mesh); this.lean.visible = this.shade.visible = false; }
  /** Back in one piece, assembled from the floor up. */
  revive(sun: THREE.Vector3) { if (this.rest) { this.group.remove(this.rest.mesh); this.rest.dispose(); this.rest = null; } this.birth?.dispose(); if (this.birth) this.group.remove(this.birth.mesh); this.birth = new Wreck(this.design, this.paintC, new THREE.Vector3(), sun, true, this.color); this.birth.age = 1; this.group.add(this.birth.mesh); this.group.visible = true; this.lean.visible = this.shade.visible = false; this.roll.x = this.roll.v = this.hang.x = this.hang.v = 0; }
  /** Seconds since they came back. The dice close, then the real machine takes over. */
  birthAge(t: number) { if (!this.birth) return; const k = Math.min(1, t / 0.75); this.birth.age = (1 - k) ** 1.7; if (k >= 1) { this.group.remove(this.birth.mesh); this.birth.dispose(); this.birth = null; this.lean.visible = this.shade.visible = true; } }
  wreckAge(t: number) { if (!this.rest) return; this.rest.age = t; if (t > 3.4) { this.group.remove(this.rest.mesh); this.rest.dispose(); this.rest = null; this.group.visible = false; } }
  get wrecked() { return !!this.rest; }
  dispose() { this.mat.dispose(); this.rims.dispose(); this.rest?.dispose(); this.birth?.dispose(); this.halo.geometry.dispose(); (this.halo.material as THREE.Material).dispose(); (this.flame.material as THREE.Material).dispose(); this.flame.geometry.dispose(); (this.shade.material as THREE.Material).dispose(); this.shade.geometry.dispose(); }
}
