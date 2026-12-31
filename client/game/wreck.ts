/**
 * What is left of a bike. Everything in this world is glass, so a machine goes the way tempered glass does:
 * a front runs through it from the nose and it falls into thousands of small dice that keep their color.
 * The dice are taken once from the surface of each model; the motion is worked out on the graphics card.
 */
import * as THREE from "three";
import { assets } from "./assets.ts";
import { airGLSL, world } from "./surface.ts";

const COUNT = 3400, shapes = new Map<number, THREE.InstancedBufferGeometry>();
/** Base colors by material number, in the order the models use. The first is the rider's own color; 5 and 6 are lights. */
const TONE = ["", "#15171c", "#2c2e35", "#8d8882", "#0d0d0f", "", "", "#1a222c", "#1c1c22", "#2b2d34", "#0a0a0b", "#383634", ""];

function dice(design: number) {
  const have = shapes.get(design); if (have) return have; const m = assets.bikes[design], at = new Float32Array(COUNT * 4), tone = new Float32Array(COUNT * 4), tris: { g: THREE.BufferGeometry; o: THREE.Vector3; i: number; a: number }[] = []; let total = 0;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), c = new THREE.Color(), zero = new THREE.Vector3(), id = (g: THREE.BufferGeometry, t: number) => (g.index ? g.index.getX(t) : t);
  for (const [g, o] of [[m.body[1], zero], [m.rider[1], zero], ...m.wheels.map((w) => [w.lod[1], w.at])] as [THREE.BufferGeometry, THREE.Vector3][]) { const p = g.attributes.position, n = g.index?.count ?? p.count; for (let i = 0; i < n; i += 3) { A.fromBufferAttribute(p, id(g, i)); B.fromBufferAttribute(p, id(g, i + 1)); C.fromBufferAttribute(p, id(g, i + 2)); total += B.sub(A).cross(C.sub(A)).length(); tris.push({ g, o, i, a: total }); } }
  let k = 0; for (let n = 0; n < COUNT; n++) {
    const want = ((n + Math.random()) / COUNT) * total; while (k < tris.length - 1 && tris[k].a < want) k++; const { g, o, i } = tris[k], p = g.attributes.position; let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    A.fromBufferAttribute(p, id(g, i)); B.fromBufferAttribute(p, id(g, i + 1)); C.fromBufferAttribute(p, id(g, i + 2)); A.multiplyScalar(1 - u - v).addScaledVector(B, u).addScaledVector(C, v).add(o); const mat = Math.min(12, Math.floor(g.attributes.color.getY(id(g, i)) * 16)); c.set(TONE[mat] || "#ffffff"); at.set([A.x, A.y, A.z, Math.random()], n * 4); tone.set([c.r, c.g, c.b, mat === 0 ? 1 : mat === 5 || mat === 6 || mat === 12 ? 2 : 0], n * 4);
  }
  const box = new THREE.BoxGeometry(1, 1, 1), g = new THREE.InstancedBufferGeometry(); g.index = box.index; g.setAttribute("position", box.attributes.position); g.setAttribute("normal", box.attributes.normal); g.setAttribute("at", new THREE.InstancedBufferAttribute(at, 4)); g.setAttribute("tone", new THREE.InstancedBufferAttribute(tone, 4)); g.instanceCount = COUNT; shapes.set(design, g); return g;
}

export class Wreck {
  mesh: THREE.Mesh; private mat: THREE.ShaderMaterial;
  /** born: play it backwards. The dice rise from the floor and close into a bike. */
  constructor(design: number, tint: THREE.Color, kick: THREE.Vector3, sunDir: THREE.Vector3, born = false, lamp = tint) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...world, age: { value: 0 }, born: { value: born ? 1 : 0 }, tint: { value: tint }, lamp: { value: lamp }, kick: { value: kick }, sun: { value: sunDir } },
      vertexShader: `attribute vec4 at,tone; uniform float age,born; uniform vec3 kick,tint,lamp; varying vec3 n,w,col; varying float lit,t,edge,glint; 
        void main(){ float r1=fract(at.w*7.13), r2=fract(at.w*13.7), r3=fract(at.w*29.3), r4=fract(at.w*51.9); float start=max(0.,.55-at.z)*.026+r3*.02; t=max(0.,age-start); lit=step(1.5,tone.w); col=tone.w>.5&&tone.w<1.5?tint*.62+.01:lit>.5?mix(lamp,vec3(1.,.97,.92),.3):tone.rgb;
          vec3 from=at.xyz-vec3(0.,.45,-1.35); vec3 vel=normalize(from+vec3(r1-.5,r2-.5,r4-.5)*.9)*(1.2+pow(r2,3.)*8.5)+kick*(.25+.95*r3)+vec3((r4-.5)*2.,.8+pow(r1,2.)*5.5,0.); float dr=(1.-exp(-t*1.25))/1.25; vec3 p=at.xyz+vel*dr; p.y-=4.9*t*t; float size=mix(.030,.078,r4*r4); float rest=size*.5; if(born>.5){ float k=t; p=at.xyz+vec3((r1-.5)*2.6,-at.y+.04+r2*1.7*k,(r4-.5)*3.2-k*1.6)*smoothstep(0.,1.,k)+vec3(sin(at.w*60.+k*7.),0.,cos(at.w*60.+k*7.))*k*.7; } else if(p.y<rest){ float q=t*6.5+r1*6.; p.y=rest+abs(sin(q))*.30*exp(-t*2.3)*r3; }
          float a=t*(4.+r1*15.)*exp(-t*.75), s=sin(a), c=cos(a), b=at.w*300., s2=sin(b+a*.7), c2=cos(b+a*.7); mat3 R=mat3(c,0.,s,0.,1.,0.,-s,0.,c)*mat3(1.,0.,0.,0.,c2,-s2,0.,s2,c2); if(t<=0.) R=mat3(1.); float gone=1.-smoothstep(1.7+r1*.7,2.5+r1*.7,t);
          vec4 m=modelMatrix*vec4(p+R*(position*size*gone*(t<=0.?1.15:1.)),1.); w=m.xyz; n=normalize(mat3(modelMatrix)*(R*normal)); edge=r2; glint=born>.5?(.25+1.6*r2*r2)*smoothstep(0.,.35,t):0.; gl_Position=projectionMatrix*viewMatrix*m; }`,
      fragmentShader: `uniform vec3 lamp,sun; varying vec3 n,w,col; varying float lit,t,edge,glint; ${airGLSL}
        void main(){ vec3 N=normalize(n), V=normalize(cameraPosition-w); float nv=abs(dot(N,V)), F=.05+.95*pow(1.-nv,5.); vec3 R=reflect(-V,N); vec3 g=min(glowAt(w,N),vec3(1.1))*.7; vec3 amb=skyAt(vec3(N.x*.4,abs(N.y)*.8+.2,N.z*.4),6.)*.75; vec3 c=col*(amb+g*1.1+max(dot(N,sun),0.)*.9)+skyAt(vec3(R.x,abs(R.y),R.z),2.)*F*1.1+vec3(1.,.93,.84)*pow(max(dot(N,normalize(V+sun)),0.),70.)*1.1;
          c+=col*lit*2.6*exp(-t*1.6); c+=mix(lamp,vec3(1.,.96,.9),.5)*glint; c+=mix(lamp,vec3(1.,.86,.6),.35)*exp(-t*7.)*step(.0001,t)*(.5+edge*1.6); gl_FragColor=vec4(air(c,w,cameraPosition),1.); }`,
    });
    this.mesh = new THREE.Mesh(dice(design), this.mat); this.mesh.frustumCulled = false;
  }
  set age(t: number) { this.mat.uniforms.age.value = t; }
  dispose() { this.mat.dispose(); }
}
