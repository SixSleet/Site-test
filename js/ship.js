import { HEAD, COMMON, V, lerp } from './gl.js';
import { AIR } from './sky.js';

// A three-masted ship, built from its lines plan. x runs forward, y up, z to starboard, in metres from the waterline.
// Skins are triangles (x, y, z, what) + (u, v, -, -); spars and ropes are lines (from, radius), (to, radius).
// what: 0 hull, 1 sail, 2 deck and boats
const TURN = 0.72, N = [Math.cos(TURN), 0, Math.sin(TURN)], Y = [-Math.sin(TURN), 0, Math.cos(TURN)]; // the yards are braced round for a wind on the port side

export function ship() {
  const skin = [], rope = [], line = (a, b, r, q = r) => rope.push(...a, r, ...b, q);
  const patch = (f, n, m, what) => { for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => [a / n, b / m]); for (const [u, v] of c) skin.push(...f(u, v), what, u, v, 0, 0); } };
  // hull: half breadth along the length, hollow below, with a raised quarterdeck and forecastle
  const half = (x) => { const k = (x + 1.5) / 23.5; return 4.7 * Math.max(0, 1 - Math.abs(k) ** (k > 0 ? 3.0 : 5.5)) ** (k > 0 ? 0.62 : 0.5); };
  const rail = (x) => 4.0 + 1.5 * (x / 22) ** 2 + (x < -9.5 ? 1.25 : 0) + (x > 14.5 ? 0.75 : 0);
  for (const s of [1, -1]) patch((u, v) => { const x = lerp(-22, 21.6, u), top = rail(x), y = lerp(-2.6, top, v), w = Math.min(1, 0.34 + 0.76 * Math.sqrt(v)), rake = u > 0.8 ? (u - 0.8) * 5 * v * 1.9 : u < 0.06 ? (0.06 - u) * 16 * -v * 1.5 : 0; return [x + rake, y, s * half(x) * w]; }, 46, 9, 0);
  patch((u, v) => [-22.6 - 0.8 * v, lerp(0.8, rail(-22), v), lerp(-1, 1, u) * 2.6 * (0.7 + 0.3 * v)], 6, 4, 0);
  patch((u, v) => { const x = lerp(-21.5, 21, u); return [x, rail(x) - 0.9, lerp(-1, 1, v) * half(x) * 0.97]; }, 40, 2, 2);
  for (const [x, y, l, h] of [[-15, 5.2, 3.2, 1.9], [-5.6, 3.6, 2.6, 1.5], [6, 3.6, 3, 1.3]]) for (const s of [1, -1]) patch((u, v) => [x + (u - 0.5) * 2 * l, y + v * h, s * 1.5], 1, 1, 2);
  // bowsprit and jib boom
  line([19, 4.9, 0], [27.5, 7.9, 0], 0.36, 0.26); line([26, 7.4, 0], [35, 10.6, 0], 0.22, 0.10); line([27.5, 7.9, 0], [28, 3.8, 0], 0.09, 0.06); line([28, 3.8, 0], [35, 10.6, 0], 0.05); line([28, 3.8, 0], [21.5, 2.4, 0], 0.06);
  // masts: place, height of the four yards and their half lengths
  const M = [[11.5, 33.5, [[13.2, 9.0], [21.0, 7.2], [26.6, 5.2], [31.0, 3.7]], 5.8], [-1.2, 37.0, [[14.4, 9.8], [23.2, 7.9], [29.4, 5.7], [34.2, 4.1]], 5.6], [-13.0, 30.5, [[11.8, 7.0], [18.8, 5.7], [24.0, 4.2], [28.0, 3.0]], 8.0]];
  M.forEach(([x, top, yards, foot], k) => {
    const lean = 0.022, at = (y, side = 0) => [x - lean * y + Y[0] * side, y, Y[2] * side], tip = at(top);
    line([x, 1, 0], at(yards[0][0] + 1.6), 0.46, 0.36); line(at(yards[0][0] - 0.6), at(yards[1][0] + 2.6), 0.26, 0.20); line(at(yards[1][0] + 0.8), tip, 0.17, 0.05);
    yards.forEach(([y, h], i) => {
      const dy = 0.03 * h; line(at(y - dy, -h), at(y, 0), 0.08, 0.2); line(at(y, 0), at(y + dy, h), 0.2, 0.08); for (const s of [1, -1]) line(at(y + s * dy, s * h), at(y + h * 0.42), 0.022);
      if (k === 2 && !i) return; // the lowest yard of the mizzen carries no sail
      const [lo, hw] = i ? [yards[i - 1][0] + 0.55, yards[i - 1][1] * 0.95] : [foot, h * 0.98], hi = y - 0.25, H = hi - lo, belly = 0.30 * h + 0.05 * H;
      patch((u, v) => { const a = u * 2 - 1, w = lerp(hw, h * 0.95, v), p = V.add(at(lerp(lo, hi, v), a * w), V.mul(N, 0.35 + belly * (1 - a * a * 0.92) * Math.sin(Math.PI * (0.10 + 0.86 * (1 - v)) ** 0.85))); p[1] += (1 - v) ** 2 * (1 - a * a) * 0.13 * H + a * dy * v; return p; }, 10, 7, 1);
    });
    // shrouds, stays
    const hy = yards[0][0] + 1.2; for (const s of [1, -1]) { const b = half(x) * 0.98; for (let i = 0; i < 6; i++) line([x + 1.2 - i * 1.05, rail(x) - 0.2, s * (b + 0.35)], at(hy, 0), 0.045); for (let i = 1; i < 12; i++) { const f = i / 12.6, y = lerp(rail(x), hy, f), g = 1 - f, X0 = lerp(x + 1.2, at(hy)[0], f); line([X0, y, s * (b + 0.35) * g], [X0 - 5.25 * g, y, s * (b + 0.35) * g], 0.018); }
      line([x - 5.6, rail(x) - 0.2, s * (b + 0.3)], at(yards[1][0] + 2.2), 0.035); line([x - 6.8, rail(x) - 0.2, s * (b + 0.3)], tip, 0.03); }
    if (k) { const f = M[k - 1], g = f[0] - 0.4; line([g - 2.2, 4.6, 0], at(hy), 0.05); line([g - 0.022 * 14, f[2][0][0] + 1, 0], at(yards[1][0] + 2.2), 0.04); line([g - 0.4, f[2][1][0] + 2, 0], tip, 0.03); }
  });
  // headsails on their stays
  const F = [11.5, 0, 0], sail3 = (tack, head, clew, belly) => patch((u, v) => { const a = V.add(V.mul(tack, 1 - v), V.mul(head, v)), b = V.add(V.mul(clew, 1 - v), V.mul(head, v)), p = V.add(V.mul(a, 1 - u), V.mul(b, u)); p[2] += belly * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v + 0.12)); return p; }, 5, 8, 1);
  for (const [tx, ty, hy, cx, cy] of [[25.8, 7.4, 19.5, 15.6, 6.8], [30.0, 9.0, 25.2, 19.6, 8.0], [34.6, 10.5, 31.2, 24.2, 9.7]]) { const head = [F[0] - 0.022 * hy + 0.3, hy, 0]; line([tx, ty, 0], [F[0] - 0.022 * (hy + 1.6), hy + 1.6, 0], 0.04); const t = V.add(V.mul([tx, ty, 0], 0.97), V.mul(head, 0.03)), hd = V.add(V.mul([tx, ty, 0], 0.08), V.mul(head, 0.92)); sail3(t, hd, [cx, cy, 1.9], 0.9); line([cx, cy, 1.9], [13.5, 5.2, 3.6], 0.03); }
  // spanker behind the mizzen, with its gaff and boom, and a small flag above
  { const a = [-13.8, 7.4, 0], b = [-13.9, 15.6, 0], c = [-24.6, 8.3, 2.6], d = [-22.0, 19.6, 2.1]; line([-13.4, 7.0, 0], [-25.6, 8.0, 2.75], 0.2, 0.12); line([-13.6, 15.4, 0], [-22.6, 20.2, 2.2], 0.16, 0.08); line(d, [-14, 26, 0], 0.03); line(c, [-22, 5.4, 0], 0.03);
    patch((u, v) => { const p = V.add(V.mul(V.add(V.mul(a, 1 - v), V.mul(b, v)), 1 - u), V.mul(V.add(V.mul(c, 1 - v), V.mul(d, v)), u)); p[2] += 1.1 * Math.sin(Math.PI * u) * Math.sin(Math.PI * (0.15 + 0.75 * v)); return p; }, 7, 7, 1); }
  return { skin: new Float32Array(skin), rope: new Float32Array(rope) };
}

// How the ship looks from the side, for its mirror image: metres covered by the picture
export const SIL = [-30, -4, 72, 46];
export const MIRROR = `uniform sampler2D uSil; uniform vec3 uAt; uniform mat3 uRot;
vec4 ship(vec3 P,vec3 r,float a){ float den=dot(r,uRot[2]),s=dot(uAt-P,uRot[2])/den; if(den>-1e-3||s<0.)return vec4(0.); vec3 q=P+r*s-uAt; vec2 u=(vec2(dot(q,uRot[0]),q.y)-vec2(${SIL[0]}.,${SIL[1]}.))/vec2(${SIL[2]}.,${SIL[3]}.); if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)return vec4(0.); return textureLod(uSil,u,log2(max(s*a*float(textureSize(uSil,0).x)/${SIL[2]}.,1.))); }
`;

export class Ship {
  constructor(env) {
    this.env = env; const { skin, rope } = ship(), W = 256, tex = (d) => { const n = d.length / 4, H = Math.ceil(n / W), a = new Float32Array(W * H * 4); a.set(d); return env.texture(W, H, 'data32', { filter: 'nearest', data: a }); };
    this.skin = tex(skin); this.rope = tex(rope); this.n = skin.length / 8; this.m = rope.length / 8;
    const FETCH = `vec4 at(sampler2D t,int i){ int w=textureSize(t,0).x; return texelFetch(t,ivec2(i%w,i/w),0); }`;
    const LOOK = AIR + `uniform vec3 uSunC,uMoon,uMoonC,uCam; uniform float uLamp; vec3 far(vec3 c,vec3 V,float D){ vec3 hz=air(normalize(vec3(-V.x,.014,-V.z))); return mix(c,hz,1.-exp(-D*(.000085+.000000030*D))); }
      vec3 lit(vec3 n,vec3 al,float thin){ vec3 zen=air(vec3(0.,1.,0.)),side=air(normalize(vec3(n.x,.16,n.z))),back=air(normalize(vec3(-n.x,.16,-n.z))); float d=dot(n,uSun),m=dot(n,uMoon); return al*(uSunC*(max(d,0.)*.318+max(-d,0.)*thin)+uMoonC*(max(m,0.)*.4+max(-m,0.)*thin*1.4)+zen*(.30+.22*n.y)+side*.30+back*thin*1.6); }`;
    this.p = env.program(HEAD + COMMON + LOOK + `in vec3 vW,vL; in vec2 vT; flat in float vK; uniform sampler2D uNoise; out vec4 o;
      void main(){ vec3 V=uCam-vW; float D=length(V); V/=D; vec3 n=normalize(cross(dFdx(vW),dFdy(vW))); if(dot(n,V)<0.)n=-n; vec3 c,glow=vec3(0.); float px=fwidth(vL.x)+fwidth(vL.y); vec4 z=texture(uNoise,vL.xy*.021+vL.z*.03);
        if(vK>.5&&vK<1.5){ float e=min(min(vT.x,1.-vT.x),min(vT.y,1.-vT.y)),k=smoothstep(.035,.0,e)*.5+.16*smoothstep(.02,.0,abs(vT.y-.74))+.16*smoothstep(.02,.0,abs(vT.y-.86)); float sm=fwidth(vT.x)*14.; k+=.14*(1.-smoothstep(.3,1.2,sm))*smoothstep(.06,.0,abs(fract(vT.x*7.)-.5)); c=lit(n,vec3(.74,.67,.54)*(.80+.40*z.r)*(1.-k),.105); }
        else { float y=vL.y-1.5*pow(vL.x/22.,2.)-(vL.x<-9.5?.35:0.),band=smoothstep(1.75,1.75+px,y)*(1.-smoothstep(2.75,2.75+px,y)),u=vL.x/2.5,f=abs(fract(u)-.5)*2.5,port=(1.-smoothstep(.36,.36+px,f))*smoothstep(1.92,1.92+px,y)*(1.-smoothstep(2.58,2.58+px,y))*step(-20.,vL.x)*step(vL.x,16.5),low=1.-smoothstep(.15,.15+px,vL.y);
          vec3 al=mix(vec3(.022,.020,.020),vec3(.58,.47,.30),band); al=mix(al,vec3(.012),port); al=mix(al,vec3(.10,.050,.034),low); float win=0.;
          if(vL.x<-21.9){ vec2 q=vec2(vL.z*1.1,(vL.y-2.9)*1.1),g=abs(fract(q)-.5); win=(1.-smoothstep(.30,.36,max(g.x,g.y)))*step(abs(vL.z),2.2)*step(2.6,vL.y)*step(vL.y,4.6); al=mix(al,vec3(.02),win); }
          if(vK>1.5)al=vec3(.20,.13,.075)*(.8+.4*z.g); c=lit(n,al,0.); float F=pow(1.-max(dot(n,V),0.),5.); vec3 r=reflect(-V,n); r.y=abs(r.y)+.02; c+=air(normalize(r))*F*.35*(1.-band*.6);
          glow=vec3(1.,.46,.13)*uLamp*(win*1.4+port*step(.52,fract(sin(floor(u)*91.7)*437.5))*.75); }
        o=vec4(far(c,V,D)+glow,1.); }`, HEAD + `uniform sampler2D uGeo; uniform mat3 uRot,uView; uniform vec3 uAt,uCam; uniform vec2 uF; out vec3 vW,vL; out vec2 vT; flat out float vK; ${FETCH}
      void main(){ vec4 a=at(uGeo,gl_VertexID*2),b=at(uGeo,gl_VertexID*2+1); vL=a.xyz; vK=a.w; vT=b.xy; vW=uAt+uRot*a.xyz; vec3 e=(vW-uCam)*uView; gl_Position=vec4(e.xy/uF,e.z-2.,e.z); }`);
    // spars and ropes: never thinner than a pixel, only fainter
    this.q = env.program(HEAD + COMMON + LOOK + `in vec3 vW; in vec2 vX; flat in vec3 vS,vU; out vec4 o;
      void main(){ vec3 V=uCam-vW; float D=length(V); V/=D; float s=clamp(vX.x/max(vX.y,.01),-1.,1.),a=clamp(max(vX.y,.5)+.5-abs(vX.x),0.,1.)*min(vX.y/.5,1.); vec3 n=normalize(vS*s+vU*sqrt(max(1.-s*s,0.))); o=vec4(far(lit(n,vX.y>.9?vec3(.20,.125,.07):vec3(.055,.045,.04),0.),V,D)*a,a); }`, HEAD + `uniform sampler2D uGeo; uniform mat3 uRot,uView; uniform vec3 uAt,uCam; uniform vec2 uF,uR; out vec3 vW; out vec2 vX; flat out vec3 vS,vU; ${FETCH}
      void main(){ vec4 a=at(uGeo,gl_InstanceID*2),b=at(uGeo,gl_InstanceID*2+1); float t=float(gl_VertexID>>1),s=float(gl_VertexID&1)*2.-1.; vec3 A=uAt+uRot*a.xyz,B=uAt+uRot*b.xyz,p=(A-uCam)*uView,q=(B-uCam)*uView; vec2 u=p.xy/uF/p.z*uR*.5,v=q.xy/uF/q.z*uR*.5,d=normalize(v-u+1e-5); vW=mix(A,B,t); vec3 e=mix(p,q,t); float r=mix(a.w,b.w,t)/e.z/uF.y*uR.y*.5,w=max(r,.5)+1.;
        vec2 m=mix(u,v,t)+vec2(-d.y,d.x)*s*w+d*(t*2.-1.)*min(r,2.); vX=vec2(s*w,r); vU=normalize(uCam-vW); vS=normalize(cross(normalize(B-A),vU))*(dot(cross(normalize(B-A),vU)*uView,vec3(-d.y,d.x,0.))<0.?-1.:1.); gl_Position=vec4(m/uR*2.*e.z,e.z-2.05,e.z); }`);
    // the side view, once: r sail, g lit windows, a cover
    this.side = env.program(HEAD + `flat in float vK; in vec3 vL; out vec4 o; void main(){ float u=vL.x/2.5,y=vL.y-1.5*pow(vL.x/22.,2.)-(vL.x<-9.5?.35:0.); o=vec4(vK>.5&&vK<1.5?1.:0.,vK<.5&&((abs(fract(u)-.5)*2.5<.4&&y>1.9&&y<2.6&&fract(sin(floor(u)*91.7)*437.5)>.52)||vL.x<-21.5&&vL.y>2.6)?1.:0.,0.,1.); }`, HEAD + `uniform sampler2D uGeo; uniform float uLine; flat out float vK; out vec3 vL; ${FETCH}
      void main(){ vec4 a; if(uLine>.5){ a=at(uGeo,gl_InstanceID*2); vec4 b=at(uGeo,gl_InstanceID*2+1); float t=float(gl_VertexID>>1),s=float(gl_VertexID&1)*2.-1.; vec2 d=normalize(b.xy-a.xy+1e-4); vec4 m=mix(a,b,t); a=vec4(m.xy+vec2(-d.y,d.x)*s*max(m.w,.07),m.z,3.); } else a=at(uGeo,gl_VertexID*2); vL=a.xyz; vK=a.w; gl_Position=vec4((a.xy-vec2(${SIL[0]}.,${SIL[1]}.))/vec2(${SIL[2]}.,${SIL[3]}.)*2.-1.,0.,1.); }`);
    this.sil = env.target(512, 256, 'rgba8', { mip: true });
  }
  start() { const { env } = this, gl = env.gl; env.bind(this.sil); this.side.use({ uGeo: this.skin, uLine: 0 }); gl.drawArrays(gl.TRIANGLES, 0, this.n); this.side.use({ uGeo: this.rope, uLine: 1 }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.m); gl.bindTexture(gl.TEXTURE_2D, this.sil.tex); gl.generateMipmap(gl.TEXTURE_2D); }
  // needs a depth buffer on the bound target
  draw(S, w, h) {
    const { env } = this, gl = env.gl; gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); this.p.use({ ...S, uGeo: this.skin }); gl.drawArrays(gl.TRIANGLES, 0, this.n);
    gl.depthMask(false); env.blend('over'); this.q.use({ ...S, uGeo: this.rope, uR: [w, h] }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.m); env.blend(null); gl.depthMask(true); gl.disable(gl.DEPTH_TEST);
  }
}
