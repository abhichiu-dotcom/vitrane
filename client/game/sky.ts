/** The sky, the lights and the glassworks around the lake. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Arena } from "../../shared/arenas.ts";

const noise = /* glsl */ `
float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p=p*2.03+7.1; a*=.5; } return s; }`;

export function makeSky(a: Arena) {
  const c = (h: string) => new THREE.Color(h);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: c(a.sky.top) }, mid: { value: c(a.sky.mid) }, low: { value: c(a.sky.low) }, glow: { value: c(a.sky.glow) }, fogc: { value: c(a.sky.fog) }, t: { value: 0 } },
    vertexShader: "varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }",
    fragmentShader: `uniform vec3 top,mid,low,glow,fogc; uniform float t; varying vec3 d; ${noise}
      void main(){
        vec3 v=normalize(d); float y=max(v.y,0.), az=atan(v.x,v.z);
        float sun=pow(max(dot(normalize(vec3(v.x,0.,v.z)),normalize(vec3(.35,0.,1.))),0.),3.);
        vec3 col=mix(low,mid,smoothstep(0.,.2,y)); col=mix(col,top,smoothstep(.12,.62,y));
        col=mix(mid*.7,col,.42+.58*sun);
        // long bands of cloud, lit from below
        vec2 q=vec2(abs(az)*2.2,y*13.); float cl=fbm(q+vec2(t*.006,0.)); cl=smoothstep(.46,.78,cl)*smoothstep(.02,.1,y)*smoothstep(.62,.2,y);
        col=mix(col,mix(mid*.55,glow,.25+.75*sun*smoothstep(.36,.02,y)),cl*.62);
        col+=glow*sun*exp(-y*15.)*.55;
        // a broken moon: a disc with a bite of shards drifting off it
        vec3 mdir=normalize(vec3(-.55,.42,.72)); vec3 mx=normalize(cross(vec3(0,1,0),mdir)), my=cross(mdir,mx);
        vec2 p=vec2(dot(v,mx),dot(v,my))/max(dot(v,mdir),.001); 
        if(dot(v,mdir)>0.){ float r=length(p); float edge=.155+.0*p.x; float crack=vn(p*26.)*.05+vn(p*60.)*.02;
          float disc=smoothstep(edge+.003,edge-.003,r); float cut=smoothstep(.035,.045,p.x*.8+p.y*.55+crack-.015);
          float lit=.42+.58*smoothstep(-.16,.16,-p.x+p.y*.5); float mare=.75+.35*fbm(p*17.);
          vec3 moon=mix(glow,vec3(1.,.93,.86),.6)*lit*mare; col=mix(col,moon,disc*(1.-cut)*.95);
          vec2 s=p-vec2(.03,.02); vec2 g=floor(s*21.); vec2 f=fract(s*21.)-.5; float k9=h2(g+3.); f=mat2(cos(k9*6.),-sin(k9*6.),sin(k9*6.),cos(k9*6.))*f*(1.+k9+r*4.); float on=step(.35+r*1.6,h2(g))*step(.06,p.x*.8+p.y*.55)*step(r,.27);
          col=mix(col,moon*1.05,on*smoothstep(.02,-.02,max(abs(f.x)*1.2+f.y*.6,-f.y)-.24)*.9); }
        vec2 sg=vec2(az*90.,y*110.); float st=step(.9965,h2(floor(sg)))*smoothstep(.32,.05,length(fract(sg)-.5))*smoothstep(.22,.6,y)*(1.-cl); col+=st*(.5+.5*sin(t*2.+h2(floor(sg)*1.7)*40.))*vec3(1.,.9,.85)*.9;
        col=mix(fogc,col,smoothstep(-.01,.055,v.y));
        gl_FragColor=vec4(col,1.); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), m); mesh.renderOrder = -10; mesh.frustumCulled = false;
  return mesh;
}

/** Tall kilns, arches and hanging glass floats, far bigger than the riders. */
export function makeScenery(a: Arena, detail: boolean) {
  const g = new THREE.Group(), rnd = seeded(a.id.length * 97 + a.half), dark: THREE.BufferGeometry[] = [], lamp: THREE.BufferGeometry[] = [];
  const add = (list: THREE.BufferGeometry[], geo: THREE.BufferGeometry, m: THREE.Matrix4) => { const n = (geo.index ? geo.toNonIndexed() : geo.clone()); const o = new THREE.BufferGeometry(); o.setAttribute("position", n.attributes.position.clone()); o.setAttribute("normal", n.attributes.normal.clone()); list.push(o.applyMatrix4(m)); };
  const M = (x: number, y: number, z: number, ry = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(s, s, s));

  // Kilns: bottle-shaped chimneys with ribs and lit slits.
  const profile = [[0, 0], [15, 0], [16, 4], [15.5, 18], [13, 34], [8.5, 50], [5.6, 66], [5, 88], [6.2, 92], [6.2, 95], [0, 95]].map(([x, y]) => new THREE.Vector2(x, y));
  const kiln = new THREE.LatheGeometry(profile, 24);
  const count = detail ? 18 : 11;
  for (let i = 0; i < count; i++) {
    const an = (i / count) * Math.PI * 2 + (rnd() - 0.5) * 0.2, r = a.half * 1.75 + rnd() * 150, s = 0.75 + rnd() * 1.1 + (r - 200) / 400, x = Math.cos(an) * r, z = Math.sin(an) * r;
    add(dark, kiln, M(x, -1, z, rnd() * 6, s));
    for (let k = 0; k < 5; k++) add(dark, new THREE.TorusGeometry(15.8 - k * 1.1, 0.6, 6, 28).rotateX(Math.PI / 2).translate(0, 4 + k * 8, 0), M(x, -1, z, 0, s));
    const face = Math.atan2(-x, -z), n = 7;
    for (let row = 0; row < 3; row++) for (let k = 0; k < n; k++) {
      if (rnd() < 0.25) continue;
      const w = (k / (n - 1) - 0.5) * 2.1, y = 9 + row * 8.2, rad = [15.75, 15.2, 13.9][row];
      add(lamp, new THREE.BoxGeometry(0.75, 4.6, 0.35).translate(0, 0, rad).rotateY(w), M(x, -1 + y * s, z, face, s));
    }
    add(lamp, new THREE.TorusGeometry(5.5, 0.35, 6, 28).rotateX(Math.PI / 2).translate(0, 89, 0), M(x, -1, z, 0, s));
  }
  // Four arches that riders see at the end of each long run.
  for (let i = 0; i < 4; i++) {
    const an = (i / 4) * Math.PI * 2, r = a.half * 1.32, pts = Array.from({ length: 25 }, (_, k) => { const t = (k / 24) * Math.PI; return new THREE.Vector3(Math.cos(t) * 44, Math.sin(t) ** 0.8 * 58, 0); });
    const curve = new THREE.CatmullRomCurve3(pts), mat = M(Math.sin(an) * r, -1, Math.cos(an) * r, an);
    add(dark, new THREE.TubeGeometry(curve, 60, 3, 6), mat);
    add(lamp, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => p.clone().multiplyScalar(0.935))), 60, 0.16, 5), mat);
  }
  // Low dunes on the horizon.
  const dunes = new THREE.PlaneGeometry(1, 1, 220, 5), dp = dunes.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < dp.count; i++) { const u = dp.getX(i) + 0.5, v = dp.getY(i) + 0.5, an = u * Math.PI * 2, R = 470 + v * 190, h = (Math.sin(an * 5 + 1) * 13 + Math.sin(an * 11) * 8 + Math.sin(an * 23 + 2) * 4 + 26) * Math.sin(v * Math.PI * 0.5) ** 1.4; dp.setXYZ(i, Math.cos(an) * R, h - 2, Math.sin(an) * R); }
  dunes.computeVertexNormals(); add(dark, dunes, new THREE.Matrix4());

  const stone = new THREE.MeshStandardMaterial({ color: new THREE.Color(a.sky.fog).lerp(new THREE.Color("#07040a"), 0.55), roughness: 0.9, metalness: 0.1, side: THREE.DoubleSide });
  const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(a.sky.lamp).multiplyScalar(1.7) });
  g.add(new THREE.Mesh(mergeGeometries(dark)!, stone), new THREE.Mesh(mergeGeometries(lamp)!, light));

  // Glass floats, like fishing floats the size of houses, drifting over the lake.
  const floats = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 24, 16), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t: { value: 0 } },
    vertexShader: "varying vec3 n,v; varying vec3 c; varying vec3 o; uniform float t; void main(){ c=instanceColor; o=position; vec4 w=instanceMatrix*vec4(position,1.); w.y+=sin(t*.4+instanceMatrix[3].x)*1.6; vec4 m=viewMatrix*w; v=-normalize(m.xyz); n=normalize(mat3(viewMatrix)*mat3(instanceMatrix)*normal); gl_Position=projectionMatrix*m; }",
    fragmentShader: "varying vec3 n,v,c,o; void main(){ float f=clamp(1.-abs(dot(n,v)),.0001,1.); float net=smoothstep(.93,1.,max(abs(sin(o.y*9.)),abs(sin(atan(o.x,o.z)*6.)))); float hot=pow(1.-f,6.); gl_FragColor=vec4(c*(pow(f,2.)*1.1+hot*1.5+.1)*(1.-net*.6),.28+f*.5+hot*.4); }",
  }), 16);
  const tones = [a.sky.lamp, a.sky.glow, a.sky.low, "#ff8fa8", "#7fe0c0"], m4 = new THREE.Matrix4();
  for (let i = 0; i < 16; i++) { const an = rnd() * 7, r = a.half * (1.12 + rnd() * 0.75), s = 3 + rnd() * 6; m4.makeScale(s, s, s).setPosition(Math.cos(an) * r, 17 + rnd() * 34, Math.sin(an) * r); floats.setMatrixAt(i, m4); floats.setColorAt(i, new THREE.Color(tones[i % 5])); }
  floats.frustumCulled = false; g.add(floats);

  // Pillars inside the arena are solid, so they are bright-edged and easy to read.
  const bd: THREE.BufferGeometry[] = [], bl: THREE.BufferGeometry[] = [];
  for (const b of a.blocks) {
    const mat = M(b.x, 0, b.z);
    add(bd, new THREE.BoxGeometry(b.w, b.h, b.d, 1, 1, 1).translate(0, b.h / 2, 0), mat);
    for (const y of [0.06, 1.7, b.h - 0.3]) for (const [w, d, x, z] of [[b.w, 0.12, 0, b.d / 2], [b.w, 0.12, 0, -b.d / 2], [0.12, b.d, b.w / 2, 0], [0.12, b.d, -b.w / 2, 0]]) add(bl, new THREE.BoxGeometry(w + 0.12, 0.12, d + 0.12).translate(x, y, z), mat);
    if (b.w === b.d) add(bl, new THREE.OctahedronGeometry(b.w * 0.42).translate(0, b.h + b.w * 0.55, 0), mat);
  }
  if (bd.length) g.add(new THREE.Mesh(mergeGeometries(bd)!, new THREE.MeshStandardMaterial({ color: "#1b1016", roughness: 0.35, metalness: 0.6 })), new THREE.Mesh(mergeGeometries(bl)!, new THREE.MeshBasicMaterial({ color: new THREE.Color(a.sky.lamp).multiplyScalar(1.9) })));

  return { group: g, update: (t: number) => { (floats.material as THREE.ShaderMaterial).uniforms.t.value = t; }, dispose: () => g.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }) };
}
export function seeded(s: number) { return () => { s = (s + 0x6d2b79f5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
export { noise };
