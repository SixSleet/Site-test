import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';

// Jellyfish are pure functions of (angle, distance from crown, time): a muscle
// wave runs down the bell, and everything below trails behind it.
const M = 12;
const BODY = `
uniform vec4 uJ[${M}],uK[${M}],uAx[${M}],uLag[${M}]; uniform vec3 uCam; uniform mat3 uView; uniform vec2 uF; uniform float uT;
// uJ: position, size. uK: phase, hue, flash age, seed. uAx: up axis. uLag: drag behind
float squeeze(float ph,float u){ float s=.5+.5*sin(ph-u*1.25); return s*s*(3.-2.*s); }
vec3 bell(float u,float a,float ph,float sd){ float c=squeeze(ph,u); float th=u*1.92; float r=sin(min(th,1.72))*(1.+.10*max(th-1.5,0.))*(1.02-.40*c*u*u); float y=cos(th)*(.74+.16*c)+.05*c; 
  float sc=smoothstep(.72,1.,u); r+=sc*.026*cos(a*16.); y-=sc*(.055*cos(a*16.)+.03*sin(a*3.+uT*.7+sd)); r*=1.+.018*sin(a*5.+uT*.5+sd)*u; return vec3(r*cos(a),y,r*sin(a)); }
void frameOf(vec3 up,out vec3 x,out vec3 z){ x=normalize(cross(up,vec3(.13,.05,.99))); z=cross(x,up); }
vec3 hue(float h){ vec3 a=vec3(.10,.55,1.25),b=vec3(1.05,.22,.85),c=vec3(1.25,.50,.16),d=vec3(.12,1.0,.80); h=fract(h)*4.; return h<1.?mix(a,b,smoothstep(.3,.7,h)):h<2.?mix(b,c,smoothstep(.3,.7,h-1.)):h<3.?mix(c,d,smoothstep(.3,.7,h-2.)):mix(d,a,smoothstep(.3,.7,h-3.)); }
float haze(float z){ return exp(-max(z-2.,0.)*.115); }
`;
const BELL = (nu, nv) => HEAD + COMMON + BODY + `out vec3 vN,vV; out vec4 vU; flat out vec4 vK; out float vZ; flat out float vIn;
void main(){ int j=gl_InstanceID/2; vIn=float(gl_InstanceID%2); int q=gl_VertexID; int row=q/${(nv + 1) * 2 + 2}; int c=clamp(q%${(nv + 1) * 2 + 2},0,${(nv + 1) * 2 - 1}); if(q%${(nv + 1) * 2 + 2}>${(nv + 1) * 2 - 1}){} float u=float(row+(c&1))/${nu}.,a=float(c>>1)/${nv}.*6.2831853; if(q%${(nv + 1) * 2 + 2}==${(nv + 1) * 2 + 1}){ u=float(row+1)/${nu}.; a=0.; }
  vec4 K=uK[j]; vec3 p=bell(u,a,K.x,K.w); float e=.012; vec3 du=bell(min(u+e,1.02),a,K.x,K.w)-bell(max(u-e,0.),a,K.x,K.w),dv=bell(max(u,.02),a+e,K.x,K.w)-bell(max(u,.02),a-e,K.x,K.w); vec3 n=normalize(cross(dv,du)+1e-6);
  if(vIn>.5){ p*=vec3(.86,.78,.86); p.y-=.03; } vec3 x,z,up=uAx[j].xyz; frameOf(up,x,z); mat3 R=mat3(x,up,z); vec3 w=uJ[j].xyz+R*p*uJ[j].w-uLag[j].xyz*u*u*.10; vN=R*n; vV=normalize(uCam-w); vec3 s=(w-uCam)*uView; vZ=s.z; vU=vec4(u,a,squeeze(K.x,u),0.); vK=K; gl_Position=vec4(s.xy*uF,0.,s.z); if(s.z<.15)gl_Position=vec4(0.,0.,2.,1.); }`;
const BELLF = HEAD + COMMON + BODY + `uniform sampler2D uNoise; in vec3 vN,vV; in vec4 vU; flat in vec4 vK; in float vZ; flat in float vIn; out vec4 o;
void main(){ float u=vU.x,a=vU.y; vec3 n=normalize(vN),v=normalize(vV); float nv=abs(dot(n,v)); float rim=pow(1.-nv,2.4); vec3 C=hue(vK.y),C2=hue(vK.y+.22);
  float ca=abs(fract(a/6.2831853*16.)-.5)*2.; float canal=smoothstep(.13,.0,ca)*smoothstep(.10,.3,u)*(.4+.6*u); float net=texture(uNoise,vec2(a/6.2831853*6.,u*1.7+vK.w)).r; canal+=smoothstep(.055,.0,abs(net-.5))*.30*smoothstep(.35,.9,u);
  vec2 q=vec2(cos(a),sin(a))*u; float an=mod(a+vK.w,1.5707963)-.7853982; vec2 g=vec2(cos(an),sin(an))*u-vec2(.30,0.); float gl=length(g)-.115; float gon=exp(-gl*gl*900.)*smoothstep(-.09,.05,g.x+.06)*1.4+exp(-dot(g,g)*70.)*.25;
  float edge=smoothstep(.93,1.,u); float bead=edge*smoothstep(.55,.0,ca)*(.7+.5*sin(uT*2.+a*8.+vK.w)); float top=.55+.45*n.y; float fl=vK.z<3.?exp(-pow((u*1.3-vK.z*1.5)*3.,2.))*1.3+exp(-vK.z*1.6)*.30:0.; 
  vec3 c; float al; if(vIn>.5){ c=C2*(gon*1.35+.05+rim*.12)+vec3(1.,.8,.6)*gon*.25; al=.10+.35*min(gon,1.); }
  else { c=C*(.045+rim*.95+canal*.32)*top+vec3(.55,.8,1.)*pow(rim,3.)*.55+C2*bead*1.7+C*edge*.35; c+=vec3(.35,.6,1.)*pow(max(n.y,0.),3.)*.10; al=.10+rim*.42+canal*.12; }
  c+=(C*.7+.08)*fl*.55*(.25+canal*1.6+rim+.8*edge); c*=1.+vU.z*.35; float hz=haze(vZ); o=vec4(c*hz,al*hz*.55); }`;
const THREAD = (seg) => HEAD + COMMON + BODY + `uniform float uPx; uniform int uPer,uArms; out vec4 vC; out float vS; flat out float vArm; out float vL;
vec3 at(int j,float id,float s,bool arm,vec3 h){ vec4 K=uK[j]; float a=arm?(floor(id)+.5)/float(uArms)*6.2831853+K.w:(id+h.x*.7)/float(uPer-uArms)*6.2831853; vec3 b=bell(arm?.28:1.,a,K.x-s*(arm?1.7:2.9),K.w); if(arm)b=vec3(b.x*.38,-.02,b.z*.38); 
  float L=arm?1.55+.5*h.y:2.1+2.1*h.y*h.y; vec3 p=b; p.y-=s*L; p.xz*=mix(1.,arm?.9:.62,s); float w=uT*.75+K.w*5.; p.x+=s*(.20*sin(s*4.4-w+h.x*3.)+.07*sin(s*11.-w*1.9+h.z*6.)); p.z+=s*(.20*cos(s*3.9-w*.9+h.z*3.)+.07*sin(s*12.-w*1.7+h.y*6.));
  vec3 x,z,up=uAx[j].xyz; frameOf(up,x,z); return uJ[j].xyz+mat3(x,up,z)*p*uJ[j].w-uLag[j].xyz*s*s*1.5; }
void main(){ int j=gl_InstanceID/uPer,k=gl_InstanceID%uPer; bool arm=k<uArms; float id=arm?float(k):float(k-uArms); vec3 h=hash32(vec2(float(gl_InstanceID)*1.37,uK[j].w)); float s=float(gl_VertexID/2)/${seg}.; float side=(gl_VertexID&1)==0?-1.:1.;
  vec3 p=at(j,id,s,arm,h),q=at(j,id,s+.02,arm,h); vec3 t=normalize(q-p),v=uCam-p; vec3 r=normalize(cross(t,v)+1e-6); float z=dot(p-uCam,uView*vec3(0.,0.,1.)); float px=z/uPx; float w=arm?.10*(1.-s*.75)*(1.+.45*sin(s*38.-uT*1.6+h.x*9.)*(.3+s)):.0065*(1.-s*.6); w*=uJ[j].w; float W=max(w,px*.8); float thin=w/W;
  if(arm){ float tw=s*9.+uT*.5+h.x*6.; r=normalize(r*(.55+.45*abs(cos(tw)))+normalize(v)*.0); p+=r*sin(s*27.-uT*1.3+h.y*6.)*.045*uJ[j].w*s; }
  p+=r*side*W; vec3 e=(p-uCam)*uView; gl_Position=vec4(e.xy*uF,0.,e.z); if(e.z<.15)gl_Position=vec4(0.,0.,2.,1.); vS=s; vL=side; vArm=arm?1.:0.; vec4 K=uK[j]; vec3 C=hue(K.y+(arm?.18:.05)); float fl=K.z<3.?exp(-pow((s+.6-K.z*1.25)*4.,2.))*3.5:0.; float dots=arm?1.:.45+1.5*pow(.5+.5*sin(s*70.-uT*2.4+h.x*20.),8.);
  float a=(arm?.34:.62*dots)*(1.-s)*smoothstep(0.,.04,s)*thin; vC=vec4((C*(1.+fl*1.6)+fl*.2)*a*haze(e.z),a*haze(e.z)); }`;
export default class Abyss {
  constructor(env) {
    this.env = env; const T = env.tier; this.maxPixels = [0.6e6, 1.2e6, 3e6][T]; this.nu = [14, 20, 32][T]; this.nv = [40, 64, 96][T]; this.per = [22, 32, 54][T]; this.arms = 6; this.seg = [22, 34, 56][T]; this.count = [7, 9, 12][T]; this.pn = [90, 140, 240][T];
    this.back = env.program(HEAD + COMMON + `uniform sampler2D uNoise; uniform vec2 uR,uF; uniform mat3 uView; uniform vec3 uCam; uniform float uT; out vec4 o; void main(){ vec2 p=gl_FragCoord.xy/uR*2.-1.; vec3 d=normalize(uView*vec3(p/uF,1.)); float y=d.y;
      vec3 c=mix(vec3(.0015,.004,.016),vec3(.004,.028,.082),smoothstep(-.75,.35,y)); c=mix(c,vec3(.007,.060,.13),pow(smoothstep(-.05,1.,y),1.7)); 
      vec2 s=normalize(vec3(.12,1.,-.42)).xz; float a=atan(p.x-.18,1.75-p.y); float r=texture(uNoise,vec2(a*1.1+uT*.004,uT*.011)).r*texture(uNoise,vec2(a*2.7-uT*.006,.4+uT*.017)).g; float fall=exp(-(1.-p.y)*.95); c+=vec3(.05,.24,.36)*smoothstep(.20,.62,r)*fall*.25; 
      float m=texture(uNoise,d.xy*.7+vec2(uT*.004,-uT*.003)).b; c*=.75+.5*m; o=vec4(c,1.); }`);
    this.bell = env.program(BELLF, BELL(this.nu, this.nv));
    this.thread = env.program(HEAD + `in vec4 vC; in float vS,vL; flat in float vArm; out vec4 o; void main(){ float e=1.-vL*vL; float k=vArm>.5?.35+.9*pow(abs(vL),3.):e; if(vArm>.5)k*=smoothstep(1.,.92,abs(vL)); o=vec4(vC.rgb*k,vC.a*k*.35); }`, THREAD(this.seg));
    this.sim = env.program(HEAD + COMMON + `uniform sampler2D uP,uV; uniform float uDt,uT; uniform vec3 uCam,uRd,uMv; uniform float uPush; uniform vec4 uJ[${M}]; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
      void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 P=texelFetch(uP,c,0),A=texelFetch(uV,c,0); vec3 p=P.xyz,v=A.xyz; float ex=A.w; vec3 q=p*.55; vec3 f=vec3(sin(q.y*1.7+uT*.21)+cos(q.z*1.3-uT*.17),sin(q.z*1.9+uT*.19)+cos(q.x*1.5)-.35,sin(q.x*1.6-uT*.23)+cos(q.y*1.4+uT*.2))*.045; v+=(f-v)*uDt*1.5;
        vec3 o=p-uCam; float al=dot(o,uRd); vec3 off=o-uRd*al; float R=.075*al+.12; float g=exp(-dot(off,off)/(R*R))*step(0.,al)*uPush; v+=(uMv*al*.5+normalize(off+1e-4)*.7)*g*uDt*5.; ex=max(ex,g); 
        for(int j=0;j<${M};j++){ vec3 e=p-uJ[j].xyz; float s=uJ[j].w; float k=exp(-dot(e,e)/(s*s*1.5)); v+=e*k*uDt*.55/s; ex=max(ex,k*.30); }
        ex*=exp(-uDt*.5); p+=v*uDt; vec3 L=vec3(5.2,3.6,3.6); vec3 cc=uCam+vec3(0.,0.,-3.9); p=cc+mod(p-cc+L,2.*L)-L; a=vec4(p,P.w); b=vec4(v,ex); }`);
    this.dot = env.program(HEAD + `in vec3 vC; out vec4 o; void main(){ vec2 q=gl_PointCoord-.5; float d=dot(q,q)*4.; if(d>1.)discard; o=vec4(vC*(1.-d)*(1.-d),0.); }`, HEAD + `uniform sampler2D uP,uV; uniform vec3 uCam; uniform mat3 uView; uniform vec2 uF; uniform float uPx; out vec3 vC;
      void main(){ int w=textureSize(uP,0).x; ivec2 c=ivec2(gl_VertexID%w,gl_VertexID/w); vec4 P=texelFetch(uP,c,0),A=texelFetch(uV,c,0); vec3 e=(P.xyz-uCam)*uView; gl_Position=vec4(e.xy*uF,0.,e.z); vC=vec3(0.); gl_PointSize=1.; if(e.z<.2){ gl_Position=vec4(3.,3.,0.,1.); return; } float foc=abs(e.z-4.2)/e.z; float R=uPx*(.0032+.0045*fract(P.w*31.))*(1.+A.w*1.6)/e.z; float B=R+uPx*.0052*foc; float z=clamp(B,1.4,uPx*.035); gl_PointSize=z; float k=min(1.,R*R/(z*z)*2.2+.02);
        vec3 col=mix(vec3(.10,.24,.36),mix(vec3(.05,.85,1.6),vec3(.25,1.5,.85),fract(P.w*7.)),min(A.w*1.6,1.)); vC=col*(.5+A.w*13.)*k*exp(-max(e.z-2.,0.)*.16)*smoothstep(.2,.9,e.z); }`);
    this.init = env.program(HEAD + COMMON + `layout(location=0) out vec4 a; layout(location=1) out vec4 b; void main(){ vec3 h=hash32(gl_FragCoord.xy+3.); a=vec4((h*2.-1.)*vec3(5.2,3.6,3.6)+vec3(0.,0.,-3.9),hash12(gl_FragCoord.yx+9.)); b=vec4(0.); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR,v=u-.5; vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.13; c*=1.-dot(v,v)*.8; o=vec4(dither(toSRGB(aces(c*1.35)),gl_FragCoord.xy),1.); }`);
    this.bloom = new Bloom(env, 6); this.noise = env.noise(256, 4, 6, 71); this.s = env.pair(this.pn, this.pn, ['rgba32', 'rgba32'], { filter: 'nearest' }); this.look = [0, 0]; this.lv = [0, 0]; this.push = 0; this.z = 0; this.zoom = 0;
    const at = [[0.62, 0.42, -2.75, 1.15, 0.02], [-1.75, 0.75, -4.9, 1.05, 0.30], [2.9, 1.3, -7.6, 1.0, 0.52], [-0.5, -1.5, -7.2, 0.75, 0.78], [-3.6, -0.6, -9, 1.1, 0.05], [1.1, 2.4, -10, 1.0, 0.3], [4.4, -1.2, -10.5, 1.1, 0.02], [-2.6, 2.7, -11.5, 1.1, 0.55], [2.2, -2.4, -9.2, 0.7, 0.3], [-5.6, 1.7, -13, 1.2, 0.8], [5.8, 2.6, -13.5, 1.2, 0.3], [0.2, 0.6, -14, 1.1, 0.05]];
    this.j = at.map((a, i) => ({ h: a.slice(0, 3), p: a.slice(0, 3), v: [0, 0, 0], lag: [0, 0, 0], up: [0, 1, 0], s: a[3], hue: a[4], ph: i * 2.1, sd: i * 1.713 + 0.4, f: 9, rate: 1.55 + (i * 0.37) % 0.5 }));
  }
  start() { this.env.pass(this.init, this.s.a, {}); }
  resize(w, h) { this.env.free(this.hdr); this.hdr = this.env.target(w, h, 'rgba16'); this.bloom.resize(w, h); }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, gl = env.gl, asp = w / h, D = Math.max(dt, 0.004), nar = asp < 0.8;
    if (input.down) this.lv = [lerp(this.lv[0], -input.dx * Math.max(asp, 0.7) * 1.1 / D, 0.4), lerp(this.lv[1], -input.dy * 0.8 / D, 0.4)]; else this.lv = this.lv.map((v, i) => lerp(v, input.idle > 5 ? -this.look[i] * 0.12 : 0, ease(2, dt)));
    this.look = [clamp(this.look[0] + this.lv[0] * dt, -0.9, 0.9), clamp(this.look[1] + this.lv[1] * dt, -0.6, 0.6)]; this.zoom = clamp(this.zoom + input.zoom, -0.5, 1); this.z = lerp(this.z, this.zoom, ease(3, dt));
    const cam = [0.35 * Math.sin(t * 0.07) + this.look[0] * 1.6, 0.25 * Math.sin(t * 0.09) - 0.1 - this.look[1] * 1.2, (nar ? 1.7 : 0.15) - this.z * 1.9], a = this.look[0] * 0.8 * -1, b = 0.05 + this.look[1] * 0.7, view = V.look(cam, V.add(cam, [-Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)])), f = nar ? 1.6 : 1.55, F = [f / asp, f];
    const J = new Float32Array(M * 4), K = new Float32Array(M * 4), A = new Float32Array(M * 4), L = new Float32Array(M * 4);
    for (const p of input.taps) { let best = null, m = 1e9; for (const j of this.j.slice(0, this.count)) { const q = V.sub(j.p, cam), x = V.dot(q, view.slice(0, 3)), y = V.dot(q, view.slice(3, 6)), z = V.dot(q, view.slice(6, 9)), d = Math.hypot((x / z * F[0] - (p.x * 2 - 1)) * asp, y / z * F[1] - (p.y * 2 - 1)); if (z > 0 && d < m) { m = d; best = j; } } if (best) { best.f = 0; best.kick = 1; sound.hit(p.x); this.j.forEach((j) => { if (j !== best) setTimeout(() => { j.f = 0; }, 350 + Math.hypot(...V.sub(j.p, best.p)) * 260); }); } }
    this.j.forEach((j, i) => { // thrust comes from the squeeze; the rest of the time they sink
      const r = j.rate * (1 + (j.kick || 0) * 1.4); j.kick = (j.kick || 0) * Math.exp(-dt * 0.7); j.ph += dt * r; j.f += dt; const c = Math.max(0, Math.cos(j.ph)); const home = [j.h[0] + 0.5 * Math.sin(t * 0.11 + j.sd * 3), j.h[1] + 0.45 * Math.sin(t * 0.083 + j.sd * 5), j.h[2] + 0.5 * Math.cos(t * 0.07 + j.sd)];
      const want = V.norm([0.34 * Math.sin(t * 0.13 + j.sd * 2) + (home[0] - j.p[0]) * 0.35, 1, 0.30 * Math.cos(t * 0.1 + j.sd * 4) + (home[2] - j.p[2]) * 0.2]); j.up = V.norm(j.up.map((v, k) => lerp(v, want[k], ease(0.6, dt))));
      j.v = j.v.map((v, k) => v + (j.up[k] * c * c * 0.62 * r / 1.7 + (home[k] - j.p[k]) * 0.16 - v * 0.95 - (k === 1 ? 0.17 : 0)) * dt); j.p = V.add(j.p, V.mul(j.v, dt)); j.lag = j.lag.map((v, k) => lerp(v, j.v[k] * 1.6, ease(1.1, dt)));
      if (i < this.count) { J.set([...j.p, j.s * 0.62], i * 4); K.set([j.ph, j.hue + t * 0.002, j.f, j.sd], i * 4); A.set([...j.up, 0], i * 4); L.set([...j.lag, 0], i * 4); } else J.set([0, -99, 0, 0.1], i * 4); });
    const rd = V.norm(V.m3(view, [(input.x * 2 - 1) / F[0], (input.y * 2 - 1) / F[1], 1])), mv = V.m3(view, [clamp(input.dx / D, -4, 4) / F[0], clamp(input.dy / D, -4, 4) / F[1], 0]), sp = Math.hypot(input.dx * asp, input.dy) / D;
    this.push = lerp(this.push, input.present && input.idle < 0.3 ? clamp(0.25 + sp * 1.5, 0, 1) : 0, ease(9, dt)); sound.level = this.push;
    if (dt > 0) { env.pass(this.sim, this.s.b, { uP: this.s.a.all[0], uV: this.s.a.all[1], uDt: dt, uT: t, uCam: cam, uRd: rd, uMv: mv, uPush: this.push, uJ: J }); this.s.swap(); }
    env.pass(this.back, this.hdr, { uR: [w, h], uF: F, uView: view, uCam: cam, uNoise: this.noise, uT: t });
    env.blend('over'); const U = { uJ: J, uK: K, uAx: A, uLag: L, uCam: cam, uView: view, uF: F, uT: t, uNoise: this.noise, uPx: h * f / 2 };
    this.thread.use({ ...U, uPer: this.per, uArms: this.arms }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (this.seg + 1) * 2, this.count * this.per);
    this.bell.use(U); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, this.nu * ((this.nv + 1) * 2 + 2), this.count * 2);
    this.dot.use({ ...U, uP: this.s.a.all[0], uV: this.s.a.all[1], uPx: Math.min(h, w * 1.5) }); gl.drawArrays(gl.POINTS, 0, this.pn * this.pn); env.blend(null);
    env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr), uR: [w, h] });
  }
}
