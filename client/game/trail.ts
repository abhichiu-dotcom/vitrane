/**
 * The walls riders pour. All of them are one draw call.
 * Each piece is a stretch of a solid glass profile, straight or bent round a corner, so a trail reads as one
 * continuous casting. The same pieces are drawn a second time from above into the arena's light map.
 */
import * as THREE from "three";
import { airGLSL, world } from "./surface.ts";

export const WALL = { height: 1.72, max: 6000, riders: 24, bend: 1.15 };
const N = 9; // slices along a piece, enough for a smooth bend

/** Outline of the wall, from the outside of the foot, over the rail and down the other side: x in meters, y as a share of the height. */
const PROFILE: [number, number][] = [[0.15, 0], [0.15, 0.03], [0.088, 0.062], [0.078, 0.12], [0.07, 0.5], [0.07, 0.86], [0.095, 0.895], [0.105, 0.93], [0.095, 0.972], [0.055, 1], [0, 1.006]];

export class Trails {
  group = new THREE.Group(); lightScene = new THREE.Scene();
  private a = new THREE.InstancedBufferAttribute(new Float32Array(WALL.max * 4), 4).setUsage(THREE.DynamicDrawUsage); private b = new THREE.InstancedBufferAttribute(new Float32Array(WALL.max * 4), 4).setUsage(THREE.DynamicDrawUsage); private c = new THREE.InstancedBufferAttribute(new Float32Array(WALL.max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private n = 0; private geos: THREE.InstancedBufferGeometry[] = []; private spots: THREE.InstancedMesh; private spotN = 0;
  u = { ...world, /** rgb, finish */ tint: { value: Array.from({ length: WALL.riders }, () => new THREE.Vector4()) }, /** trail length, seconds since the crash (or -1), length at the crash */ life: { value: Array.from({ length: WALL.riders }, () => new THREE.Vector4(0, -1, 0, 0)) } };
  constructor() {
    const pts = [...PROFILE, ...PROFILE.slice(0, -1).reverse().map(([x, y]): [number, number] => [-x, y])], pos: number[] = [], nor: number[] = [], idx: number[] = [], m = pts.length;
    const nx = pts.map((_, i) => { const p = pts[Math.max(0, i - 1)], q = pts[Math.min(m - 1, i + 1)], dx = q[0] - p[0], dy = (q[1] - p[1]) * WALL.height, l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; });
    for (let s = 0; s <= N; s++) for (let i = 0; i < m; i++) { pos.push(pts[i][0], pts[i][1], s / N); nor.push(nx[i][0], nx[i][1], 0); }
    for (let s = 0; s < N; s++) for (let i = 0; i < m - 1; i++) { const p = s * m + i; idx.push(p, p + 1, p + m, p + m, p + 1, p + m + 1); }
    for (const [z, d] of [[0, -1], [1, 1]]) { const o = pos.length / 3; for (let i = 0; i < m; i++) { pos.push(pts[i][0], pts[i][1], z); nor.push(0, 0, d); } for (let i = 0; i < PROFILE.length - 1; i++) { const p = o + i, q = o + m - 1 - i; d > 0 ? idx.push(p, p + 1, q, q, p + 1, q - 1) : idx.push(p, q, p + 1, q, q - 1, p + 1); } }
    const base = new THREE.BufferGeometry(); base.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); base.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); base.setIndex(idx);
    const head = `attribute vec4 a,b,c; uniform vec4 tint[${WALL.riders}]; uniform vec4 life[${WALL.riders}];
      void bend(float s, out vec2 at, out vec2 dir){ vec2 d=a.zw, n=vec2(d.y,-d.x); float k=b.y; if(abs(k)<1e-4){ at=a.xy+d*s; dir=d; } else { float th=s*k; at=a.xy+(d*sin(th)+n*(1.-cos(th)))/k; dir=d*cos(th)+n*sin(th); } }`;
    const wall = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.u, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: head + `varying vec3 w,nn,col; varying vec4 q; varying float style,dead,cool,cap;
        void main(){ int i=int(b.z+.5); vec2 at,dir; float s=position.z*b.x; bend(s,at,dir); float al=b.w+position.z*c.x; float back=life[i].x-al; cool=back; style=tint[i].w; col=tint[i].rgb;
          cap=abs(normal.z); if(cap>.5&&((normal.z<0.&&c.y<.5)||(normal.z>0.&&c.z<.5))){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float wave=life[i].y<0.?-1.:life[i].y-back/210.; dead=wave;
          float grow=smoothstep(2.1,6.2,back); float fat=mix(.35,1.,grow); float h=${WALL.height.toFixed(2)}*mix(.10,1.,grow*grow*(3.-2.*grow)); if(dead>0.) h*=1.-smoothstep(.05,.42,dead)*.9;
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
            else if(style>1.5&&style<2.5) s*=.35+1.3*pow(.5+.5*sin(p.x*15.),2.);
            else if(style>2.5){ float ve=vn(vec2(p.x*.8,p.y*2.6)+vn(p*vec2(1.6,5.)+float(k))*1.7); s+=smoothstep(.055,.0,abs(ve-.5))*2.1; }
            inner+=col*s*(k==1?1.:.42); }
          inner*=.21*mix(.62,1.,smoothstep(.95,.1,y))*(1.-lead*.92);
          // the filament that carries the charge, seen through the body
          float fy=y+sy*.8; float core=exp(-pow((fy-.17-.012*sin(q.x*1.7-time*5.))/.020,2.))+.55*exp(-pow((fy-.17)/.085,2.)); float pulse=.72+.55*pow(.5+.5*sin(q.x*.42-time*7.),8.);
          vec3 white=vec3(1.,.965,.92); vec3 fil=mix(col,white,.34)*core*pulse*1.55;
          float rail=smoothstep(.868,.90,y); vec3 rl=mix(col,white,.06)*rail*mix(.62,.34,abs(V.y));
          float foot=smoothstep(.055,.0,y); vec3 ft=col*foot*1.1;
          float F=.045+.955*pow(1.-nv,5.); vec3 R=reflect(-V,n); vec3 refl=skyAt(vec3(R.x,abs(R.y),R.z),1.5+far*2.)*F*.8+glowAt(w+R*2.5,vec3(0.))*F*.6; float spec=pow(max(dot(n,normalize(V+normalize(vec3(-.4,.75,.35)))),0.),160.)*1.3;
          vec3 melt=mix(col,vec3(1.,.62,.28),.35)*hot*(.05+.8*pow(vn(vec2(q.x*1.7-time*7.,y*5.+time*2.)),2.))*1.6;
          vec3 c=inner+col*.035+fil+rl+ft+melt+refl+spec; float edge=pow(1.-nv,3.)*.35; c+=col*edge*.55; if(cap>.5) c=mix(col,white,.35)*1.5;
          if(dead>-.04){ float k=exp(-pow((dead)/.05,2.)); c+=mix(col,white,.6)*k*2.6; }
          float al=clamp(  .46+core*.30+rail*.55+foot*.5+lead*.5+F*.75+hot*.25,0.,.96);
          vec3 aired=air(c,w,cameraPosition); gl_FragColor=vec4(mix(c,aired,.75),al); }`,
    });
    const mesh = new THREE.Mesh(this.geo(base), wall); mesh.frustumCulled = false; mesh.renderOrder = 2; this.group.add(mesh);
    // the light map's version: a soft strip on the ground, brightest beside the wall
    const strip = new THREE.PlaneGeometry(1, 1, 1, N).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const cast = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: this.u, vertexShader: "uniform float glowK; " + head + `varying float x; varying vec3 col; varying vec2 e; void main(){ int i=int(b.z+.5); vec2 at,dir; float ex=b.y==0.?1.5:0.; float s=position.z*(b.x+ex*2.)-ex; bend(s,at,dir); e=vec2(s,b.x); x=position.x*2.; float back=life[i].x-(b.w+position.z*c.x); float wv=life[i].y<0.?1.:1.-smoothstep(0.,.35,life[i].y-back/210.); float hot=exp(-max(back-2.,0.)*.14); col=mix(tint[i].rgb,vec3(1.,.72,.42),hot*.35)*(.85+hot*1.4)*wv*step(1.2,back); vec2 p=at+vec2(dir.y,-dir.x)*position.x*22.; gl_Position=vec4(p*glowK*2.,0.,1.); }`, fragmentShader: "varying float x; varying vec3 col; varying vec2 e; void main(){ float d=abs(x)*11.; float f=(1./(1.+d*d*.55)-.0148)*(1.-smoothstep(.75,1.,abs(x))); float en=max(max(-e.x,e.x-e.y),0.)/1.5; gl_FragColor=vec4(col*f*max(0.,1.-en)*.62,1.); }" });
    const lm = new THREE.Mesh(this.geo(strip), cast); lm.frustumCulled = false; this.lightScene.add(lm);
    const sg = new THREE.PlaneGeometry(1, 1); this.spots = new THREE.InstancedMesh(sg, new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { glowK: world.glowK }, vertexShader: "uniform float glowK; varying vec2 p; varying vec3 c; void main(){ p=position.xy*2.; c=instanceColor; float r=instanceMatrix[0][0]; gl_Position=vec4((instanceMatrix[3].xz+position.xy*2.*r)*glowK*2.,0.,1.); }", fragmentShader: "varying vec2 p; varying vec3 c; void main(){ float d=length(p); float f=(1./(1.+d*d*14.)-.066)*(1.-smoothstep(.8,1.,d)); gl_FragColor=vec4(c*max(f,0.),1.); }" }), 48); this.spots.setColorAt(0, new THREE.Color()); this.spots.frustumCulled = false; this.spots.count = 0; this.lightScene.add(this.spots);
  }
  private geo(base: THREE.BufferGeometry) { const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.attributes.position = base.attributes.position; g.attributes.normal = base.attributes.normal; g.setAttribute("a", this.a); g.setAttribute("b", this.b); g.setAttribute("c", this.c); g.instanceCount = 0; this.geos.push(g); return g; }
  begin() { this.n = 0; this.spotN = 0; }
  private put(x: number, z: number, dx: number, dz: number, len: number, k: number, slot: number, along: number, span: number, c0: number, c1: number) { if (this.n >= WALL.max || len <= 0.001) return; const i = this.n++ * 4; this.a.array.set([x, z, dx, dz], i); this.b.array.set([len, k, slot, along], i); this.c.array.set([span, c0, c1, 0], i); }
  /** Adds one rider's whole trail. corners are where they turned; pieces are what is left standing. */
  add(slot: number, corners: [number, number][], starts: number[], pieces: { part: number; along: number; x1: number; z1: number; x2: number; z2: number }[]) {
    const n = corners.length, size = (k: number) => (k < n - 1 ? starts[k + 1] - starts[k] : 1e9), last = pieces.at(-1), liveLen = last && last.part === n - 1 ? last.along - starts[n - 1] + Math.abs(last.x2 - last.x1) + Math.abs(last.z2 - last.z1) : 0;
    const R = (k: number) => (k <= 0 || k > n - 1 ? 0 : Math.min(WALL.bend, size(k - 1) * 0.49, (k === n - 1 ? Math.max(0, liveLen - 2.2) : size(k)) * 0.49));
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i], len = Math.abs(p.x2 - p.x1) + Math.abs(p.z2 - p.z1); if (len < 0.01) continue; const dx = Math.sign(p.x2 - p.x1), dz = Math.sign(p.z2 - p.z1), prev = pieces[i - 1], next = pieces[i + 1];
      const atStart = p.part > 0 && p.along - starts[p.part] < 0.01, joined = atStart && !!prev && prev.part === p.part - 1 && Math.abs(prev.x2 - p.x1) + Math.abs(prev.z2 - p.z1) < 0.02;
      const atEnd = p.part < n - 1 && !!next && next.part === p.part + 1 && next.along - starts[next.part] < 0.01 && Math.abs(next.x1 - p.x2) + Math.abs(next.z1 - p.z2) < 0.02;
      const r0 = joined ? R(p.part) : 0, r1 = atEnd ? R(p.part + 1) : 0, live = p.part === n - 1 && i === pieces.length - 1;
      if (joined && r0 > 0.02) { const px = Math.sign(prev.x2 - prev.x1), pz = Math.sign(prev.z2 - prev.z1), side = px * dz - pz * dx; this.put(p.x1 - px * r0, p.z1 - pz * r0, px, pz, (r0 * Math.PI) / 2, (side < 0 ? 1 : -1) / r0, slot, p.along - r0, r0 * 2, 0, 0); }
      this.put(p.x1 + dx * r0, p.z1 + dz * r0, dx, dz, len - r0 - r1, 0, slot, p.along + r0, len - r0 - r1, joined ? 0 : 1, atEnd || live ? 0 : 1);
    }
  }
  /** A round pool of light: headlamps, furnaces, crashes. */
  spot(x: number, z: number, radius: number, c: THREE.Color, k: number) { if (this.spotN >= 48) return; const i = this.spotN++; this.spots.setMatrixAt(i, MX.makeScale(radius, radius, radius).setPosition(x, 0, z)); this.spots.setColorAt(i, CC.copy(c).multiplyScalar(k)); }
  end() { for (const at of [this.a, this.b, this.c]) { at.clearUpdateRanges(); at.addUpdateRange(0, this.n * 4); at.needsUpdate = true; } for (const g of this.geos) g.instanceCount = this.n; this.spots.count = this.spotN; this.spots.instanceMatrix.needsUpdate = true; if (this.spots.instanceColor) this.spots.instanceColor.needsUpdate = true; }
  dispose() { this.geos.forEach((g) => g.dispose()); this.spots.dispose(); }
}
const MX = new THREE.Matrix4(), CC = new THREE.Color();
