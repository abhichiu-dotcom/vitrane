/** Renderer, lights, reflections and film look. The match view and the garage both draw through this. */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { Arena } from "../../shared/arenas.ts";
import { Lake } from "./lake.ts";
import { makeScenery, makeSky } from "./sky.ts";
import { makeEmbers } from "./sparks.ts";

export type Quality = "low" | "medium" | "high";
export const quality = {
  low: { ratio: 0.8, mirror: 0, samples: 0, bloom: 0.5, shards: 700, embers: 120, detail: false },
  medium: { ratio: 1, mirror: 0.4, samples: 4, bloom: 0.5, shards: 1600, embers: 260, detail: true },
  high: { ratio: 1.75, mirror: 0.6, samples: 4, bloom: 1, shards: 3000, embers: 420, detail: true },
};

const film = {
  uniforms: { tDiffuse: { value: null }, t: { value: 0 }, rush: { value: 0 }, hit: { value: 0 }, grade: { value: new THREE.Color("#ff9a5a") } },
  vertexShader: "varying vec2 uv_; void main(){ uv_=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform float t,rush,hit; uniform vec3 grade; varying vec2 uv_;
    void main(){ vec2 d=uv_-vec2(.5,.46); float r=length(d); vec3 c=vec3(0.); float am=(rush*.045+hit*.07)*r*r*2.2; float ca=.0008+hit*.006+rush*.0008;
      for(int i=0;i<6;i++){ float k=float(i)/6.; vec2 u=uv_-d*am*k; c+=vec3(texture2D(tDiffuse,u+d*ca).r,texture2D(tDiffuse,u).g,texture2D(tDiffuse,u-d*ca).b); } c/=6.;
      c*=1.-smoothstep(.35,.95,r)*.55; c+=grade*hit*.12*(1.-r); float g=fract(sin(dot(uv_*vec2(1920.,1080.)+t*60.,vec2(12.9898,78.233)))*43758.5453); c+=(g-.5)*.014; gl_FragColor=vec4(c,1.); }`,
};

export class Stage {
  gl: THREE.WebGLRenderer; scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(62, 1, 0.1, 2000);
  lake!: Lake; q: (typeof quality)[Quality]; arena!: Arena; time = 0;
  private composer!: EffectComposer; private film!: ShaderPass; private sky?: THREE.Mesh; private scenery?: ReturnType<typeof makeScenery>; private embers?: THREE.Points; private lights: THREE.Object3D[] = []; private env?: THREE.WebGLRenderTarget; private bloom!: UnrealBloomPass;
  private size = [2, 2];
  /** 0 to 1: how fast it should feel, and how hard something just hit */
  rush = 0; hit = 0;

  constructor(public canvas: HTMLCanvasElement, public level: Quality) {
    this.q = quality[level];
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
    this.gl.toneMapping = THREE.ACESFilmicToneMapping; this.gl.toneMappingExposure = 1.12; this.gl.info.autoReset = false;
  }

  setLevel(level: Quality) { const a = this.arena; this.level = level; this.q = quality[level]; (this as { arena?: Arena }).arena = undefined; this.setArenaFrom(a); }
  private setArenaFrom(a: Arena) { this.lake.scale = this.q.mirror; this.setArena(a); }

  /** Builds an arena's surroundings. Cheap to call again with another arena. */
  setArena(a: Arena) {
    if (this.arena === a) return;
    this.arena = a;
    for (const o of [this.sky, this.scenery?.group, this.embers, this.lake?.mesh, ...this.lights]) if (o) this.scene.remove(o);
    this.scenery?.dispose(); this.lake?.dispose(); this.env?.dispose();
    this.sky = makeSky(a); this.scenery = makeScenery(a, this.q.detail); this.embers = makeEmbers(this.q.embers, a.sky.lamp);
    this.lake = new Lake(a, this.q.mirror); this.lake.resize(...(this.size as [number, number]));
    this.scene.fog = new THREE.FogExp2(a.sky.fog, 0.0021);
    const sun = new THREE.DirectionalLight(a.sky.glow, 2.6); sun.position.set(35, 26, 100);
    const rim = new THREE.DirectionalLight(a.sky.mid, 3); rim.position.set(-60, 40, -70);
    const fill = new THREE.HemisphereLight(a.sky.mid, a.sky.floor, 1.6);
    this.lights = [sun, rim, fill];
    this.scene.add(this.sky, this.scenery.group, this.embers, this.lake.mesh, ...this.lights);
    // Reflections on the bikes: the same sky, plus soft boxes so curves catch light.
    const pm = new THREE.PMREMGenerator(this.gl), room = new THREE.Scene(), sky2 = makeSky(a);
    room.add(sky2);
    const box = (c: string, k: number, x: number, y: number, z: number, w: number, h: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
    box(a.sky.glow, 7, 12, 14, 18, 26, 3); box("#ffeadb", 5, -16, 12, 2, 3, 26); box(a.sky.lamp, 4, 16, 5, -14, 3, 16); box(a.sky.mid, 5, 0, 20, -12, 22, 3);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: a.sky.floor })); ground.position.y = -2.5; room.add(ground);
    this.env = pm.fromScene(room, 0.012, 0.1, 1200); this.scene.environment = this.env.texture; pm.dispose();
    this.pipeline();
    (this.film.uniforms.grade.value as THREE.Color).set(a.sky.glow);
  }

  private pipeline() {
    this.composer?.dispose();
    const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: this.q.samples });
    this.composer = new EffectComposer(this.gl, rt);
    this.composer.addPass(new RenderPass(this.scene, this.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.3, 0.45, 1.0);
    this.composer.addPass(this.bloom);
    this.film = new ShaderPass(film); this.composer.addPass(this.film); this.composer.addPass(new OutputPass());
    this.resize(true);
  }
  resize(force = false) {
    const w = Math.max(2, this.canvas.clientWidth), h = Math.max(2, this.canvas.clientHeight);
    if (!force && w === this.size[0] && h === this.size[1]) return;
    this.size = [w, h];
    const r = Math.min(devicePixelRatio || 1, 2) >= 1 ? Math.min(devicePixelRatio || 1, this.q.ratio) : 1, pr = this.level === "low" ? this.q.ratio : r;
    this.gl.setPixelRatio(pr); this.gl.setSize(w, h, false);
    this.composer?.setPixelRatio(pr); this.composer?.setSize(w, h);
    this.bloom?.setSize(w * pr * this.q.bloom, h * pr * this.q.bloom);
    this.lake?.resize(w * pr, h * pr);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    (this.embers?.material as THREE.ShaderMaterial | undefined)?.uniforms.px && ((this.embers!.material as THREE.ShaderMaterial).uniforms.px.value = pr);
  }

  render(dt: number, half = this.arena.half, warn = 0) {
    this.resize();
    this.time += dt;
    this.hit *= Math.exp(-dt * 5);
    (this.sky!.material as THREE.ShaderMaterial).uniforms.t.value = this.time; this.scenery!.update(this.time);
    const e = (this.embers!.material as THREE.ShaderMaterial).uniforms; e.t.value = this.time; e.eye.value.copy(this.cam.position);
    this.lake.update(this.time, half, warn);
    this.film.uniforms.t.value = this.time % 10; this.film.uniforms.rush.value = this.rush; this.film.uniforms.hit.value = this.hit;
    this.sky!.position.copy(this.cam.position);
    this.gl.info.reset();
    this.lake.mirror(this.gl, this.scene, this.cam);
    this.composer.render(dt);
  }
  dispose() { this.scenery?.dispose(); this.lake?.dispose(); this.env?.dispose(); this.composer?.dispose(); this.gl.dispose(); }
}
