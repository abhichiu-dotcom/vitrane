/**
 * The walls riders pour. Each stretch between two trail points is a solid glass profile swept along the same
 * smooth curve the rules use, and neighbours share position and heading exactly, so a trail reads as one
 * continuous casting without gaps or corners. Laid glass is uploaded once and then left alone; only the last
 * few meters behind each bike are rewritten every frame. The same stretches are drawn a second time from above
 * into the arena's light map.
 */
import * as THREE from "three";
import { between, type Pt } from "../../shared/trail.ts";
import { airGLSL, world } from "./surface.ts";

export const WALL = { height: 1.72, max: 9000, fresh: 420, trails: 40 };
/** slices along a stretch: behind the bike, where the wall is still growing, and everywhere else */ const NEAR = 12, FAR = 3, GROWN = 15;

/** Outline of the wall, from the outside of the foot, over the rail and down the other side: x in meters, y as a share of the height. */
const PROFILE: [number, number][] = [[0.15, 0], [0.15, 0.03], [0.088, 0.062], [0.078, 0.12], [0.07, 0.5], [0.07, 0.86], [0.095, 0.895], [0.105, 0.93], [0.095, 0.972], [0.055, 1], [0, 1.006]];

type Cut = [number, number];
/** A block of instances with its own geometry. */
class Batch {
  a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute; c: THREE.InstancedBufferAttribute; geos: THREE.InstancedBufferGeometry[] = []; top = 0; private dirty: number[] = [];
  constructor(public max: number) { const at = () => new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); this.a = at(); this.b = at(); this.c = at(); }
  geo(base: THREE.BufferGeometry) { const g = new THREE.InstancedBufferGeometry(); g.index = base.index; for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.attributes[k]); g.setAttribute("a", this.a); g.setAttribute("b", this.b); g.setAttribute("c", this.c); g.instanceCount = 0; this.geos.push(g); return g; }
  set(i: number, p: Pt, q: Pt, slot: number, c0: number, c1: number) { const k = i * 4; this.a.array.set([p[0], p[1], q[0], q[1]], k); this.b.array.set([p[2], q[2], slot, p[3]], k); this.c.array.set([q[3] - p[3], c0, c1, 0], k); this.dirty.push(i); }
  clear(i: number) { const k = i * 4; this.c.array.set([0, 0, 0, 0], k); this.dirty.push(i); }
  flush(all = false) { for (const g of this.geos) g.instanceCount = this.top; if (!this.dirty.length && !all) return; let lo = Infinity, hi = -1; for (const i of this.dirty) { if (i < lo) lo = i; if (i > hi) hi = i; } this.dirty = []; for (const at of [this.a, this.b, this.c]) { at.addUpdateRange(lo * 4, (hi - lo + 1) * 4); at.needsUpdate = true; } }
}
type Laid = { path: object | null; n: number; version: number; at: { i: number; end: number }[] };

export class Trails {
  group = new THREE.Group(); lightScene = new THREE.Scene();
  private old = new Batch(WALL.max); private fresh = new Batch(WALL.fresh); private free: number[] = []; private laid: Laid[] = Array.from({ length: WALL.trails }, () => ({ path: null, n: 0, version: 0, at: [] }));
  private spots: THREE.InstancedMesh; private spotN = 0;
  u = { ...world, /** rgb, finish */ tint: { value: Array.from({ length: WALL.trails }, () => new THREE.Vector4()) }, /** trail length, seconds since it came down (or -1), how much has melted from its start */ life: { value: Array.from({ length: WALL.trails }, () => new THREE.Vector4(0, -1, 0, 0)) } };
  constructor() {
    const pts = [...PROFILE, ...PROFILE.slice(0, -1).reverse().map(([x, y]): [number, number] => [-x, y])], pos: number[] = [], nor: number[] = [], idx: number[] = [], m = pts.length;
    const nx = pts.map((_, i) => { const p = pts[Math.max(0, i - 1)], q = pts[Math.min(m - 1, i + 1)], dx = q[0] - p[0], dy = (q[1] - p[1]) * WALL.height, l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; });
    const build = (N: number) => { pos.length = nor.length = idx.length = 0;
    for (let s = 0; s <= N; s++) for (let i = 0; i < m; i++) { pos.push(pts[i][0], pts[i][1], s / N); nor.push(nx[i][0], nx[i][1], 0); }
    for (let s = 0; s < N; s++) for (let i = 0; i < m - 1; i++) { const p = s * m + i; idx.push(p, p + 1, p + m, p + m, p + 1, p + m + 1); }
    for (const [z, d] of [[0, -1], [1, 1]]) { const o = pos.length / 3; for (let i = 0; i < m; i++) { pos.push(pts[i][0], pts[i][1], z); nor.push(0, 0, d); } for (let i = 0; i < PROFILE.length - 1; i++) { const p = o + i, q = o + m - 1 - i; d > 0 ? idx.push(p, p + 1, q, q, p + 1, q - 1) : idx.push(p, q, p + 1, q, q - 1, p + 1); } }
    const base = new THREE.BufferGeometry(); base.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); base.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); base.setIndex([...idx]); return base; };
    const head = `attribute vec4 a,b,c; uniform vec4 tint[${WALL.trails}]; uniform vec4 life[${WALL.trails}];
      void bend(float u, out vec2 at, out vec2 dir){ float L=c.x; vec2 t0=vec2(sin(b.x),cos(b.x))*L, t1=vec2(sin(b.y),cos(b.y))*L; float u2=u*u, u3=u2*u; at=(2.*u3-3.*u2+1.)*a.xy+(u3-2.*u2+u)*t0+(-2.*u3+3.*u2)*a.zw+(u3-u2)*t1; vec2 d=(6.*u2-6.*u)*(a.xy-a.zw)+(3.*u2-4.*u+1.)*t0+(3.*u2-2.*u)*t1; float l=length(d); dir=l>1e-5?d/l:vec2(sin(b.x),cos(b.x)); }`;
    const wall = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.u, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: head + `varying vec3 w,nn,col; varying vec4 q; varying float style,dead,cool,cap;
        void main(){ int i=int(b.z+.5); if(c.x<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; } vec2 at,dir; bend(position.z,at,dir); float al=b.w+position.z*c.x; float back=life[i].x-al; float left=life[i].z>0.?al-life[i].z:1e4; cool=min(back,left*.8+2.); style=tint[i].w; col=tint[i].rgb;
          cap=abs(normal.z); if(cap>.5&&((normal.z<0.&&c.y<.5)||(normal.z>0.&&c.z<.5))){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float wave=life[i].y<0.?-1.:life[i].y-back/210.; dead=wave;
          float grow=smoothstep(2.1,6.2,back); float fat=mix(.35,1.,grow); float h=${WALL.height.toFixed(2)}*mix(.10,1.,grow*grow*(3.-2.*grow)); if(dead>0.) h*=1.-smoothstep(.05,.42,dead)*.9; h*=smoothstep(-.5,8.,left);
          vec2 sd=vec2(dir.y,-dir.x); vec2 xz=at+sd*position.x*fat; w=vec3(xz.x,position.y*h,xz.y); nn=vec3(sd.x*normal.x,normal.y,sd.y*normal.x)+vec3(dir.x,0.,dir.y)*normal.z; q=vec4(al,position.y,position.x/.07,h); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
      fragmentShader: `varying vec3 w,nn,col; varying vec4 q; varying float style,dead,cool,cap; ${airGLSL}
        float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
        float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
        void main(){
          if(cool<2.1) discard; float cr=vn(vec2(q.x*2.3,q.y*5.)); if(dead>0.&&cr<dead*3.2) discard;
          vec3 V=normalize(cameraPosition-w), n=normalize(nn); if(dot(n,V)<0.) n=-n; float nv=clamp(dot(n,V),.001,1.); float dist=distance(cameraPosition,w); float far=smoothstep(30.,130.,dist);
          float y=q.y; float hot=exp(-max(cool-2.,0.)*.16);
          // look into the glass: the pattern is read at three depths along the view ray, so it slides against the surface
          vec2 along=normalize(vec2(nn.z,-nn.x)+1e-5); float sx=dot(-V.xz,along)/max(nv,.25)*.07; float sy=-V.y/max(nv,.25)*.07/${WALL.height.toFixed(2)};
          vec3 inner=vec3(0.); float lead=0.; 
          for(int k=0;k<3;k++){ float d=(float(k)+.35)/3.; vec2 p=vec2(q.x+sx*d*1.6,y+sy*d*1.6); float s=0.;
            float fl=vn(vec2(p.x*.55-time*1.6,p.y*6.+float(k)*7.))*vn(vec2(p.x*2.4-time*2.6,p.y*2.+float(k)*3.)); s=.20+fl*.95;
            if(style>.5&&style<1.5){ vec2 g=vec2(p.x*.40+floor(p.y*2.4)*.5,p.y*2.4); vec2 id=floor(g),f=fract(g); float sl=f.x+(f.y-.5)*(h2(id)-.5); float ed=min(min(abs(sl),abs(1.-sl)),min(f.y,1.-f.y)*.7); if(k==0) lead=smoothstep(.030+far*.03,.010,ed); s*=.45+h2(id+floor(sl)*3.1)*1.25; }
            else if(style>1.5&&style<2.5) s*=.55+.75*pow(.5+.5*sin(p.x*21.),3.);
            else if(style>2.5){ float ve=vn(vec2(p.x*.8,p.y*2.6)+vn(p*vec2(1.6,5.)+float(k))*1.7); s+=smoothstep(.055,.0,abs(ve-.5))*2.1; }
            inner+=col*s*(k==1?1.:.42); }
          inner*=.13*mix(.55,1.25,smoothstep(.95,.1,y))*(1.-lead*.92);
          // current running along inside the glass, as fine threads that thin out with height
          float th0=vn(vec2(q.x*.22-time*2.2,(y+sy*.5)*26.)), th1=vn(vec2(q.x*.5-time*4.1,(y+sy*.9)*47.+9.)); inner+=col*(pow(th0,5.)*1.5+pow(th1,6.)*1.3)*mix(1.,.35,y)*(1.-far*.7);
          // the filament that carries the charge, seen through the body
          float fy=y+sy*.8; float core=exp(-pow((fy-.17-.012*sin(q.x*1.7-time*5.))/.020,2.))+.55*exp(-pow((fy-.17)/.085,2.)); float pulse=.72+.55*pow(.5+.5*sin(q.x*.42-time*7.),8.);
          vec3 white=vec3(1.,.965,.92); vec3 fil=mix(col,white,.42)*core*pulse*2.1+col*exp(-pow((fy-.17)/.22,2.))*.30;
          float rail=smoothstep(.868,.90,y); float lip=smoothstep(.972,.990,y)+smoothstep(.022,.0,abs(y-.895))*.55; vec3 rl=col*rail*.16+mix(col,white,.30)*lip*1.25;
          float foot=smoothstep(.055,.0,y); vec3 ft=col*foot*1.1;
          float F=.045+.955*pow(1.-nv,5.); vec3 R=reflect(-V,n); vec3 refl=skyAt(vec3(R.x,abs(R.y),R.z),3.4+far)*F*.8+glowAt(w+R*2.5,vec3(0.))*F*.6; float spec=pow(max(dot(n,normalize(V+normalize(vec3(-.4,.75,.35)))),0.),160.)*1.3;
          vec3 melt=mix(col,vec3(1.,.62,.28),.35)*hot*(.05+.8*pow(vn(vec2(q.x*1.7-time*7.,y*5.+time*2.)),2.))*1.6;
          vec3 c=inner+col*.035+fil+rl+ft+melt+refl+spec; float edge=pow(1.-nv,3.)*.35; c+=col*edge*.55; if(cap>.5) c=mix(col,white,.35)*1.5;
          if(dead>-.04){ float k=exp(-pow((dead)/.05,2.)); c+=mix(col,white,.6)*k*2.6; }
          float al=clamp(  .40+core*.38+rail*.30+lip*.4+foot*.5+lead*.5+F*.75+hot*.25,0.,.96);
          vec3 aired=air(c,w,cameraPosition); gl_FragColor=vec4(mix(c,aired,.75),al); }`,
    });
    // First the depth alone, then color only where it matches: exactly one layer of glass is ever seen, whatever order the pieces come in.
    const front = new THREE.ShaderMaterial({ colorWrite: false, side: THREE.DoubleSide, uniforms: this.u, vertexShader: wall.vertexShader, fragmentShader: "varying vec4 q; varying float dead,cool; float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); } float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); } void main(){ if(cool<2.1) discard; if(dead>0.&&vn(vec2(q.x*2.3,q.y*5.))<dead*3.2) discard; gl_FragColor=vec4(1.); }" }); front.transparent = true;
    for (const [batch, n] of [[this.old, FAR], [this.fresh, NEAR]] as const) { const g = batch.geo(build(n)); for (const [m, order] of [[front, 1.9], [wall, 2]] as const) { const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = order; this.group.add(mesh); } }
    // the light map's version: a soft strip on the ground, brightest beside the wall
    const strip = new THREE.PlaneGeometry(1, 1, 1, 4).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const cast = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: this.u, vertexShader: "uniform float glowK; " + head + `varying float x; varying vec3 col; void main(){ int i=int(b.z+.5); if(c.x<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; } vec2 at,dir; bend(position.z,at,dir); x=position.x*2.; float back=life[i].x-(b.w+position.z*c.x); float wv=life[i].y<0.?1.:1.-smoothstep(0.,.35,life[i].y-back/210.); float hot=exp(-max(back-2.,0.)*.14); col=mix(tint[i].rgb,vec3(1.,.72,.42),hot*.35)*(.85+hot*1.4)*wv*step(1.2,back)*(life[i].z>0.?smoothstep(0.,7.,b.w+position.z*c.x-life[i].z):1.); vec2 p=at+vec2(dir.y,-dir.x)*position.x*22.; gl_Position=vec4(p*glowK*2.,0.,1.); }`, fragmentShader: "varying float x; varying vec3 col; void main(){ float d=abs(x)*11.; float f=(1./(1.+d*d*.55)-.0148)*(1.-smoothstep(.75,1.,abs(x))); gl_FragColor=vec4(col*f*.62,1.); }" });
    for (const batch of [this.old, this.fresh]) { const lm = new THREE.Mesh(batch.geo(strip), cast); lm.frustumCulled = false; this.lightScene.add(lm); }
    const sg = new THREE.PlaneGeometry(1, 1); this.spots = new THREE.InstancedMesh(sg, new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { glowK: world.glowK }, vertexShader: "uniform float glowK; varying vec2 p; varying vec3 c; void main(){ p=position.xy*2.; c=instanceColor; float r=instanceMatrix[0][0]; gl_Position=vec4((instanceMatrix[3].xz+position.xy*2.*r)*glowK*2.,0.,1.); }", fragmentShader: "varying vec2 p; varying vec3 c; void main(){ float d=length(p); float f=(1./(1.+d*d*14.)-.066)*(1.-smoothstep(.8,1.,d)); gl_FragColor=vec4(c*max(f,0.),1.); }" }), 48); this.spots.setColorAt(0, new THREE.Color()); this.spots.frustumCulled = false; this.spots.count = 0; this.lightScene.add(this.spots);
  }
  begin() { this.fresh.top = 0; this.spotN = 0; }
  private wipe(l: Laid) { for (const { i } of l.at) { this.old.clear(i); this.free.push(i); } l.at = []; l.n = 0; }
  /** One stretch, minus whatever has been broken out of it. Holes get closed ends. */
  private pieces(p: Pt, q: Pt, cuts: Cut[], open: boolean, put: (p: Pt, q: Pt, c0: number, c1: number) => void) {
    const L = q[3] - p[3]; if (L < 0.003) return; let from = p[3], c0 = open ? 1 : 0; const mark = (a: number) => (a <= p[3] ? p : a >= q[3] ? q : between(p, q, (a - p[3]) / L));
    for (const [lo, hi] of cuts) { if (hi <= from || lo >= q[3]) continue; if (lo > from + 0.01) put(mark(from), mark(lo), c0, 1); from = Math.max(from, hi); c0 = 1; if (from >= q[3]) return; } put(mark(from), q, c0, 0);
  }
  /** Adds one trail: the points the server laid, then the live end up to the bike. gone: how much has melted from its start. */
  add(slot: number, trail: { pts: Pt[]; cuts: Cut[] }, tail: Pt[], along: number, version = 0, gone = 0) {
    if (slot >= WALL.trails) return;
    const l = this.laid[slot], pts = trail.pts, cuts = trail.cuts.length > 1 ? [...trail.cuts].sort((a, b) => a[0] - b[0]) : trail.cuts; if (l.path !== pts || l.version !== version) { this.wipe(l); l.path = pts; l.version = version; }
    while (l.n + 1 < pts.length && pts[l.n + 1][3] < along - GROWN) { this.pieces(pts[l.n], pts[l.n + 1], cuts, l.n === 0, (p, q, c0, c1) => { const i = this.free.pop() ?? (this.old.top < WALL.max ? this.old.top++ : -1); if (i < 0) return; this.old.set(i, p, q, slot, c0, c1); l.at.push({ i, end: q[3] }); }); l.n++; }
    while (l.at.length && l.at[0].end < gone) { const { i } = l.at.shift()!; this.old.clear(i); this.free.push(i); }
    const put = (p: Pt, q: Pt, c0: number, c1: number) => { if (this.fresh.top < WALL.fresh) this.fresh.set(this.fresh.top++, p, q, slot, c0, c1); }; let q = pts[l.n];
    for (let k = l.n + 1; k < pts.length; k++) { this.pieces(q, pts[k], cuts, k === 1, put); q = pts[k]; } for (const p of tail) { if (p[3] > q[3]) { this.pieces(q, p, cuts, q[3] === 0, put); q = p; } }
  }
  /** Takes a rider's glass out of the picture. */
  drop(slot: number) { const l = this.laid[slot]; if (l.path) { this.wipe(l); l.path = null; } }
  /** Clears every place that no longer has a trail. */
  only(keep: Set<number>) { this.laid.forEach((l, i) => { if (l.path && !keep.has(i)) this.drop(i); }); }
  reset() { this.laid.forEach((_, i) => this.drop(i)); this.old.top = 0; this.free = []; }
  /** A round pool of light: headlamps, furnaces, crashes. */
  spot(x: number, z: number, radius: number, c: THREE.Color, k: number) { if (this.spotN >= 48) return; const i = this.spotN++; this.spots.setMatrixAt(i, MX.makeScale(radius, radius, radius).setPosition(x, 0, z)); this.spots.setColorAt(i, CC.copy(c).multiplyScalar(k)); }
  end() { this.old.flush(); this.fresh.flush(); this.spots.count = this.spotN; this.spots.instanceMatrix.needsUpdate = true; if (this.spots.instanceColor) this.spots.instanceColor.needsUpdate = true; }
  dispose() { for (const g of [...this.old.geos, ...this.fresh.geos]) g.dispose(); this.spots.dispose(); }
}
const MX = new THREE.Matrix4(), CC = new THREE.Color();
