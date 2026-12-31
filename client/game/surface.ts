/**
 * One physically based material for every solid thing. Each vertex says which substance it is made of
 * (paint, carbon, stone…), how sheltered it is from light, and how worn its edge is.
 */
import * as THREE from "three";
import { assets } from "./assets.ts";

/** Shared by everything that needs to know about the arena's light. */
export const world = {
  glowMap: { value: null as THREE.Texture | null }, glowK: { value: 1 / 280 }, haze: { value: null as THREE.Texture | null }, hazeGain: { value: 1 }, lampC: { value: new THREE.Color("#ffb46a") }, fogD: { value: 0.0024 }, time: { value: 0 },
};
/** The sky image is stored as (light / 4) ^ (1 / 2.4) and covers the view from a little below the horizon upward. */
export const SKY = { max: 4, gamma: 2.4, low: 0.47 };
export const airGLSL = /* glsl */ `
uniform sampler2D glowMap, haze; uniform float glowK, hazeGain, fogD, time; uniform vec3 lampC;
vec3 skyAt(vec3 d, float lod){ float u=.5+(3.14159265-atan(d.x,d.z))/6.2831853; float el=asin(clamp(d.y,-1.,1.))/3.14159265+.5; float v=clamp((el-${SKY.low.toFixed(2)})/${(1 - SKY.low).toFixed(2)},.004,.996); return pow(textureLod(haze,vec2(u,1.-v),lod).rgb,vec3(${SKY.gamma.toFixed(1)}))*${SKY.max.toFixed(1)}*hazeGain; }
vec3 glowAt(vec3 p, vec3 n){ vec2 q=(p.xz+n.xz*1.1)*glowK+.5; return textureLod(glowMap,q,0.).rgb*exp(-max(p.y-.9,0.)*.42)*(1.-.35*max(n.y,0.)*step(.4,p.y)); }
vec3 air(vec3 c, vec3 p, vec3 eye){ vec3 d=p-eye; float l=length(d); d/=l; float h=exp(-max(p.y,0.)*.012); float f=1.-exp(-pow(l*fogD,1.35)*(.35+.65*h)); vec3 far=skyAt(normalize(vec3(d.x,max(d.y,.0)*.6+.035,d.z)),4.5); return mix(c,far,clamp(f,0.,.96)); }`;

type Sub = [color: string | "tint", metal: number, rough: number, coat: number, detail: number, scale: number]; // detail: 0 none, 1 metal, 2 carbon, 3 fabric, 4 stone
const bikeKit: Sub[] = [["tint", 0.55, 0.30, 1, 1, 1.6], ["#0c0d10", 0.1, 0.42, 1, 2, 3.2], ["#33343a", 1, 0.40, 0, 1, 2.2], ["#9a958e", 1, 0.24, 0, 1, 3], ["#0a0a0b", 0, 0.78, 0, 4, 3], ["glow", 0, 0.5, 0, 0, 1], ["core", 0, 0.5, 0, 0, 1], ["#050608", 0, 0.06, 1, 0, 1], ["#17171c", 0, 0.68, 0, 3, 2.6], ["#26272d", 0.75, 0.36, 0.25, 1, 2.4], ["#030304", 0, 0.9, 0, 0, 1], ["#3a3836", 0, 0.7, 0, 4, 1], ["lamp", 0, 0.5, 0, 0, 1]];
const arenaKit: Sub[] = bikeKit.map((s, i) => (i === 2 ? ["#2a2c31", 0.9, 0.46, 0, 1, 0.9] : i === 3 ? ["#77736c", 1, 0.34, 0, 1, 1] : i === 7 ? ["#07090c", 0.2, 0.07, 0, 0, 1] : i === 9 ? ["#3a3c43", 0.7, 0.42, 0, 1, 0.8] : i === 11 ? ["#4b4845", 0, 0.62, 0, 4, 0.55] : s) as Sub);

export type SurfaceUniforms = { tint: { value: THREE.Color }; /** color of the lights */ lit: { value: THREE.Color }; paint: { value: number }; heat: { value: number }; boost: { value: number }; glowMode: { value: number }; hot: { value: number }; ward: { value: number } };
export function surface(kind: "bike" | "arena", opts: { tint?: THREE.Color; lit?: THREE.Color; paint?: number; glow?: number; instanced?: boolean } = {}) {
  const kit = kind === "bike" ? bikeKit : arenaKit, own: SurfaceUniforms = { tint: { value: opts.tint ?? new THREE.Color("#ffffff") }, lit: { value: opts.lit ?? opts.tint ?? new THREE.Color("#ffffff") }, paint: { value: opts.paint ?? 0 }, heat: { value: 0.6 }, boost: { value: 0 }, glowMode: { value: opts.glow ?? 0 }, hot: { value: 0 }, ward: { value: 0 } };
  const m = new THREE.MeshPhysicalMaterial({ color: "#ffffff", metalness: 1, roughness: 1, clearcoat: kind === "bike" ? 1 : 0, clearcoatRoughness: 0.07, envMapIntensity: kind === "bike" ? 1.6 : 1.15 });
  const lin = (h: string) => new THREE.Color(h === "tint" || h === "glow" || h === "core" || h === "lamp" ? "#ffffff" : h);
  const uniforms: Record<string, { value: unknown }> = { ...own, ...world, base: { value: kit.map((s) => lin(s[0])) }, prop: { value: kit.map((s) => new THREE.Vector4(s[1], s[2], s[3], s[5])) }, det: { value: kit.map((s) => s[4]) }, tMetal: { value: assets.tex.metal }, tCarbon: { value: assets.tex.carbon }, tSuit: { value: assets.tex.suit }, tStone: { value: assets.tex.stone }, };
  m.userData = { own, uniforms };
  m.customProgramCacheKey = () => kind;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>
      attribute vec4 color; varying vec4 vC; varying vec3 vWp; varying vec2 vU; varying vec3 vWn; `)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
      `)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
      
      vC=color; vU=uv; vec4 wq=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        wq=instanceMatrix*wq;
      #endif
      vWp=(modelMatrix*wq).xyz;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying vec4 vC; varying vec3 vWp; varying vec2 vU;  ${airGLSL}
      uniform vec3 base[13]; uniform vec4 prop[13]; uniform float det[13]; uniform sampler2D tMetal,tCarbon,tSuit,tStone; uniform vec3 tint,lit; uniform float paint; uniform float heat,boost,glowMode,hot,ward; vec4 mp; vec3 dt; int mi;`)
      .replace("#include <color_fragment>", `mi=int(floor(vC.g*16.)); mi=clamp(mi,0,12); mp=prop[mi]; vec3 bc=base[mi]; float dk=det[mi]; vec2 du=vU*mp.w*${kind === "bike" ? "1.0" : "1.6"};
        dt=vec3(.5,.5,.5); if(dk>3.5) dt=texture2D(tStone,du).rgb; else if(dk>2.5) dt=texture2D(tSuit,du).rgb; else if(dk>1.5) dt=texture2D(tCarbon,du).rgb; else if(dk>.5) dt=texture2D(tMetal,du).rgb;
        ${kind === "bike" ? "if(mi==5||mi==6||mi==12) bc=vec3(.015); if(mi==0){ float lum=dot(tint,vec3(.3,.6,.1)); bc=mix(vec3(.016,.017,.021),tint*.40,.55); float gz=1.-abs(dot(normalize(vNormal),normalize(vViewPosition))); if(paint>3.5){ bc=mix(vec3(.66,.67,.69),tint*.8,.30); mp=vec4(1.,.10,.35,mp.w); } else if(paint>2.5){ bc=vec3(.004,.0045,.006); mp=vec4(.1,.16,1.,mp.w); } else if(paint>1.5){ bc=mix(tint*.46,mix(tint.gbr,tint.brg,.35)*.50+.02,smoothstep(.12,.78,gz)); mp=vec4(.8,.22,1.,mp.w); } else if(paint>.5){ bc=mix(vec3(.02),tint*.36,.86); mp=vec4(.15,.62,.04,mp.w); } }" : ""}
        float wear=smoothstep(.12,.5,vC.b)*smoothstep(.42,.62,dt.b+vC.b*.35); if(mi==5||mi==6||mi==12||mi==4||mi==8) wear=0.;
        if(dk>1.5&&dk<2.5) bc*=.55+dt.b*1.5; if(dk>3.5) bc*=.62+dt.b*.75;
        ${kind === "arena" ? "float grime=smoothstep(.62,.40,dt.b)*.35+smoothstep(2.6,.0,vWp.y)*.25; bc*=1.-grime;" : ""}
        diffuseColor.rgb=mix(bc,${kind === "bike" ? "vec3(.34,.33,.32)" : "vec3(.20,.19,.18)"},wear*${kind === "bike" ? ".55" : ".5"});`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor=clamp(mp.y+(dt.b-.5)*(mi==0?.12:dk>1.5&&dk<2.5?.15:.55)-wear*.08,.04,1.);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor=max(mp.x,wear*.9);")
      .replace("#include <normal_fragment_maps>", `if(dk>.5){ vec3 dn=vec3(dt.rg*2.-1.,0.)*(dk>2.5&&dk<3.5?.9:mi==0?.06:dk<1.5?.5:1.); vec3 q0=dFdx(-vViewPosition),q1=dFdy(-vViewPosition); vec2 s0=dFdx(vU),s1=dFdy(vU); vec3 T=q0*s1.y-q1*s0.y,B=q1*s0.x-q0*s1.x; float iv=max(dot(T,T),dot(B,B)); if(iv>1e-18&&iv<1e18){ iv=inversesqrt(iv); float fade=1.-smoothstep(12.,60.,length(vViewPosition))*.8; normal=normalize(normal+(T*dn.x+B*dn.y)*iv*fade*sign(s0.x*s1.y-s0.y*s1.x)); } }`)
      .replace("#include <emissivemap_fragment>", `vec3 wn=inverseTransformDirection(normal,viewMatrix); float ao=vC.r; vec3 em=vec3(0.);
        if(mi==5){ float p=1.; if(glowMode>1.5) p=.4+1.7*pow(.5+.5*sin(vWp.x*0.+vU.x*3.+time*9.),6.); else if(glowMode>.5) p=.65+.55*sin(time*2.4); if(glowMode>2.5){ float hb=fract(time*.85); p=.45+1.5*(exp(-pow((hb-.12)/.05,2.))+.65*exp(-pow((hb-.32)/.07,2.))); } em=mix(lit*lit*.35+lit*.65,vec3(1.,.97,.93),.05)*(1.65+boost*1.5+hot*4.)*p; }
        else if(mi==6){ float fl=.75+.25*sin(time*11.+vU.x*40.)*sin(time*7.3+vU.y*23.); em=mix(lit,vec3(1.,.9,.75),.25+heat*.4)*(.35+heat*2.4+boost*1.6+hot*4.)*fl; }
        if(mi==0&&paint>2.5&&paint<3.5) em+=lit*smoothstep(.22,.62,vC.b)*(.55+boost*.8);
        if(mi==12) em=lampC*${kind === "arena" ? "2.6" : "2."};
        vec3 gl=glowAt(vWp,wn); ${kind === "arena" ? "gl+=lampC*vC.a*vC.a*2.6;" : ""} em+=diffuseColor.rgb*(1.-metalnessFactor*.72)*gl*(.35+.65*ao);
        
        em+=mix(lit,vec3(1.),.55)*ward*(pow(1.-abs(dot(normal,normalize(vViewPosition))),2.2)*1.5+.05+.55*exp(-pow((fract(vWp.y*.55-time*.9)-.5)/.05,2.))); totalEmissiveRadiance+=em;`)
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n #ifdef USE_CLEARCOAT\n material.clearcoat*=mp.z*(1.-wear);\n #endif\n")
      .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
        { vec3 rd=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix); vec2 q=(vWp.xz+rd.xz*(1.2+vWp.y*1.5))*glowK+.5; vec3 rg=textureLod(glowMap,q,0.).rgb*smoothstep(.55,-.35,rd.y)*exp(-vWp.y*.12); radiance+=rg*(.55-.3*roughnessFactor);
        #ifdef USE_CLEARCOAT
          clearcoatRadiance+=rg*.6;
        #endif
        }`)
      .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse*=ao; reflectedLight.indirectSpecular*=mix(ao*ao,1.,.15); reflectedLight.directDiffuse*=.4+.6*ao; reflectedLight.directSpecular*=smoothstep(0.,.5,ao);\n #ifdef USE_CLEARCOAT\n clearcoatSpecularIndirect*=mix(ao*ao,1.,.2);\n #endif\n")
      .replace("#include <fog_fragment>", "vec3 fin=gl_FragColor.rgb; if(!(fin.r>=0.&&fin.g>=0.&&fin.b>=0.&&fin.r+fin.g+fin.b<1e5)) fin=diffuseColor.rgb*.05; fin*=min(1.,22./max(max(fin.r,fin.g),max(fin.b,1.))); gl_FragColor.rgb=air(fin,vWp,cameraPosition);");
  };
  return m;
}
