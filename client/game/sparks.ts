/** What a crash throws into the air: glass, sparks, smoke and a shock ring. Motion is worked out on the graphics card. */
import * as THREE from "three";
import { assets } from "./assets.ts";
import { airGLSL, world } from "./surface.ts";

const EMBER = new THREE.Color("#ffa04a"), PALE = new THREE.Color("#e9f2ff");
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** A ring buffer of instances that are written once and then left alone. */
class Pool {
  mesh: THREE.InstancedMesh; private i = 0; private lo = Infinity; private hi = -1; private at: THREE.InstancedBufferAttribute; private vel: THREE.InstancedBufferAttribute; private tone: THREE.InstancedBufferAttribute;
  constructor(private max: number, g: THREE.BufferGeometry, private mat: THREE.ShaderMaterial, order: number) { const a = (n: number, f = 0) => new THREE.InstancedBufferAttribute(new Float32Array(max * n).fill(f), n); this.at = a(4, -99); this.vel = a(4); this.tone = a(4); g.setAttribute("at", this.at); g.setAttribute("vel", this.vel); g.setAttribute("tone", this.tone); this.mesh = new THREE.InstancedMesh(g, mat, max); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; }
  add(t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, c: THREE.Color, extra = 0) { const i = (this.i = (this.i + 1) % this.max); this.at.setXYZW(i, x, y, z, t); this.vel.setXYZW(i, vx, vy, vz, size); this.tone.setXYZW(i, c.r, c.g, c.b, extra); this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i); }
  update() { if (this.hi >= this.lo) for (const a of [this.at, this.vel, this.tone]) { a.clearUpdateRanges(); a.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4); a.needsUpdate = true; } this.lo = Infinity; this.hi = -1; }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); this.mesh.dispose(); }
}
const life = "attribute vec4 at,vel,tone; ";
export class Debris {
  group = new THREE.Group(); private glass: Pool; private sparks: Pool; private smoke: Pool; private rings: Pool;
  constructor(public max: number) {
    const u = { ...world }, S = (vertexShader: string, fragmentShader: string, o: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({ uniforms: { ...u, puff: { value: assets.tex.smoke } }, transparent: true, depthWrite: false, vertexShader, fragmentShader, ...o });
    const tri = new THREE.TetrahedronGeometry(1, 0); tri.scale(1, 1.8, 0.28);
    this.glass = new Pool(max, tri, S(`uniform float time; ${life} varying vec3 c,n,w; varying float k;
      void main(){ float age=time-at.w, L=1.7+fract(vel.w*77.3)*1.3; k=clamp(age/L,0.,1.); float off=step(L,age)+step(age,0.); float dr=(1.-exp(-age*1.2))/1.2; vec3 p=at.xyz+vel.xyz*dr; p.y-=4.9*age*age; float fl=.03; if(p.y<fl) p.y=fl+abs(sin(age*8.+vel.w*200.))*.16*exp(-age*2.2);
        float a=age*(3.+fract(vel.w*31.)*11.)*exp(-age*.7), s=sin(a), q=cos(a), b=vel.w*300.; mat3 r1=mat3(q,0.,s,0.,1.,0.,-s,0.,q), r2=mat3(1.,0.,0.,0.,cos(b+a),-sin(b+a),0.,sin(b+a),cos(b+a)); vec3 l=r1*r2*position*vel.w*(1.-smoothstep(.65,1.,k))*(1.-off)*smoothstep(1.2,4.5,distance(p,cameraPosition)); n=normalize(r1*r2*normal); c=tone.rgb; w=p+l; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
      `varying vec3 c,n,w; varying float k; ${airGLSL} void main(){ vec3 V=normalize(cameraPosition-w), N=normalize(n); float nv=abs(dot(N,V)); float F=.06+.94*pow(1.-nv,4.); vec3 R=reflect(-V,N); vec3 col=skyAt(vec3(R.x,abs(R.y),R.z),1.)*(F*1.4+.10)+c*(.28+.5*pow(1.-nv,2.))+c*pow(max(dot(N,normalize(V+vec3(-.4,.8,.3))),0.),50.)*3.+mix(c,vec3(1.,.95,.88),.25)*exp(-k*12.)*1.1; gl_FragColor=vec4(air(col,w,cameraPosition),.55+F*.4); }`, { side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }), 4);
    // sparks stretch along their path
    const q = new THREE.PlaneGeometry(1, 1);
    this.sparks = new Pool(Math.round(max * 0.8), q, S(`uniform float time; ${life} varying vec2 p; varying vec3 c; varying float k; vec3 where(float age){ float dr=(1.-exp(-age*2.2))/2.2; vec3 r=at.xyz+vel.xyz*dr; r.y-=4.2*age*age; if(r.y<.02) r.y=.02+abs(r.y)*.22*exp(-age*2.); return r; }
      void main(){ float age=time-at.w, L=.35+tone.w; k=age/L; float off=step(L,age)+step(age,0.); vec3 a=where(max(age,0.)), b=where(max(age-.028,0.)); vec4 A=viewMatrix*vec4(a,1.), B=viewMatrix*vec4(b,1.); vec2 d=A.xy-B.xy; float l=max(length(d),.004); d/=l; vec2 s=vec2(-d.y,d.x); vec4 m=mix(B,A,position.y+.5); m.xy+=s*position.x*vel.w*(1.-off)*(1.+.02*-m.z); m.xy+=d*(position.y)*vel.w; p=position.xy*2.; c=tone.rgb; gl_Position=off>0.?vec4(2.):projectionMatrix*m; }`,
      "varying vec2 p; varying vec3 c; varying float k; void main(){ float f=(1.-p.x*p.x)*smoothstep(-1.,.9,p.y); gl_FragColor=vec4(mix(vec3(1.,.93,.8),c,smoothstep(0.,.55,k))*f*(1.-k)*(1.-k)*5.5,1.); }", { blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), 6);
    this.smoke = new Pool(Math.max(40, Math.round(max / 22)), new THREE.PlaneGeometry(1, 1), S(`uniform float time; ${life} varying vec2 u; varying vec3 c,w; varying float k; void main(){ float age=time-at.w, L=1.6+fract(vel.w*13.)*1.6; k=age/L; float off=step(L,age)+step(age,0.); vec3 p=at.xyz+vel.xyz*(1.-exp(-age*1.7))/1.7+vec3(0.,age*.35,0.); w=p; float s=vel.w*(.35+1.5*sqrt(clamp(k,0.,1.))); float r=vel.w*40.+age*(fract(vel.w*7.)-.5); vec2 q=mat2(cos(r),-sin(r),sin(r),cos(r))*position.xy*s; vec4 m=viewMatrix*vec4(p,1.); m.xy+=q; u=position.xy+.5; c=tone.rgb; gl_Position=off>0.?vec4(2.):projectionMatrix*m; }`,
      `varying vec2 u; varying vec3 c,w; varying float k; uniform sampler2D puff; ${airGLSL} void main(){ float a=texture2D(puff,u).r; a=smoothstep(k*.55,.75+k*.25,a)*(1.-k)*smoothstep(.0,.35,w.y+.3); vec3 lit=glowAt(vec3(w.x,.5,w.z),vec3(0.))*.12+skyAt(vec3(0.,1.,0.),6.)*.55+c*exp(-k*9.)*.45; gl_FragColor=vec4(lit*a*.5,a*.42); }`, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }), 5);
    this.rings = new Pool(12, new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), S(`uniform float time; ${life} varying vec2 u; varying vec3 c; varying float k; void main(){ float age=time-at.w; k=age/.75; float off=step(.75,age)+step(age,0.); u=position.xz; c=tone.rgb; gl_Position=off>0.?vec4(2.):projectionMatrix*viewMatrix*vec4(at.x+position.x*vel.w,.025,at.z+position.z*vel.w,1.); }`,
      "varying vec2 u; varying vec3 c; varying float k; void main(){ float r=length(u), R=1.-pow(1.-k,3.); float an=atan(u.x,u.y); float br=.75+.25*sin(an*23.+sin(an*7.)*3.); float f=exp(-pow((r-R*.94)/(.018+.05*k),2.))*br+.22*smoothstep(R,R*.2,r)*(1.-k); gl_FragColor=vec4(mix(vec3(1.,.93,.82),c,smoothstep(0.,.3,k))*f*pow(1.-k,1.7)*2.4*step(r,1.),1.); }", { blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3 }), 3);
    this.group.add(this.rings.mesh, this.glass.mesh, this.smoke.mesh, this.sparks.mesh);
  }
  /** Someone's machine hits something at speed. */
  crash(t: number, x: number, z: number, dx: number, dz: number, c: THREE.Color, k: number) {
    const hot = c.clone().lerp(new THREE.Color("#ffb060"), 0.45);
    for (let i = 0; i < 220 * k; i++) { const a = rnd(0, 6.28), s = rnd(5, 34), up = Math.random() ** 1.6 * 17; this.sparks.add(t, x, rnd(0.2, 1), z, Math.cos(a) * s - dx * s * 0.45, up, Math.sin(a) * s - dz * s * 0.45, rnd(0.012, 0.034), Math.random() < 0.6 ? hot : c, rnd(0.1, 0.95)); }
    for (let i = 0; i < 90 * k; i++) { const a = rnd(0, 6.28), s = rnd(1, 13); this.glass.add(t, x, rnd(0.2, 1.4), z, Math.cos(a) * s + dx * 6, rnd(1, 11), Math.sin(a) * s + dz * 6, 0.02 + Math.random() ** 3 * 0.15, c); }
    for (let i = 0; i < 16 * k; i++) { const a = rnd(0, 6.28), s = rnd(0.5, 5); this.smoke.add(t + rnd(0, 0.12), x, rnd(0.3, 1), z, Math.cos(a) * s + dx * 2, rnd(0.6, 3.4), Math.sin(a) * s + dz * 2, rnd(1.6, 3.4), c); }
    this.rings.add(t, x, 0, z, 0, 0, 0, 15, c);
  }
  /** A stretch of wall comes down as the break runs along it. delay in seconds. */
  fall(t: number, x1: number, z1: number, x2: number, z2: number, c: THREE.Color, count: number, d1: number, d2: number) {
    const len = Math.hypot(x2 - x1, z2 - z1) || 1, nx = (z2 - z1) / len, nz = -(x2 - x1) / len, tx = (x2 - x1) / len, tz = (z2 - z1) / len;
    for (let i = 0; i < count; i++) { const u = Math.random(), s = rnd(-1, 1) * rnd(0.4, 4.4), al = rnd(-1, 3); this.glass.add(t + d1 + (d2 - d1) * u, x1 + (x2 - x1) * u, rnd(0.1, 1.7), z1 + (z2 - z1) * u, nx * s + tx * al, rnd(-0.5, 3.4), nz * s + tz * al, 0.025 + Math.random() ** 2.4 * 0.17, c); }
    for (let i = 0; i < count * 0.18; i++) { const u = Math.random(); this.sparks.add(t + d1 + (d2 - d1) * u, x1 + (x2 - x1) * u, rnd(0.2, 1.6), z1 + (z2 - z1) * u, rnd(-6, 6), rnd(1, 7), rnd(-6, 6), rnd(0.01, 0.02), c, rnd(0, 0.5)); }
  }
  hole(t: number, x: number, z: number, dx: number, dz: number, c: THREE.Color, k: number) { for (let i = 0; i < 110 * k; i++) { const f = rnd(4, 26); this.glass.add(t, x + dz * rnd(-3, 3), rnd(0.1, 1.7), z + dx * rnd(-3, 3), dx * f + rnd(-4, 4), rnd(1, 7), dz * f + rnd(-4, 4), 0.03 + Math.random() ** 2 * 0.16, c); if (i % 2) this.sparks.add(t, x, rnd(0.2, 1.2), z, dx * f * 1.3 + rnd(-6, 6), rnd(0, 8), dz * f * 1.3 + rnd(-6, 6), rnd(0.012, 0.028), c, rnd(0, 0.6)); } }
  /** Grinding along glass, tires at full power. */
  scrape(t: number, x: number, y: number, z: number, vx: number, vz: number, c: THREE.Color) { this.sparks.add(t, x, y, z, vx + rnd(-2.5, 2.5), rnd(0.5, 4.5), vz + rnd(-2.5, 2.5), rnd(0.008, 0.02), c, rnd(-0.1, 0.35)); }
  /** What a rider's chosen effect leaves behind. (cx, cz) is how the air moves past, dt keeps the amount even at any frame rate. Looks only. */
  adorn(kind: number, t: number, dt: number, x: number, z: number, dx: number, dz: number, cx: number, cz: number, c: THREE.Color, k: number) {
    const many = (rate: number) => { const n = rate * dt * k; return Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); }, at = (back: number, w: number): [number, number] => { const s = rnd(-w, w); return [x - dx * back + dz * s, z - dz * back - dx * s]; };
    if (kind === 1) for (let i = many(38); i > 0; i--) { const [a, b] = at(rnd(2.2, 3), 0.22); this.sparks.add(t, a, rnd(0.35, 1.1), b, cx + rnd(-0.8, 0.8), rnd(1.2, 3.6), cz + rnd(-0.8, 0.8), rnd(0.006, 0.013), Math.random() < 0.6 ? EMBER : c, rnd(0.35, 1.1)); }
    else if (kind === 2) for (let i = many(34); i > 0; i--) { const s = Math.random() < 0.5 ? -1 : 1, [a, b] = at(rnd(0.1, 2.9), 0.1), f = rnd(3, 9) * s; this.sparks.add(t, a, 0.05, b, cx * 0.4 + dz * f, rnd(0, 0.7), cz * 0.4 - dx * f, rnd(0.006, 0.012), PALE, rnd(-0.1, 0.2)); }
    else if (kind === 3) for (let i = many(15); i > 0; i--) { const [a, b] = at(rnd(2.3, 3.1), 0.25); this.glass.add(t, a, rnd(0.4, 1.2), b, cx + rnd(-1.6, 1.6), rnd(0.8, 3.4), cz + rnd(-1.6, 1.6), rnd(0.018, 0.05), c); }
    else if (kind === 4) for (let i = many(60); i > 0; i--) { const [a, b] = at(rnd(2.6, 2.9), 0.09); this.sparks.add(t, a, rnd(0.62, 1.02), b, cx * rnd(0.7, 1.1) + rnd(-0.35, 0.35), rnd(-0.2, 0.7), cz * rnd(0.7, 1.1) + rnd(-0.35, 0.35), rnd(0.007, 0.016), i % 3 ? c : PALE, rnd(0.1, 0.45)); }
  }
  update() { this.glass.update(); this.sparks.update(); this.smoke.update(); this.rings.update(); }
  dispose() { for (const p of [this.glass, this.sparks, this.smoke, this.rings]) p.dispose(); }
}
