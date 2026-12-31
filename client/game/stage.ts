/** Renderer, light, reflections and the final look. The match and the garage both draw through this. */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { Arena } from "../../shared/arenas.ts";
import { assets } from "./assets.ts";
import { Hall } from "./hall.ts";
import { ArenaSet } from "./arena.ts";
import { Floor } from "./floor.ts";
import { airGLSL, world } from "./surface.ts";

export type Quality = "low" | "medium" | "high" | "ultra";
export const quality = {
  low: { ratio: 0.8, mirror: 0, samples: 0, bloom: 0.5, debris: 500, motes: 0, detail: 0, shadow: 0, lod: 1, glow: 256 },
  medium: { ratio: 1, mirror: 0.4, samples: 2, bloom: 0.5, debris: 1100, motes: 260, detail: 1, shadow: 1024, lod: 0, glow: 384 },
  high: { ratio: 1.5, mirror: 0.5, samples: 4, bloom: 0.5, debris: 2200, motes: 500, detail: 1, shadow: 2048, lod: 0, glow: 512 },
  ultra: { ratio: 2, mirror: 0.75, samples: 4, bloom: 1, debris: 4000, motes: 900, detail: 2, shadow: 4096, lod: 0, glow: 768 },
};
/** Choices that override a level. Undefined leaves the level's own value. scale multiplies the drawing size. */
export type Tuning = { scale?: number; shadow?: number; debris?: number; motes?: number; bloom?: number; samples?: number; mirror?: number };
const film = {
  uniforms: { tDiffuse: { value: null }, t: { value: 0 }, rush: { value: 0 }, hit: { value: 0 }, exposure: { value: 1.32 }, lift: { value: new THREE.Color("#0b1a2c") }, gainC: { value: new THREE.Color("#fff4e8") }, res: { value: new THREE.Vector2(1, 1) } },
  vertexShader: "varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform float t,rush,hit,exposure; uniform vec3 lift,gainC; uniform vec2 res; varying vec2 u;
    vec3 aces(vec3 x){ x=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*x; vec3 a=x*(x+.0245786)-.000090537, b=x*(.983729*x+.4329510)+.238081; x=a/b; return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*x,0.,1.); }
    void main(){ vec2 d=u-vec2(.5,.47); float asp=res.x/res.y; float r=length(d*vec2(asp/1.6,1.)); vec3 c=vec3(0.); float am=(rush*.030+hit*.05)*smoothstep(.18,.75,r); float ca=(.0006+hit*.004)*r*2.;
      if(am>.0005){ for(int i=0;i<8;i++){ float k=(float(i)+fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2))+t)*43758.5)*.9)/8.; vec2 q=u-d*am*k; c+=vec3(texture2D(tDiffuse,q+d*ca).r,texture2D(tDiffuse,q).g,texture2D(tDiffuse,q-d*ca).b); } c/=8.; } else c=vec3(texture2D(tDiffuse,u+d*ca).r,texture2D(tDiffuse,u).g,texture2D(tDiffuse,u-d*ca).b);
      c*=exposure*(1.-smoothstep(.45,1.15,r)*.55); float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.08); c=mix(c*vec3(.90,1.0,1.13),c*gainC,smoothstep(.02,.5,l))+lift*.02*(1.-smoothstep(0.,.25,l)); 
      c=aces(c*1.08); c=mix(c,c*c*(3.-2.*c),.22); c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));
      float g=fract(sin(dot(gl_FragCoord.xy+mod(t,7.)*61.,vec2(12.9898,78.233)))*43758.5453)-.5; c+=g*.022*(1.-l*.6); gl_FragColor=vec4(c,1.); }`,
};

/** Removes numbers a graphics card can produce but a screen can't show, before bloom spreads them. */
const clean = { uniforms: { tDiffuse: { value: null } }, vertexShader: "varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }", fragmentShader: "uniform sampler2D tDiffuse; varying vec2 u; void main(){ vec3 c=texture2D(tDiffuse,u).rgb; bool ok=c.r>=0.&&c.g>=0.&&c.b>=0.&&c.r<1e4&&c.g<1e4&&c.b<1e4; gl_FragColor=vec4(ok?min(c,vec3(14.)):vec3(0.),1.); }" };
export class Stage {
  gl: THREE.WebGLRenderer; scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(60, 1, 0.12, 2600); floor!: Floor; q: (typeof quality)[Quality] & { scale: number }; private hall: Hall | null = null; private inside = false; /** 0 turns off the blur at speed */ blur = 1; /** how strongly crashes shake the picture */ jolt = 1; private tuning: Tuning = {}; arena!: Arena; time = 0; set!: ArenaSet;
  private composer!: EffectComposer; private film!: ShaderPass; private bloom!: UnrealBloomPass; private sky: THREE.Mesh | null = null; private env?: THREE.WebGLRenderTarget; private key!: THREE.DirectionalLight; private fill!: THREE.HemisphereLight; private motes: THREE.Points | null = null; private glow: THREE.WebGLRenderTarget; private flat = new THREE.OrthographicCamera(); private size: [number, number] = [2, 2];
  rush = 0; hit = 0; /** what the trails and bikes cast on the ground */ lights: THREE.Scene | null = null; /** left out of reflections */ private unmirrored: THREE.Object3D[] = [];
  focus = new THREE.Vector3();

  constructor(public canvas: HTMLCanvasElement, public level: Quality, tuning: Tuning = {}) {
    this.tuning = tuning; this.q = this.mixed(level); this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false }); this.gl.toneMapping = THREE.NoToneMapping; this.gl.outputColorSpace = THREE.LinearSRGBColorSpace; this.gl.info.autoReset = false; this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.glow = this.makeGlow();
  }
  private mixed(l: Quality) { const q = { ...quality[l], scale: 1 }; for (const [k, v] of Object.entries(this.tuning)) if (v !== undefined) (q as Record<string, number>)[k] = v; return q; }
  private makeGlow() { const t = new THREE.WebGLRenderTarget(this.q.glow, this.q.glow, { type: THREE.HalfFloatType, depthBuffer: false }); world.glowMap.value = t.texture; return t; }
  setLevel(level: Quality, tuning = this.tuning) { const a = this.arena, inside = this.inside; this.tuning = tuning; this.inside = false; this.level = level; this.q = this.mixed(level); this.glow.dispose(); this.glow = this.makeGlow(); (this as { arena?: Arena }).arena = undefined; this.setArena(a); this.indoors(inside); }
  /** Moves between the arena and the hall behind it. */
  indoors(on: boolean) {
    if (on === this.inside) return; this.inside = on; if (on) { this.hall ??= new Hall(this.gl); this.scene.add(this.hall.group); } else if (this.hall) this.scene.remove(this.hall.group);
    for (const o of [this.sky, this.set.group, this.key, this.fill, this.motes]) if (o) o.visible = !on; this.scene.environment = on ? this.hall!.env : this.env!.texture;
  }
  stand(c: THREE.Color, single: boolean) { if (this.inside) this.hall?.dress(c, single, this.time); }
  setArena(a: Arena) {
    if (this.arena === a) return; const inside = this.inside; this.indoors(false); this.arena = a; const old = [this.sky, this.set?.group, this.floor?.mesh, this.key, this.key?.target, this.fill, this.motes]; for (const o of old) if (o) this.scene.remove(o); for (const o of [this.sky, this.motes]) if (o) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } this.key?.dispose(); this.set?.dispose(); this.floor?.dispose(); this.env?.dispose(); this.key?.shadow.map?.dispose();
    const tex = assets.sky.get(a.id) ?? [...assets.sky.values()][0]; world.haze.value = tex; world.hazeGain.value = a.sky.gain; world.lampC.value.set(a.sky.lamp); world.fogD.value = a.sky.fog; world.glowK.value = 1 / (a.half * 2 + 40);
    const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...world }, vertexShader: "varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }", fragmentShader: `varying vec3 d; ${airGLSL} void main(){ vec3 v=normalize(d); vec3 c=skyAt(v,0.); float low=smoothstep(.03,-.01,v.y); c=mix(c,skyAt(normalize(vec3(v.x,.035,v.z)),4.5),low); gl_FragColor=vec4(c,1.); }` });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 64, 40), skyMat); this.sky.frustumCulled = false; this.sky.renderOrder = -10; this.sky.name = "sky";
    this.set = new ArenaSet(a, this.q.detail); this.floor = new Floor(a, this.q.mirror); this.floor.resize(...this.size);
    const [kc, az, el, k] = a.sky.key, A = (az * Math.PI) / 180, E = (el * Math.PI) / 180; this.key = new THREE.DirectionalLight(kc, k); this.key.userData.dir = new THREE.Vector3(Math.sin(A) * Math.cos(E), Math.sin(E), Math.cos(A) * Math.cos(E));
    if (this.q.shadow) { this.key.castShadow = true; const s = this.key.shadow; s.mapSize.set(this.q.shadow, this.q.shadow); const c = s.camera; c.left = c.bottom = -34; c.right = c.top = 34; c.near = 1; c.far = 190; s.bias = -0.0004; s.normalBias = 0.03; s.radius = 3; }
    this.fill = new THREE.HemisphereLight(a.sky.fill[0], a.sky.floor, a.sky.fill[1]); this.motes = this.q.motes ? makeMotes(this.q.motes) : null; this.unmirrored = [...this.set.skip, ...(this.motes ? [this.motes] : [])];
    this.scene.add(this.sky, this.set.group, this.floor.mesh, this.key, this.key.target, this.fill); if (this.motes) this.scene.add(this.motes);
    // light for the bikes: the same sky, a dark floor, and the lamp slots that ring the arena
    const pm = new THREE.PMREMGenerator(this.gl), room = new THREE.Scene(), dome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), skyMat); room.add(dome); const disc = new THREE.Mesh(new THREE.CircleGeometry(49, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(a.sky.floor).multiplyScalar(0.10) })); disc.position.y = -0.8; room.add(disc);
    const lamp = new THREE.Color(a.sky.lamp), band = (y: number, h: number, gain: number, r = 24, n = 16, share = 0.8) => { for (let i = 0; i < n; i++) { const an = (i / n) * Math.PI * 2, m = new THREE.Mesh(new THREE.PlaneGeometry(((Math.PI * 2 * r) / n) * share, h), new THREE.MeshBasicMaterial({ color: lamp.clone().multiplyScalar(gain), side: THREE.DoubleSide })); m.position.set(Math.sin(an) * r, y, Math.cos(an) * r); m.lookAt(0, y, 0); room.add(m); } };
    band(2.1, 0.34, 7); band(12, 0.9, 16, 26, 8, 0.12); const soft = new THREE.Mesh(new THREE.PlaneGeometry(22, 2.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(kc).multiplyScalar(5), side: THREE.DoubleSide })); soft.position.copy(this.key.userData.dir).multiplyScalar(26); soft.position.y += 4; soft.lookAt(0, 0, 0); room.add(soft);
    this.env = pm.fromScene(room, 0, 0.1, 100); this.scene.environment = this.env.texture; pm.dispose(); room.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); if (o !== dome) (o.material as THREE.Material).dispose(); } });
    this.pipeline(); this.indoors(inside);
  }
  private pipeline() {
    this.composer?.passes.forEach((p) => p.dispose()); this.composer?.dispose(); this.composer = new EffectComposer(this.gl, new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: this.q.samples })); this.composer.addPass(new RenderPass(this.scene, this.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.16, 0.62, 1.05); this.bloom.enabled = this.q.bloom > 0; this.composer.addPass(new ShaderPass(clean)); this.composer.addPass(this.bloom); this.film = new ShaderPass(film); this.composer.addPass(this.film); this.resize(true);
  }
  resize(force = false) {
    const w = Math.max(2, this.canvas.clientWidth), h = Math.max(2, this.canvas.clientHeight), dpr = window.devicePixelRatio || 1, pr = Math.min(dpr, this.q.ratio) * this.q.scale; if (!force && this.cam.aspect === w / h && this.canvas.width === Math.floor(w * pr)) return;
    this.gl.setPixelRatio(pr); this.gl.setSize(w, h, false); this.composer?.setPixelRatio(pr); this.composer?.setSize(w, h); const W = Math.floor(w * pr), H = Math.floor(h * pr); this.size = [W, H]; this.bloom?.setSize(Math.max(4, W * (this.q.bloom || 0.25)), Math.max(4, H * (this.q.bloom || 0.25))); this.floor?.resize(W, H); (this.film?.uniforms.res.value as THREE.Vector2 | undefined)?.set(W, H); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  /** Objects that never show in the floor: contact shadows, rings, smoke. */
  hideInMirror(...o: THREE.Object3D[]) { this.unmirrored.push(...o); } showInMirror(...o: THREE.Object3D[]) { this.unmirrored = this.unmirrored.filter((x) => !o.includes(x)); }

  render(dt: number, safe = this.arena.half, warn = 0) {
    this.resize(); this.time += dt; world.time.value = this.time; this.hit *= Math.exp(-dt * 5.5); const f = this.film.uniforms; f.t.value = this.time % 50; f.rush.value = this.rush * this.blur; f.hit.value = this.hit * this.jolt;
    this.sky!.position.copy(this.cam.position); this.floor.update(safe, warn); if (this.motes) (this.motes.material as THREE.ShaderMaterial).uniforms.eye.value.copy(this.cam.position);
    if (this.q.shadow) { const s = 68 / this.q.shadow, x = Math.round(this.focus.x / s) * s, z = Math.round(this.focus.z / s) * s; this.key.target.position.set(x, 0, z); } this.key.position.copy(this.key.target.position).addScaledVector(this.key.userData.dir, 90);
    this.gl.info.reset(); this.cam.updateMatrixWorld();
    const old = this.gl.getRenderTarget(); this.gl.setRenderTarget(this.glow); this.gl.setClearColor(0, 1); this.gl.clear(); if (this.lights) this.gl.render(this.lights, this.flat); this.gl.setRenderTarget(old);
    this.set.plain(true); this.floor.mirror(this.gl, this.scene, this.cam, this.unmirrored); this.set.view(this.cam.position); this.composer.render(dt);
  }
  /** Direction of the main light. */ get sun(): THREE.Vector3 { return this.key.userData.dir; }
  dispose() { this.hall?.dispose(); this.set?.dispose(); this.floor?.dispose(); this.env?.dispose(); this.composer?.dispose(); this.glow.dispose(); this.gl.dispose(); }
}
/** Fine dust that only shows where it catches light. */
function makeMotes(n: number) {
  const g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), s = new Float32Array(n); for (let i = 0; i < n; i++) { p.set([Math.random() * 60, Math.random() * 14, Math.random() * 60], i * 3); s[i] = Math.random(); } g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("s", new THREE.BufferAttribute(s, 1));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...world, eye: { value: new THREE.Vector3() } }, vertexShader: `attribute float s; uniform vec3 eye; varying vec3 c; ${airGLSL} void main(){ vec3 p=position; p.x+=sin(time*.21+s*40.)*1.5+time*.35; p.y=mod(p.y+sin(time*.3+s*70.)*.6,14.); p.z+=cos(time*.17+s*60.)*1.5; p.xz=mod(p.xz-eye.xz,60.)-30.+eye.xz; vec4 m=viewMatrix*vec4(p,1.); float z=-m.z; vec2 q=p.xz*glowK+.5; c=(textureLod(glowMap,q,0.).rgb*.55*exp(-p.y*.25)+lampC*.05)*smoothstep(30.,16.,z)*smoothstep(1.5,5.,z)*(.3+.7*s); gl_PointSize=clamp((1.+s*1.6)*26./max(z,1.),1.,4.5); gl_Position=projectionMatrix*m; }`, fragmentShader: "varying vec3 c; void main(){ gl_FragColor=vec4(c*smoothstep(.5,.0,length(gl_PointCoord-.5)),1.); }" });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 5; return pts;
}
