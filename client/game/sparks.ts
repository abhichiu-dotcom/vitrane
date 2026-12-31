/** Glass shards, sparks and drifting embers. Their motion is worked out on the graphics card. */
import * as THREE from "three";

export class Shards {
  mesh: THREE.InstancedMesh; private i = 0; private max: number; private at: THREE.InstancedBufferAttribute; private vel: THREE.InstancedBufferAttribute; private mat: THREE.ShaderMaterial; private lo = Infinity; private hi = 0;
  constructor(max: number) {
    this.max = max;
    const g = new THREE.TetrahedronGeometry(1, 0); g.scale(1, 1.7, 0.35);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(max * 4).fill(-99), 4); this.vel = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    g.setAttribute("at", this.at); g.setAttribute("vel", this.vel); g.setAttribute("tone", new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } },
      vertexShader: `attribute vec4 at,vel; attribute vec3 tone; uniform float t; varying vec3 c; varying vec3 n;
        void main(){ float age=t-at.w, life=1.5+fract(vel.w*7.3)*.9; float k=clamp(age/life,0.,1.); float dead=step(life,age)+step(age,0.);
          float drag=(1.-exp(-age*1.5))/1.5; vec3 p=at.xyz+vel.xyz*drag; p.y-=9.*age*age*.5; float b=p.y; if(b<.05){ p.y=.05+abs(sin(age*9.+vel.w*20.))*.25*exp(-age*2.); }
          float a=age*(4.+vel.w*9.),s=sin(a),q=cos(a); mat3 r1=mat3(q,0.,s,0.,1.,0.,-s,0.,q), r2=mat3(1.,0.,0.,0.,q,-s,0.,s,q); vec3 l=r1*r2*position*vel.w*(1.-k*k)*(1.-dead); n=r1*r2*normal;
          c=mix(vec3(1.,.93,.82),tone,smoothstep(0.,.35,age))*(2.6*exp(-age*2.4)+.75*(1.-k)); gl_Position=projectionMatrix*viewMatrix*vec4(p+l,1.); }`,
      fragmentShader: "varying vec3 c,n; void main(){ gl_FragColor=vec4(c*(.35+1.3*pow(abs(n.z+n.x*.4),4.)),1.); }",
    });
    this.mesh = new THREE.InstancedMesh(g, this.mat, max); this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
  }
  throw(t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, c: THREE.Color) {
    const i = this.i = (this.i + 1) % this.max; this.at.setXYZW(i, x, y, z, t); this.vel.setXYZW(i, vx, vy, vz, size); (this.mesh.geometry.attributes.tone as THREE.InstancedBufferAttribute).setXYZ(i, c.r, c.g, c.b); this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i);
  }
  /** A rider goes to pieces. */
  burst(t: number, x: number, z: number, dx: number, dz: number, c: THREE.Color, n: number) {
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, u = Math.random(), s = 4 + Math.random() * 20; this.throw(t, x + Math.cos(a) * u, 0.3 + Math.random() * 1.6, z + Math.sin(a) * u, Math.cos(a) * s + dx * 9, 3 + Math.random() * 15, Math.sin(a) * s + dz * 9, 0.05 + Math.random() ** 3 * 0.34, c); }
  }
  /** A stretch of wall comes down. */
  fall(t: number, x1: number, z1: number, x2: number, z2: number, c: THREE.Color, per: number, budget: number) {
    const len = Math.hypot(x2 - x1, z2 - z1), n = Math.min(budget, Math.ceil(len * per)), nx = (z2 - z1) / (len || 1), nz = -(x2 - x1) / (len || 1);
    for (let i = 0; i < n; i++) { const u = Math.random(), s = (Math.random() - 0.5) * 9; this.throw(t + Math.random() * 0.3, x1 + (x2 - x1) * u, Math.random() * 2.3, z1 + (z2 - z1) * u, nx * s, Math.random() * 5, nz * s, 0.05 + Math.random() ** 2 * 0.2, c); }
    return n;
  }
  update(t: number) {
    this.mat.uniforms.t.value = t;
    if (this.hi >= this.lo) for (const n of ["at", "vel", "tone"]) this.mesh.geometry.attributes[n].needsUpdate = true;
    this.lo = Infinity; this.hi = 0;
  }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); this.mesh.dispose(); }
}

export function makeEmbers(n: number, color: string) {
  const g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), s = new Float32Array(n);
  for (let i = 0; i < n; i++) { p[i * 3] = Math.random() * 140; p[i * 3 + 1] = Math.random() * 26; p[i * 3 + 2] = Math.random() * 140; s[i] = Math.random(); }
  g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("s", new THREE.BufferAttribute(s, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, eye: { value: new THREE.Vector3() }, c: { value: new THREE.Color(color) }, px: { value: 1 } },
    vertexShader: "attribute float s; uniform float t,px; uniform vec3 eye; varying float a; void main(){ vec3 p=position; p.x+=sin(t*.3+s*40.)*3.+t*1.2; p.y=mod(p.y+t*(.5+s),26.); p.z+=cos(t*.25+s*60.)*3.; p.xz=mod(p.xz-eye.xz,140.)-70.+eye.xz; vec4 m=viewMatrix*vec4(p,1.); a=(.35+.65*sin(t*(1.+s*3.)+s*90.))*smoothstep(75.,30.,-m.z)*smoothstep(4.,14.,-m.z); gl_PointSize=min(px*(1.+s*2.2)*70./max(-m.z,1.),px*9.); gl_Position=projectionMatrix*m; }",
    fragmentShader: "uniform vec3 c; varying float a; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(c*1.6*max(a,0.)*smoothstep(.5,.05,d),1.); }",
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 3;
  return pts;
}
