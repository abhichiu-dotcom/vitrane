/** The arena floor: worn stone paving with standing water, real shadows, and reflections that blur with roughness. */
import * as THREE from "three";
import type { Arena } from "../../shared/arenas.ts";
import { assets } from "./assets.ts";
import { airGLSL, world } from "./surface.ts";

export class Floor {
  mesh: THREE.Mesh; private mat: THREE.MeshStandardMaterial; private target: THREE.WebGLRenderTarget | null = null; private eye = new THREE.PerspectiveCamera();
  private u = { mir: { value: null as THREE.Texture | null }, has: { value: 0 }, tF: { value: assets.tex.floor }, tC: { value: assets.tex.floor_c }, hlf: { value: 120 }, safe: { value: 120 }, cut: { value: 1.5 }, warn: { value: 0 }, wet: { value: 0.5 }, tone: { value: new THREE.Color() }, blk: { value: Array.from({ length: 16 }, () => new THREE.Vector4(1e5, 1e5, 1, 1)) }, inv: { value: new THREE.Vector2(1, 1) } };
  constructor(a: Arena, public scale: number) {
    this.u.hlf.value = this.u.safe.value = a.half; this.u.cut.value = a.cut; this.u.wet.value = a.sky.wet; this.u.tone.value.set(a.sky.floor); a.blocks.slice(0, 16).forEach((b, i) => this.u.blk.value[i].set(b.x, b.z, b.w / 2, b.d / 2));
    const m = this.mat = new THREE.MeshStandardMaterial({ color: "#ffffff", metalness: 0, roughness: 0.5, envMapIntensity: 1 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u, world);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n varying vec3 vWp;").replace("#include <begin_vertex>", "#include <begin_vertex>\n vWp=(modelMatrix*vec4(position,1.)).xyz;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
        varying vec3 vWp; ${airGLSL}
        uniform sampler2D mir,tF,tC; uniform float has,hlf,safe,cut,warn,wet; uniform vec3 tone; uniform vec4 blk[16]; uniform vec2 inv; float puddle,contact,edge; vec3 fN,fC; float fR,fM;
        float line(float d,float w){ float a=fwidth(d); return smoothstep(w+a,w-a,abs(d)); }`)
        .replace("#include <map_fragment>", `
          vec2 p=vWp.xz; float far=length(cameraPosition-vWp); 
          vec3 a=texture2D(tF,p/15.6).rgb, c=texture2D(tC,p/15.6).rgb, big=texture2D(tC,p/83.+.37).rgb, mid=texture2D(tC,p/31.7+.11).rgb;
          puddle=smoothstep(.86-wet*.62,.98-wet*.42,big.g*.62+mid.g*.30+c.g*.12-(1.-c.b)*.03);
          fN=vec3(a.rg*2.-1.,0.); fR=a.b; fC=tone*(.45+c.r*1.05)*(.78+big.r*.42); fM=0.;
          // recessed steel channels: two rings and eight spokes, bolted flush with the stone
          float r=length(p), an=atan(p.x,p.y); float rg=min(abs(r-hlf*.34),abs(r-hlf*.72)); float sp=abs(sin(an*4.))*r/4.; if(r<hlf*.34) sp=9.; float ch=min(rg,sp); float st=line(ch,.21); float lip=line(ch-.26,.035); float jn=line(abs(fract((rg<sp?an*r:r)/2.4)-.5)-.5,.006);
          fC=mix(fC,vec3(.20,.195,.19)*(.6+a.b*.6),st); fM=max(fM,st*.95); fR=mix(fR,.26+a.b*.28,st); fN*=1.-st*.75; fC*=1.-lip*.85-jn*st*.8;
          // faded paint at the starting grid and the edge of the safe zone
          float e=min(hlf-max(abs(p.x),abs(p.y)),(hlf*cut-abs(p.x)-abs(p.y))*.7071); edge=min(safe-max(abs(p.x),abs(p.y)),(safe*cut-abs(p.x)-abs(p.y))*.7071);
          float band=smoothstep(.02,.0,abs(e-2.6)-1.1); float dg=step(.5,fract((p.x+p.y)/2.2)); float worn=smoothstep(.35,.6,c.r+a.b*.35-big.g*.2); fC=mix(fC,vec3(.30,.27,.22)*(dg*.92+.08),band*worn*.55); 
          fC*=1.-puddle*.62; fR=mix(fR,.035+c.g*.01,puddle); fN*=1.-puddle*.94;
          float rip=puddle*.012; fN.xy+=rip*vec2(sin(p.x*3.1+time*1.3+p.y*1.7),cos(p.y*2.7-time*1.1+p.x*2.3));
          contact=1.; for(int i=0;i<16;i++){ vec4 b=blk[i]; vec2 q=max(abs(p-b.xy)-b.zw,0.); contact*=mix(1.,.28,exp(-length(q)*.75)); } contact*=mix(.35,1.,smoothstep(-1.,5.,e));
          fC*=smoothstep(-1.,-.2,e)*.75+.25; diffuseColor.rgb=fC;`)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor=clamp(fR,.03,1.);").replace("#include <metalnessmap_fragment>", "float metalnessFactor=fM;")
        .replace("#include <normal_fragment_maps>", "{ float fd=1.-smoothstep(18.,110.,far)*.82; vec3 wN=normalize(vec3(fN.x*fd,1.,-fN.y*fd)); normal=normalize((viewMatrix*vec4(wN,0.)).xyz); }")
        .replace("#include <emissivemap_fragment>", `vec3 wn=inverseTransformDirection(normal,viewMatrix); vec3 g0=glowAt(vWp,vec3(0.)); vec3 g1=textureLod(glowMap,(p+wn.xz*5.)*glowK+.5,0.).rgb; vec3 gl=mix(g0,g1,.6); 
          totalEmissiveRadiance+=fC*gl*1.5*contact*(1.-fM*.7); totalEmissiveRadiance+=fC*lampC*2.2*exp(-max(e,0.)*.16)*step(-.5,e);
          // the closing edge: a curtain of light sweeps the floor ahead of it
          float on=step(safe,hlf-.05); vec3 dang=vec3(1.,.30,.12); float sw=exp(-max(edge,0.)*.22)*step(0.,edge); totalEmissiveRadiance+=on*dang*(fC*sw*5.+line(edge,.10)*2.4); float dead=on*smoothstep(0.,-.4,edge); totalEmissiveRadiance+=dead*dang*fC*.55*(1.+.6*sin(edge*2.4+time*4.));`)
        .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
          { vec2 uv=gl_FragCoord.xy*inv; vec3 V=geometryViewDir; vec2 off=vec2(wn.x,wn.z)*.055/(1.+far*.02); vec3 R=vec3(0.);
            if(has>.5){ uv.y=1.-uv.y; { vec3 vN=normalize((viewMatrix*vec4(off.x,0.,off.y,0.)).xyz+1e-6)*length(off); uv+=vec2(vN.x,-vN.y-vN.z*.6); } float ro=roughnessFactor; float lod=clamp(ro*7.2-.12,0.,6.); float st=ro*ro*.16+.0012; 
              vec3 q=vec3(0.); float w=0.; for(int i=-3;i<=3;i++){ float f=float(i)/3.; float k=exp(-f*f*2.); q+=min(textureLod(mir,uv+vec2(f*st*.18,f*st),lod).rgb,vec3(9.))*k; w+=k; } R=q/w; }
            else { vec3 rd=inverseTransformDirection(reflect(-V,normal),viewMatrix); R=skyAt(rd,roughnessFactor*6.)+textureLod(glowMap,(p+rd.xz*2.5)*glowK+.5,0.).rgb*.5; }
            radiance=R; }`)
        .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse*=contact; reflectedLight.indirectSpecular*=mix(contact,1.,.35);")
        .replace("#include <fog_fragment>", "vec3 fin=gl_FragColor.rgb; if(!(fin.r>=0.&&fin.g>=0.&&fin.b>=0.&&fin.r+fin.g+fin.b<1e5)) fin=vec3(0.); fin*=min(1.,5./max(max(fin.r,fin.g),max(fin.b,1.))); gl_FragColor.rgb=air(fin,vWp,cameraPosition);");
    };
    this.mesh = new THREE.Mesh(new THREE.CircleGeometry(620, 48).rotateX(-Math.PI / 2), m); this.mesh.receiveShadow = true; this.mesh.renderOrder = -5;
  }
  resize(w: number, h: number) {
    this.target?.dispose(); this.target = null; this.u.has.value = 0; this.u.inv.value.set(1 / w, 1 / h); if (this.scale <= 0) return;
    this.target = new THREE.WebGLRenderTarget(Math.max(4, Math.round(w * this.scale)), Math.max(4, Math.round(h * this.scale)), { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.u.mir.value = this.target.texture; this.u.has.value = 1;
  }
  /** Renders the arena as seen from under the floor. The picture lines up with the screen, so no extra matrix is needed. */
  mirror(gl: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, hide: THREE.Object3D[]) {
    if (!this.target) return; const e = this.eye; cam.updateMatrixWorld();
    const flip = new THREE.Matrix4().makeScale(1, -1, 1); e.matrixAutoUpdate = false; e.matrixWorld.copy(flip).multiply(cam.matrixWorld).multiply(new THREE.Matrix4().makeScale(1, -1, 1)); e.matrixWorldInverse.copy(e.matrixWorld).invert(); e.matrixWorldAutoUpdate = false;
    // flipping twice keeps triangles facing the right way; the image comes out upside down, which the projection undoes
    e.projectionMatrix.copy(cam.projectionMatrix); e.projectionMatrix.elements[9] *= -1; e.projectionMatrixInverse.copy(e.projectionMatrix).invert(); e.near = cam.near; e.far = cam.far;
    this.mesh.visible = false; const vis = hide.map((o) => o.visible); hide.forEach((o) => (o.visible = false)); const old = gl.getRenderTarget(), sh = gl.shadowMap.autoUpdate; gl.shadowMap.autoUpdate = false; gl.setRenderTarget(this.target); gl.clear(); gl.render(scene, e); gl.setRenderTarget(old); gl.shadowMap.autoUpdate = sh; hide.forEach((o, i) => (o.visible = vis[i])); this.mesh.visible = true;
  }
  update(safe: number, warn: number) { this.u.safe.value = safe; this.u.warn.value = warn; }
  dispose() { this.target?.dispose(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
