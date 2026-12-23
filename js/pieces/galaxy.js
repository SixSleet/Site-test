import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';

// Restricted N-body: two heavy halos fall around each other, and every star feels
// both. Stars start on slightly oval orbits, each ring turned a little further than
// the one inside it, so they crowd into spiral arms that last (density waves). Tidal
// tails and bridges come out of the encounter on their own.
// Units: disk radius about 1, orbital speed about 1.
const PULL = `vec3 pull(vec3 d,float m){ float r2=dot(d,d); return d*m/(r2+.12)/(1.+r2*.10); }`;
const pull = (d, m) => { const r2 = V.dot(d, d); return V.mul(d, m / (r2 + 0.12) / (1 + r2 * 0.10)); };
// Every particle is one of: 0 old core, 1 old disk, 2 young arms, 3 nurseries, 4 dust.
const INIT = HEAD + COMMON + `
uniform vec3 uC0,uC1,uV0,uV1; uniform mat3 uR0,uR1; uniform vec2 uM; uniform float uSeed,uRows; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
const float PI=3.14159265; float g(vec2 h){ return sqrt(-2.*log(h.x+1e-6))*cos(2.*PI*h.y); }
void main(){ vec2 f=gl_FragCoord.xy; vec3 h=hash32(f+uSeed),k=hash32(f.yx*1.7+uSeed+31.),q=hash32(f*.7+uSeed+77.),z=hash32(f*1.3+uSeed+151.);
  float row=f.y/uRows; bool one=k.x<.62; float m=one?uM.x:uM.y,S=one?1.12:.80,W=one?1.7:2.3,sd=uSeed+(one?3.:9.); int K=row<.15?0:row<.44?1:row<.76?2:row<.785?3:4; vec3 p,u; float tag=k.z;
  if(K==0){ float s=sqrt(h.x),r=.058*s/(1.-.78*s)*(.7+.6*k.z),c=h.y*2.-1.; vec3 n=vec3(sqrt(1.-c*c)*vec2(cos(2.*PI*h.z),sin(2.*PI*h.z)),c).xzy; r*=S; float w2=m/(r*r+.12)/(1.+.1*r*r); p=n*r*vec3(1.,.72,1.); u=normalize(cross(n,q-.5))*sqrt(w2)*r; }
  else {
    float rg,th,arm=floor(h.y*2.)*PI,ga=g(q.xy),gb=g(q.yz),pick=z.z; vec3 E;
    if(K==1){ rg=-.29*log(z.x*z.y+1e-5); if(rg>1.2)rg=.1+1.1*z.z; th=2.*PI*h.y; }
    else if(K==3||pick<.50){ // the two great arms, their dust lanes on the inner edge, and clusters strung along them
      rg=.15+.98*pow(h.x,.88); float ps=K==2?1.82+ga*.42:1.10+ga*.17;
      if(K==3||(K==2&&pick<.26)){ float id=floor(K==3?pick*90.:pick*1500.)+(K==3?600.:0.); E=hash32(vec2(id,sd)); float s=K==3?.0050:.005+.014*pow(fract(E.x*37.),2.); rg=.18+.92*E.x+ga*s; arm=floor(E.y*2.)*PI; ps=(K==3?1.45:1.72)+(E.z-.5)*(K==3?.60:1.3)+2.*gb*s/rg; k.z*=.25; }
      th=.5*ps-W*log(rg/.3)+arm+.030*sin(rg*31.+arm*2.+sd)+.016*sin(rg*73.+sd*2.); }
    else if(pick<.86){ // between them, scraps of arm, each a strip of young stars with a lane of its own
      float id=floor((pick-.50)/.36*52.)+900.; E=hash32(vec2(id,sd)); float s=.5*(h.x+z.x)*(.5+1.1*E.z),w=1.5+1.3*fract(E.x*17.); rg=(.19+.72*E.x)*exp(s/w)*(1.+.014*sin(s*11.+id)); th=2.*PI*E.y-s; rg+=K==4?-.014+ga*.0040:.004+ga*.015; }
    else { // and feathers, thin lanes that leave an arm at a steeper angle
      float id=floor((pick-.86)/.14*76.)+1300.; E=hash32(vec2(id,sd)); float r0=.20+.85*E.x,s=pow(z.x,1.3); rg=r0*(1.+(.08+.20*E.z)*s)+ga*(K==4?.0030:.011); th=.5*(K==4?1.10:1.35)-W*log(r0/.3)+floor(E.y*2.)*PI-(.04+.14*fract(E.y*13.))*s; }
    float ps=2.*(th+W*log(rg/.3)),R=rg*S,e=.125*smoothstep(.04,.30,rg),w2=m/(R*R+.12)/(1.+.1*R*R),om=sqrt(w2),ka=sqrt(w2*max(4.-2.*R*R/(R*R+.12)-.2*R*R/(1.+.1*R*R),.1));
    float r=R*(1.+e*cos(ps)); th-=2.*om/ka*e*sin(ps); vec3 er=vec3(cos(th),0.,sin(th)),et=vec3(-sin(th),0.,cos(th)); float y=g(vec2(k.z,z.y))*(K==1?.018+.014*rg:K==4?.004:.008);
    p=er*r+vec3(0.,y,0.); u=er*(-e*R*ka*sin(ps))+et*(om*R*R/r)+(vec3(q.z,h.z,z.x)-.5)*(K==1?.07:.026); if(K==1)tag=min(rg/1.2,1.); }
  a=vec4((one?uR0:uR1)*p+(one?uC0:uC1),fract(h.x*977.+k.z)); b=vec4((one?uR0:uR1)*u+(one?uV0:uV1),float(K)+tag*.98); }`;
const SIM = HEAD + COMMON + PULL + `
uniform sampler2D uP,uV; uniform vec3 uC0,uC1,uBo,uBd; uniform vec2 uM; uniform float uDt,uBoom,uHeat; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 P=texelFetch(uP,c,0),A=texelFetch(uV,c,0); vec3 p=P.xyz,v=A.xyz;
  v+=.5*uDt*(pull(uC0-p,uM.x)+pull(uC1-p,uM.y)); p+=v*uDt; v+=.5*uDt*(pull(uC0-p,uM.x)+pull(uC1-p,uM.y));
  v+=(hash32(gl_FragCoord.xy+fract(uHeat*7.13)*311.)-.5)*.05*sqrt(uDt)*step(2.,A.w);
  if(uBoom>0.){ vec3 d=p-uBo; d-=uBd*dot(d,uBd)*.8; float r=length(d); v+=d/(r+.05)*uBoom*exp(-r*r*9.); }
  a=vec4(p,P.w); b=vec4(v,A.w); }`;
const AT = `uniform sampler2D uP,uV; uniform vec3 uCam; uniform mat3 uView; uniform vec2 uF; uniform float uPx,uGain,uGap,uOld; uniform vec4 uBoomAt; vec4 P,A; vec3 e; int K; float fr;
bool at(int id){ int w=textureSize(uP,0).x; ivec2 c=ivec2(id%w,id/w); P=texelFetch(uP,c,0); A=texelFetch(uV,c,0); e=(P.xyz-uCam)*uView; K=int(A.w); fr=fract(A.w); gl_Position=e.z<.06?vec4(3.,3.,0.,1.):vec4(e.xy*uF,0.,e.z); gl_PointSize=1.; return e.z>.06; }
float hot(){ vec3 d=P.xyz-uBoomAt.xyz; return uBoomAt.w*exp(-dot(d,d)*4.); }
`;
// The light of all stars too faint to tell apart, and the dust (alpha) that dims it
const GLOW = HEAD + AT + `out vec4 vC; void main(){ vC=vec4(0.); if(!at(gl_VertexID))return; float s=uPx/e.z,z=clamp(s*uGap*(K==3?2.8:K==4?1.3:1.),2.,26.); gl_PointSize=z; float a=uGain*s*s/(z*z);
  /* the young grow old: blue fades to gold, nurseries go out, dust settles */ float y=min(1.,uOld*(.7+.6*fr));
  vec3 c=K==0?vec3(1.,.73,.45)*1.25:K==1?mix(vec3(1.,.76,.54),vec3(.60,.70,1.),smoothstep(.22,.85,fr))*.58:K==2?mix(mix(vec3(.46,.72,1.35)*1.25,vec3(.70,.78,1.05)*.62,smoothstep(.05,.7,fr)),vec3(1.,.80,.62)*.42,y):vec3(1.45,.30,.52)*1.0*(1.-.9*uOld); vC=K==4?vec4(0.,0.,0.,a*3.6*(1.-.65*uOld)):vec4(c*a*(1.+3.*hot()),0.); }`;
// The ones that stand out
const STAR = HEAD + AT + `uniform sampler2D uDust; out vec4 vC; void main(){ vC=vec4(0.); if(!at(int(float(gl_VertexID)*3.3))||K==4){ gl_Position=vec4(3.,3.,0.,1.); return; } float s=P.w,u=fract(s*313.7),L=.20*pow(u+.0012,-.60)*(K==2?1.25:K==3?1.3:.8);
  vec3 c=K<2?mix(vec3(1.,.58,.30),vec3(1.,.84,.62),fract(s*57.)):K==2?mix(vec3(.50,.72,1.35),vec3(1.,.95,.92),fr*.8):vec3(1.3,.42,.60); if(K>1)c=mix(c,vec3(1.,.74,.52),uOld*.8); if(K==2&&fract(s*91.)>.95)c=vec3(1.2,.46,.26); L*=1.+5.*hot();
  float I=L*uGain/(e.z*e.z),z=clamp(1.7*sqrt(I)*uPx*.0011,2.1,13.); gl_PointSize=z; I*=min(1.,4.4/(z*z)*max(uPx*uPx*2.2e-6,1.)); float d=textureLod(uDust,gl_Position.xy/gl_Position.w*.5+.5,0.).a; vC=vec4(c*I*(.25+.75*exp(-d*vec3(.7,1.1,1.5))),0.); }`;
// Bright stars of our own, in front of everything, with the cross a telescope draws on them
const NEAR = HEAD + COMMON + `uniform mat3 uView; uniform vec2 uF; uniform float uS; out vec4 vC; void main(){ vec3 h=hash32(vec2(float(gl_VertexID),7.)),k=hash32(vec2(float(gl_VertexID),91.)); float y=h.x*2.-1.,a=h.y*6.2831853,r=sqrt(1.-y*y); vec3 e=vec3(r*cos(a),y,r*sin(a))*uView; float L=pow(h.z,6.); gl_PointSize=uS*(.030+.30*L); gl_Position=e.z<.1?vec4(3.,3.,0.,1.):vec4(e.xy*uF,0.,e.z); vC=vec4(mix(vec3(1.,.60,.36),vec3(.62,.80,1.3),k.x)*(.30+2.2*L),gl_PointSize); }`;
export default class Galaxy {
  constructor(env) {
    this.env = env; const T = env.tier, b = Math.sqrt(clamp(env.boost, 0.6, 2)); this.n = Math.round([190, 400 * b, 720 * b][T]); this.maxPixels = [0.6e6, 1.2e6, 3e6][T];
    this.init = env.program(INIT); this.sim = env.program(SIM); const dot = `in vec4 vC; out vec4 o; void main(){ vec2 q=gl_PointCoord*2.-1.; float d=1.-dot(q,q); if(d<0.)discard; `;
    this.glow = env.program(HEAD + dot + `o=vC*d*d; }`, GLOW); this.star = env.program(HEAD + dot + `o=vec4(vC.rgb*d*d*d,0.); }`, STAR);
    this.near = env.program(HEAD + `in vec4 vC; out vec4 o; void main(){ vec2 q=gl_PointCoord*2.-1.; q=mat2(.97,.243,-.243,.97)*q; float r=length(q),px=r*vC.a*.5; vec2 a=abs(q); float s=exp(-a.y*vC.a*.55)*pow(max(1.-a.x,0.),3.)+exp(-a.x*vC.a*.55)*pow(max(1.-a.y,0.),3.); float f=exp(-px*px*.42)*3.+s*.60+.045*pow(max(1.-r,0.),3.)/(r+.06); o=vec4(vC.rgb*f*smoothstep(1.,.8,r),0.); }`, NEAR);
    // the sky behind: a deep field, where nearly every speck is another galaxy
    this.bg = env.program(HEAD + COMMON + `uniform sampler2D uNoise; uniform vec2 uR,uF; uniform mat3 uView; out vec4 o;
      void main(){ vec2 p=gl_FragCoord.xy/uR*2.-1.; vec3 d=normalize(uView*vec3(p/uF,1.)),a=abs(d); vec2 g=a.x>a.y&&a.x>a.z?d.yz/a.x:a.y>a.z?d.xz/a.y+5.:d.xy/a.z+11.; float px=2./(uF.y*uR.y); vec4 n=texture(uNoise,d.xy*.21+.1)*.5+texture(uNoise,d.zx*.23+.6)*.5; vec3 c=vec3(.0012,.0016,.0042)+vec3(.0055,.0022,.0085)*smoothstep(.42,.72,n.r)+vec3(.0010,.0045,.0105)*smoothstep(.42,.72,n.b);
        for(int l=0;l<3;l++){ float N=l==0?13.:l==1?31.:74.; vec2 q=g*N,id=floor(q)+float(l)*71.; vec3 h=hash32(id),k=hash32(id*1.31+9.); vec2 f=fract(q)-.34-.32*h.xy;
          if(h.z>.70){ float an=k.x*6.2831853; f=mat2(cos(an),-sin(an),sin(an),cos(an))*f; f.y*=1.+4.*k.y*k.y; float r=length(f)/(.045+.075*k.z*k.z),w=max(px*N*9.,1.); r/=mix(1.,w,step(1.01,w)*.5); float I=exp(-r*3.)+.8*exp(-r*r*26.); I*=1.+step(.45,k.z)*smoothstep(.2,.6,r)*.75*sin(2.*atan(f.y,f.x)+(k.x>.5?5.:-5.)*log(r+.05)); c+=mix(vec3(1.,.56,.28),vec3(.40,.62,1.15),smoothstep(.15,.85,h.x))*max(I,0.)*(l==0?.20:l==1?.13:.09); }
          else if(l>0){ float w=max(px*N*.75,.012); c+=pow(h.z/.70,38.)*min(.0006/(w*w),1.)*2.2*exp(-dot(f,f)/(w*w))*mix(vec3(1.,.72,.54),vec3(.66,.82,1.2),h.x); } }
        o=vec4(c,1.); }`);
    this.half = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uPx; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy*uPx*2.,d=uPx; o=(texture(uT,u)*4.+texture(uT,u+d)+texture(uT,u-d)+texture(uT,u+vec2(d.x,-d.y))+texture(uT,u+vec2(-d.x,d.y)))/8.; }`);
    // Where stars are dense the fine map is smooth enough to show; where they are sparse a coarser one is
    this.dress = env.program(HEAD + `uniform sampler2D u0,u1,u2,u3,uDisk; uniform vec2 uR; uniform float uN; uniform vec4 uCore[2]; out vec4 o;
      vec4 B(sampler2D t,vec2 u){ vec2 s=vec2(textureSize(t,0)),p=u*s-.5,f=fract(p),i=p-f+.5,h=1.-f,w1=2./3.-.5*f*f*(2.-f),w3=f*f*f/6.,g0=h*h*h/6.+w1,g1=1.-g0,a=(i-1.+w1/g0)/s,b=(i+1.+w3/g1)/s; return (texture(t,a)*g0.x+texture(t,vec2(b.x,a.y))*g1.x)*g0.y+(texture(t,vec2(a.x,b.y))*g0.x+texture(t,b)*g1.x)*g1.y; }
      void main(){ vec2 u=gl_FragCoord.xy/uR; vec4 a=B(u0,u),b=B(u1,u),c=B(u2,u),d=B(u3,u); float n=dot(c.rgb,vec3(.4))*uN,m=c.a*uN*.22; vec3 x=mix(d.rgb,c.rgb,smoothstep(.002,.04,n)); x=mix(x,b.rgb,smoothstep(.3,2.2,n)); x=mix(x,a.rgb,smoothstep(2.,10.,n)*.9); float D=mix(d.a,c.a,smoothstep(.001,.02,m)); D=mix(D,b.a,smoothstep(.03,.25,m)); D=mix(D,a.a,smoothstep(.4,2.,m)*.85)*smoothstep(0.,.12,m);
        vec3 y=B(uDisk,u).rgb; for(int i=0;i<2;i++){ vec2 q=(u-uCore[i].xy)*vec2(uR.x/uR.y,1.); float r=length(q)/uCore[i].z; y+=uCore[i].w*(vec3(1.,.74,.46)*.30*exp(-r*5.)+vec3(1.,.90,.74)*3.*exp(-r*r*420.)); }
        vec3 t=exp(-D*vec3(.62,1.,1.42)); o=vec4(x*(.10+.90*t)+y*(.24+.76*t),(1.-t.g)*smoothstep(.02,.5,n)*.8); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; uniform float uK; uniform vec4 uNova; uniform sampler2D uNoise; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; vec2 nq=(u-uNova.xy)*vec2(uR.x/uR.y,1.); float nd=length(nq),na=uNova.z,ns=uNova.w; float nr=.42*(1.-exp(-na*.9))*ns; if(ns>0.)u-=nq/(nd+1e-4)*vec2(uR.y/uR.x,1.)*.018*exp(-pow((nd-nr)/.03,2.))*exp(-na*.8);
        /* a logarithmic stretch, as astronomers use: faint tails and the bright core both keep their colour */
        vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.040; float l=dot(c,vec3(.33,.40,.27)); c*=log(1.+l*7.)/(l*7.+1e-5)*2.05; l=dot(c,vec3(.33,.40,.27)); c=max(mix(vec3(l),c,1.34),0.); c=pow(c,vec3(1.28));
        if(ns>0.){ float f=exp(-na*1.1)*smoothstep(0.,.12,na); c+=vec3(1.,.86,.66)*f*(.0011*ns*ns/(nd*nd+.00035)+.0035/(abs(nq.x)+.003)*exp(-abs(nq.y)*38./f*.3)*exp(-nd*9.)*.5+.0035/(abs(nq.y)+.003)*exp(-abs(nq.x)*11.)*exp(-nd*6.)*.5); vec2 dir=nq/(nd+1e-4); float n1=texture(uNoise,dir*.35+nq*.9+.3).r,n2=texture(uNoise,dir*.9+nq*2.6).g; float x=nd/(nr*(.86+.34*n1)+1e-4); float limb=x<1.?.05+.66*pow(x,9.):.71*exp(-(x-1.)*(x-1.)*900.); float fil=smoothstep(.42,.75,n2*.6+n1*.45); /* a thin shell, brightest where we look along it */
          c+=(mix(vec3(1.2,.30,.20),vec3(.35,.62,1.5),smoothstep(.72,1.,x))*(.18+1.7*fil))*limb*exp(-na*.85)*.85; } vec2 v=u-.5; c*=(1.-dot(v,v)*.55)*uK; o=vec4(dither(toSRGB(aces(max(c,0.)*1.05)),gl_FragCoord.xy),1.); }`);
    this.bloom = new Bloom(env, 7); this.noise = env.noise(256, 4, 6, 41);
    this.s = env.pair(this.n, this.n, ['rgba32', 'rgba32'], { filter: 'nearest' });
    this.yaw = null; this.pitch = 0.80; this.vy = 0; this.vp = 0; this.zoom = 0; this.z = 0; this.run = -1; this.boom = null;
  }
  resize(w, h) {
    const { env } = this; env.free(this.hdr, this.disk, ...(this.map || [])); this.hdr = env.target(w, h, 'rgba16'); this.bloom.resize(w, h);
    this.disk = env.target(Math.ceil(w / 8), Math.ceil(h / 8), 'rgba16'); this.map = [2, 4, 8, 16].map((k) => env.target(Math.max(2, Math.ceil(w / k)), Math.max(2, Math.ceil(h / k)), 'rgba16'));
  }
  start() { this.launch(); }
  launch() {
    this.run++; this.age = 0; const f = this.run, flip = f % 2 ? -1 : 1;
    this.M = [1.15, 0.72]; const sep = [2.0, 0.35 * flip, -0.75], v = [-0.60, 0.03, 0.90];
    this.c = [V.mul(sep, -0.385), V.mul(sep, 0.615)]; this.cv = [V.mul(v, -0.385), V.mul(v, 0.615)];
    const R0 = V.rot([1, 0, 0.3], 0.25 * flip), R1 = V.rot([0.4, 0, 1], [1.0, -0.8, 1.9, 0.5][f % 4]);
    this.env.pass(this.init, this.s.a, { uC0: this.c[0], uC1: this.c[1], uV0: this.cv[0], uV1: this.cv[1], uR0: R0, uR1: R1, uM: this.M, uSeed: (f % 7) * 13 + 1, uRows: this.n });
  }
  cores(dt) {
    const [a, b] = this.c, d = V.sub(b, a), l = Math.hypot(...d), rel = V.sub(this.cv[1], this.cv[0]), drag = 0.24 * Math.exp(-l * l * 0.9);
    const fa = V.add(pull(d, this.M[1]), V.mul(rel, drag * 0.4)), fb = V.add(pull(V.mul(d, -1), this.M[0]), V.mul(rel, -drag * 0.6));
    this.cv = [V.add(this.cv[0], V.mul(fa, dt)), V.add(this.cv[1], V.mul(fb, dt))];
    this.c = [V.add(a, V.mul(this.cv[0], dt)), V.add(b, V.mul(this.cv[1], dt))];
  }
  // time starts slowly, to let the spirals be seen, and quickens once they meet
  advance(dt, boom = 0) {
    this.age += dt; const n = 2, k = dt * lerp(0.17, 0.34, clamp((this.age - 8) / 20, 0, 1)) / n;
    for (let i = 0; i < n; i++) { this.cores(k); this.env.pass(this.sim, this.s.b, { uP: this.s.a.all[0], uV: this.s.a.all[1], uC0: this.c[0], uC1: this.c[1], uM: this.M, uDt: k, uHeat: this.age + i * 0.37, uBoom: i ? 0 : boom, uBo: this.boom?.p || [0, 0, 0], uBd: this.boom?.d || [0, 0, 1] }); this.s.swap(); }
  }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, gl = env.gl, asp = w / h, D = Math.max(dt, 0.004);
    if (this.yaw === null) this.yaw = asp < 0.8 ? -0.15 : 0.55;
    if (input.down) { this.vy = lerp(this.vy, -input.dx * 4 * Math.max(asp, 0.8) / D, 0.5); this.vp = lerp(this.vp, -input.dy * 3 / D, 0.5); }
    else { this.vy = lerp(this.vy, 0.05, ease(1.5, dt)); this.vp = lerp(this.vp, input.idle > 6 ? (0.62 + 0.3 * Math.sin(t * 0.08) - this.pitch) * 0.2 : 0, ease(1.5, dt)); }
    this.yaw += clamp(this.vy, -5, 5) * dt; this.pitch = clamp(this.pitch + clamp(this.vp, -4, 4) * dt, -1.5, 1.5);
    this.zoom = clamp(this.zoom + input.zoom, -0.6, 1.5); this.z = lerp(this.z, this.zoom, ease(4, dt));
    const dist = (asp < 0.8 ? 3.7 : 2.5) * Math.exp(-this.z), cp = Math.cos(this.pitch), cam = [cp * Math.cos(this.yaw) * dist, Math.sin(this.pitch) * dist, cp * Math.sin(this.yaw) * dist];
    const view = V.look(cam, [0, 0, 0]), f = 1.55, F = [f / asp, f], T = 85; if (this.age > T) this.launch();
    let boom = 0;
    for (const p of input.taps) { // a supernova on the plane facing us
      const d = V.norm(V.m3(view, [(p.x * 2 - 1) / F[0], (p.y * 2 - 1) / F[1], 1])), fwd = view.slice(6, 9), at = V.add(cam, V.mul(d, dist / V.dot(d, fwd)));
      this.boom = { p: at, d, e: 1 }; boom = 1.5; sound.hit(p.x);
    }
    if (dt > 0) this.advance(dt, boom); const fade = clamp(this.age / 2, 0, 1) * clamp((T - this.age) / 2.5, 0, 1);
    const on = (p) => { const e = V.sub(p, cam), z = V.dot(e, view.slice(6, 9)); return z > 0.1 ? [V.dot(e, view.slice(0, 3)) / z * F[0] * 0.5 + 0.5, V.dot(e, view.slice(3, 6)) / z * F[1] * 0.5 + 0.5, z] : null; };
    let nova = [0, 0, 0, 0]; if (this.boom) { const b = this.boom; b.e *= Math.exp(-dt * 1.3); b.age = (b.age || 0) + dt; const q = on(b.p); if (q && b.age < 6) nova = [q[0], q[1], b.age, clamp(3 / q[2], 0.5, 1.6)]; }
    const N = this.n * this.n, px = f * h / 2, gain = 7.2 / N, U = { uP: this.s.a.all[0], uV: this.s.a.all[1], uCam: cam, uView: view, uF: F, uBoomAt: this.boom ? [...this.boom.p, this.boom.e] : [0, 0, 0, 0], uOld: ease(1 / 26, Math.max(0, this.age - 12)) };
    // Old stars fill the first rows. They are spread smoothly, so a small map with wide dots is enough.
    const old = Math.ceil(this.n * 0.44) * this.n, draw = (to, u, a, b) => { env.bind(to); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); env.blend('add'); this.glow.use({ ...U, uGain: gain, ...u }); gl.drawArrays(gl.POINTS, a, b - a); env.blend(null); };
    draw(this.disk, { uPx: px / 8, uGap: 0.085 }, 0, old); draw(this.map[0], { uPx: px / 2, uGap: lerp(3.8, 7.5, clamp((this.age - 2) / 14, 0, 1)) / Math.sqrt(0.31 * N) }, old, N);
    for (let i = 1; i < 4; i++) { const s = this.map[i - 1]; env.pass(this.half, this.map[i], { uT: s.tex, uPx: [0.5 / this.map[i].w, 0.5 / this.map[i].h] }); }
    env.pass(this.bg, this.hdr, { uR: [w, h], uF: F, uView: view, uNoise: this.noise });
    env.blend('over'); env.pass(this.dress, this.hdr, { u0: this.map[0].tex, u1: this.map[1].tex, u2: this.map[2].tex, u3: this.map[3].tex, uDisk: this.disk.tex, uR: [w, h], uN: 1 / (gain * 0.20 * (px / 2 / dist) ** 2), uCore: this.c.flatMap((p, i) => { const q = on(p); return q ? [q[0], q[1], [0.52, 0.40][i] / q[2], 1] : [9, 9, 1, 0]; }) });
    env.blend('add'); this.star.use({ ...U, uPx: px, uDust: this.map[1].tex, uGain: 1.1 * Math.pow(5e5 / N, 0.4) }); gl.drawArrays(gl.POINTS, 0, Math.floor(N * 0.3));
    this.near.use({ uView: view, uF: F, uS: Math.min(w * 1.3, h) }); gl.drawArrays(gl.POINTS, 0, 80); env.blend(null);
    env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr), uR: [w, h], uNova: nova, uNoise: this.noise, uK: 0.12 + 0.88 * fade });
  }
}
