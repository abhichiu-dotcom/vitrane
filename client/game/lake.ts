/** The floor: a thin sheet of water over dark salt, with brass inlays and a real mirror image. */
import * as THREE from "three";
import type { Arena } from "../../shared/arenas.ts";
import { noise } from "./sky.ts";

export class Lake {
  mesh: THREE.Mesh; private mat: THREE.ShaderMaterial; private target: THREE.WebGLRenderTarget | null = null; private eye = new THREE.PerspectiveCamera(); private bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  constructor(a: Arena, public scale: number) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, mtx: { value: new THREE.Matrix4() }, has: { value: 0 }, base: { value: new THREE.Color(a.sky.floor) }, inlay: { value: new THREE.Color(a.sky.inlay) }, fogc: { value: new THREE.Color(a.sky.fog) }, sky: { value: new THREE.Color(a.sky.mid) }, warm: { value: new THREE.Color(a.sky.low) }, lamp: { value: new THREE.Color(a.sky.lamp) }, t: { value: 0 }, hlf: { value: a.half }, cut: { value: a.cut }, warn: { value: 0 } },
      vertexShader: "uniform mat4 mtx; varying vec4 uvp; varying vec3 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; uvp=mtx*p; gl_Position=projectionMatrix*viewMatrix*p; }",
      fragmentShader: `uniform sampler2D map; uniform float has,t,half_,warn; uniform float hlf; uniform float cut; uniform vec3 base,inlay,fogc,sky,warm,lamp; varying vec4 uvp; varying vec3 w; ${noise}
        float line(float d,float wd){ float a=fwidth(d); return smoothstep(wd+a,wd-a,abs(d)); }
        void main(){
          vec3 v=cameraPosition-w; float dist=length(v); v/=dist; float fr=.1+.9*pow(1.-max(v.y,0.),3.2);
          vec2 rip=vec2(vn(w.xz*.55+t*.35)-.5,vn(w.xz*.55-t*.3+40.)-.5)+.5*vec2(vn(w.xz*2.1+t*.6)-.5,vn(w.xz*2.1-t*.5+9.)-.5);
          float dry=smoothstep(.42,.66,fbm(w.xz*.035)); // patches where salt shows through
          vec3 refl=mix(sky,warm,.25)*.5;
          if(has>.5){ vec2 uv=uvp.xy/uvp.w+rip*.018; float b=.0016+.005*dry; refl=texture2D(map,uv).rgb*.4+texture2D(map,uv+vec2(0.,b*2.)).rgb*.2+texture2D(map,uv-vec2(0.,b*2.)).rgb*.2+texture2D(map,uv+vec2(b,0.)).rgb*.1+texture2D(map,uv-vec2(b,0.)).rgb*.1; }
          vec2 c=w.xz*.32+fbm(w.xz*.2)*1.4; vec2 ci=floor(c),cf=fract(c); float d1=9.,d2=9.; for(int i=-1;i<2;i++)for(int j=-1;j<2;j++){ vec2 g=vec2(float(i),float(j)); vec2 o=g+vec2(h2(ci+g),h2(ci+g+17.))-cf; float d=dot(o,o); if(d<d1){d2=d1;d1=d;} else if(d<d2) d2=d; }
          float crust=smoothstep(.0,.09,sqrt(d2)-sqrt(d1)); 
          vec3 col=base*(1.1+dry*1.5)+vec3(.03,.023,.028)*(1.-crust)*(.4+dry);
          col+=refl*fr*mix(1.,.5,dry)*mix(1.,.8,1.-crust);
          // brass set into the floor: rings, spokes and petals
          float r=length(w.xz),a=atan(w.x,w.z); float fade=smoothstep(170.,40.,dist);
          float ringd=abs(mod(r+12.,24.)-12.); float in1=line(ringd,.07);
          float sp=abs(sin(a*8.))*r; float in2=line(sp/8.,.05)*step(12.,r);
          float pet=abs(r-(60.+16.*cos(a*8.))); float in3=line(pet,.09);
          float inl=max(max(in1,in2*.6),in3); col=mix(col,inlay*(.35+.5*fr),inl*fade*.6);
          // the edge of the lake, and the tide line as it closes in
          float e=min(hlf-max(abs(w.x),abs(w.z)),(hlf*cut-abs(w.x)-abs(w.z))*.7071);
          col=mix(col,base*.25,smoothstep(0.,-1.5,e)*.75);
          col+=lamp*(exp(-max(e,0.)*.55)*(.55+warn*.8)+line(e,.16)*2.2)*step(-.3,e);
          float f=1.-exp(-pow(dist*.0042,1.5)); col=mix(col,fogc,f);
          gl_FragColor=vec4(col,1.); }`.replace(",half_", ""),
    });
    this.mesh = new THREE.Mesh(new THREE.CircleGeometry(520, 64).rotateX(-Math.PI / 2), this.mat); this.mesh.renderOrder = -5;
  }
  resize(w: number, h: number) {
    this.target?.dispose(); this.target = null; this.mat.uniforms.has.value = 0;
    if (this.scale <= 0) return;
    this.target = new THREE.WebGLRenderTarget(Math.max(2, Math.round(w * this.scale)), Math.max(2, Math.round(h * this.scale)), { type: THREE.HalfFloatType });
    this.mat.uniforms.map.value = this.target.texture; this.mat.uniforms.has.value = 1;
  }
  /** Draws the world upside down into a texture, as seen from below the water. */
  mirror(gl: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    if (!this.target) return;
    cam.updateMatrixWorld();
    const p = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld), f = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld), u = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld);
    const e = this.eye; e.position.set(p.x, -p.y, p.z); e.up.set(-u.x, u.y, -u.z); e.up.set(u.x, -u.y, u.z).negate();
    e.lookAt(p.x + f.x, -(p.y + f.y), p.z + f.z);
    e.projectionMatrix.copy(cam.projectionMatrix); e.updateMatrixWorld(); e.matrixWorldInverse.copy(e.matrixWorld).invert();
    (this.mat.uniforms.mtx.value as THREE.Matrix4).copy(this.bias).multiply(e.projectionMatrix).multiply(e.matrixWorldInverse);
    this.mesh.visible = false; const old = gl.getRenderTarget(); gl.setRenderTarget(this.target); gl.clear(); gl.render(scene, e); gl.setRenderTarget(old); this.mesh.visible = true;
  }
  update(t: number, half: number, warn: number) { const u = this.mat.uniforms; u.t.value = t; u.hlf.value = half; u.warn.value = warn; }
  dispose() { this.target?.dispose(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
