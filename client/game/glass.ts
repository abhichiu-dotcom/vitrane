/**
 * Every wall in the arena, drawn in two calls: the glass itself, and the light it throws on the lake.
 * Each wall is one instance: two ends, the rider who made it, and how far along their trail it is.
 * Glass near the bike is molten. It cools and sets as the bike rides away.
 */
import * as THREE from "three";
import { noise } from "./sky.ts";

export const WALL = { height: 2.35, width: 0.2, max: 5000, riders: 24 };

export class Glass {
  group = new THREE.Group();
  private a = new THREE.InstancedBufferAttribute(new Float32Array(WALL.max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private b = new THREE.InstancedBufferAttribute(new Float32Array(WALL.max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private n = 0; private geos: THREE.InstancedBufferGeometry[] = [];
  uniforms = {
    t: { value: 0 }, fogc: { value: new THREE.Color() },
    /** per rider: rgb, style */ tint: { value: Array.from({ length: WALL.riders }, () => new THREE.Vector4()) },
    /** per rider: trail length so far, seconds since they crashed (negative while riding) */ life: { value: Array.from({ length: WALL.riders }, () => new THREE.Vector4(0, -1, 0, 0)) },
  };
  constructor() {
    const head = `attribute vec4 a,b; uniform float t; uniform vec4 tint[${WALL.riders}]; uniform vec4 life[${WALL.riders}]; varying vec2 p; varying vec3 c,w; varying float hot,style,dead,cool; `;
    const body = `int i=int(b.x+.5); vec2 e0=a.xy,e1=a.zw; vec2 dir=e1-e0; float len=max(length(dir),.0001); dir/=len; float along=mix(b.y,b.y+len,position.z);
      float back=life[i].x-along; cool=back; hot=exp(-max(back-2.,0.)*.13); style=tint[i].w; dead=life[i].y; c=tint[i].rgb;`;
    const box = this.geo(new THREE.BoxGeometry(1, 1, 1, 1, 5, 1).translate(0, 0.5, 0.5));
    const wall = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.uniforms, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: head + `varying vec3 nn; void main(){ ${body}
        float grow=smoothstep(2.4,7.5,back); float h=${WALL.height.toFixed(2)}*mix(.16,1.,grow); if(dead>0.) h*=1.-smoothstep(.15,.75,dead);
        float ends=.5; vec2 at=e0+dir*(position.z*(len+ends*.4)-ends*.2)+vec2(dir.y,-dir.x)*position.x*${WALL.width.toFixed(2)}*mix(1.9,1.,grow);
        w=vec3(at.x,position.y*h,at.y); p=vec2(along,position.y); nn=vec3(dir.y,0.,-dir.x)*normal.x+vec3(dir.x,0.,dir.y)*normal.z+vec3(0.,normal.y,0.); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
      fragmentShader: `uniform float t; uniform vec3 fogc; varying vec2 p; varying vec3 c,w,nn; varying float hot,style,dead,cool; ${noise}
        void main(){
          if(cool<2.4) discard; float n=vn(vec2(p.x*.7,p.y*3.)); if(dead>0.&&n+p.y*.25<dead*1.7) discard;
          vec3 v=normalize(cameraPosition-w); float dist=distance(cameraPosition,w); float f=clamp(1.-abs(dot(v,normalize(nn))),.0001,1.);
          vec2 q=vec2(p.x*.5,p.y*1.15); float pane=1.,lead=0.; vec3 tone=c;
          if(style>.5&&style<1.5){ // leaded: slanted pieces with dark joints
            vec2 g=vec2(p.x*.42+floor(p.y*2.)*.5,p.y*2.); vec2 id=floor(g),fr=fract(g); float sl=fr.x+(fr.y-.5)*(h2(id)-.5)*.9; float k=h2(id+floor(sl)*3.1); pane=.55+k*.95; tone=mix(c,c.gbr,.16*step(.7,k)); lead=smoothstep(.045,.015,min(abs(sl),abs(1.-sl)))+smoothstep(.05,.015,min(fr.y,1.-fr.y)); lead=min(lead,1.); }
          else if(style<2.5&&style>1.5) pane=.55+.7*pow(.5+.5*sin(p.x*13.),2.);
          float rim=smoothstep(.9,.985,p.y), foot=smoothstep(.1,0.,p.y), body=.2+.3*pow(p.y,2.)+.25*vn(q*3.+n);
          vec3 molten=mix(c*1.1,vec3(1.,.72,.38),.5);
          vec3 col=tone*body*pane*(1.-lead*.85)*.8;
          col+=tone*pow(f,3.)*.55;                       // brighter at a glance, like real glass
          col+=mix(c,vec3(1.,.95,.88),.35)*rim*1.1+c*foot*.7;
          col+=molten*hot*(.12+.62*pow(vn(vec2(p.x*1.6-t*6.,p.y*4.+t*2.)),2.));
          if(style>2.5){ float ve=vn(vec2(p.x*.9,p.y*2.4)+vn(q*4.)*1.6); col+=mix(c,vec3(1.,.8,.5),.5)*smoothstep(.06,.0,abs(ve-.5))*(1.1+.5*sin(t*3.+p.x)); }
          if(dead>0.) col+=vec3(1.,.9,.8)*exp(-dead*9.)*.45;
          float al=clamp(.34+.28*rim+.35*hot+.25*lead+pow(f,3.)*.2,0.,.93);
          float fog=1.-exp(-pow(dist*.0036,1.5)); col=mix(col,fogc*.6*al,fog); 
          gl_FragColor=vec4(col,al); }`,
    });
    const quad = this.geo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5));
    const pool = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.uniforms, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: head + `varying float x; void main(){ ${body} float wd=4.5+3.*hot; vec2 at=e0+dir*(position.z*(len+3.)-1.5)+vec2(dir.y,-dir.x)*position.x*wd*2.; x=position.x*2.; p=vec2(position.z*(len+3.)-1.5,len); w=vec3(at.x,.03,at.y); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
      fragmentShader: `varying vec2 p; varying vec3 c,w; varying float hot,style,dead,x,cool; void main(){ float e=max(max(-p.x,p.x-p.y),0.)/1.5; float g=pow(max(1.-length(vec2(x,e)),0.),2.4); if(dead>0.) g*=max(0.,1.-dead*1.6); float fog=exp(-distance(cameraPosition,w)*.008); gl_FragColor=vec4(mix(c,vec3(1.,.7,.4),hot*.5)*g*(.075+hot*.06)*fog,1.); }`,
    });
    const m1 = new THREE.Mesh(quad, pool), m2 = new THREE.Mesh(box, wall); m1.frustumCulled = m2.frustumCulled = false; m1.renderOrder = 1; m2.renderOrder = 2; m1.name = "pool";
    this.group.add(m1, m2);
  }
  private geo(base: THREE.BufferGeometry) { const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.attributes.position = base.attributes.position; g.attributes.normal = base.attributes.normal; g.setAttribute("a", this.a); g.setAttribute("b", this.b); g.instanceCount = 0; this.geos.push(g); return g; }
  begin() { this.n = 0; }
  add(slot: number, x1: number, z1: number, x2: number, z2: number, along: number) {
    if (this.n >= WALL.max) return;
    const i = this.n++ * 4, a = this.a.array, b = this.b.array;
    a[i] = x1; a[i + 1] = z1; a[i + 2] = x2; a[i + 3] = z2; b[i] = slot; b[i + 1] = along;
  }
  end() { for (const at of [this.a, this.b]) { at.clearUpdateRanges(); at.addUpdateRange(0, this.n * 4); at.needsUpdate = true; } for (const g of this.geos) g.instanceCount = this.n; }
  get count() { return this.n; }
  dispose() { this.geos.forEach((g) => g.dispose()); this.group.children.forEach((m) => ((m as THREE.Mesh).material as THREE.Material).dispose()); }
}
