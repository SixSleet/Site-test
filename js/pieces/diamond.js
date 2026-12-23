import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';

// A stone is just a list of cutting planes (n, d), n.x <= d. Because it is
// convex, tracing a ray through it is a loop over planes, and morphing between
// cuts is interpolation of those planes.
const MAXP = 57, rad = Math.PI / 180, T2 = Math.PI * 2;
const cuts = (() => {
  const P = (ang, az, d, down) => { const s = Math.sin(ang * rad), c = Math.cos(ang * rad); return [s * Math.cos(az), down ? -c : c, s * Math.sin(az), d]; };
  // plane at angle `ang` from horizontal, azimuth az, passing through radius r at height y
  const thru = (ang, az, r, y, down) => P(ang, az, Math.sin(ang * rad) * r + (down ? -1 : 1) * Math.cos(ang * rad) * y, down);
  const wide = (c, sx, sy, sz) => c.map(([x, y, z, d]) => { const n = [x / sx, y / sy, z / sz], l = Math.hypot(...n); return [n[0] / l, n[1] / l, n[2] / l, d / l]; });
  const g = 0.022;
  // the round brilliant: 57 facets around a round girdle, with the angles that return the most light
  const round = (crown, pav, table) => { const o = [], k = 0.0192, up = g + k * Math.tan((crown + 7) * rad), dn = g + k * Math.tan((pav + 1.5) * rad), yT = up + (1 - table) * Math.tan(crown * rad); o.push([0, 1, 0, yT]);
    for (let i = 0; i < 8; i++) { const a = i * T2 / 8; o.push(thru(crown, a, 1, up), thru(crown * 0.64, a + T2 / 16, table * Math.cos(T2 / 16), yT), thru(pav, a, 1, -dn, true)); }
    for (let i = 0; i < 16; i++) { const a = (i + 0.5) * T2 / 16; o.push(thru(crown + 7, a, 1, g), thru(pav + 1.5, a, 1, -g, true)); } return o; };
  const emerald = [[0, 1, 0, 0.36]];
  for (let i = 0; i < 8; i++) {
    const a = i * T2 / 8, r = i % 2 ? 0.98 : i % 4 ? 0.74 : 1.08, k = r / 0.98;
    emerald.push([Math.cos(a), 0, Math.sin(a), r], thru(48, a, r, g), thru(38, a, r - 0.11, g + 0.125), thru(26, a, r - 0.25, g + 0.235));
    emerald.push(thru(56, a, r, -g, true), thru(46, a, r - 0.16 * k, -g - 0.24, true), thru(39, a, r - 0.40 * k, -g - 0.49, true));
  }
  // cushion: a brilliant whose outline is drawn out towards four soft corners
  const cushion = [[0, 1, 0, 0.36]], out = (a) => 0.97 / (Math.abs(Math.cos(a)) ** 3.4 + Math.abs(Math.sin(a)) ** 3.4) ** (1 / 3.4);
  for (let i = 0; i < 8; i++) { const a = i * T2 / 8, r = out(a); cushion.push(thru(37, a, r, g), thru(24, a + T2 / 16, 0.60 * out(a + T2 / 16), 0.36), thru(42.5, a, r * 0.98, -g, true)); }
  for (let i = 0; i < 16; i++) { const a = (i + 0.5) * T2 / 16, r = out(a) * 0.985; cushion.push(thru(44, a, r, g * 0.4), thru(46, a, r, -g * 0.4, true)); }
  // princess: square, with chevrons folded into the corners below
  const princess = [[0, 1, 0, 0.27]];
  for (let i = 0; i < 4; i++) {
    const a = i * T2 / 4; princess.push([Math.cos(a), 0, Math.sin(a), 0.86], thru(40, a, 0.86, g), thru(28, a, 0.72, g + 0.115)); princess.push([Math.cos(a + T2 / 8), 0, Math.sin(a + T2 / 8), 1.17], thru(34, a + T2 / 8, 1.17, g));
    for (const s of [-1, 1]) for (const [da, ang, r, y] of [[4, 61, 0.86, 0], [13, 48, 0.80, 0.10], [24, 43.5, 0.74, 0.20], [36, 41, 0.72, 0.27]]) princess.push(thru(ang, a + s * da * rad, r, -g - y, true));
  }
  const pad = (c) => { const o = c.slice(0, MAXP); for (let i = 0; o.length < MAXP; i++) o.push(c[i % c.length]); return o; };
  const list = [round(34.5, 40.8, 0.56), wide(round(36, 42.5, 0.58), 1.16, 0.94, 0.86), emerald, cushion, princess].map(pad);
  // pair planes by direction so facets slide instead of tumbling
  for (let k = 1; k < list.length; k++) {
    const free = [...list[k]], sorted = [];
    for (const p of list[k - 1]) { let b = 0, m = -9; free.forEach((q, i) => { const s = V.dot(p, q); if (s > m) { m = s; b = i; } }); sorted.push(free.splice(b, 1)[0]); }
    list[k] = sorted;
  }
  return list;
})();
// index of refraction, how far apart it carries the colours, what the crystal swallows per unit of depth, the facet
// it lies on (slope, bearing), and its round girdle, if any, as one over the squared half-widths
const FREE = [0.04, 0.04];
const STONES = [
  { n: 2.418, fan: 0.105, soak: [0.030, 0.018, 0.010], lie: [40.8, 90], rim: [1, 1] },
  { n: 1.770, fan: 0.050, soak: [1.75, 1.05, 0.10], lie: [45.05, 90], rim: [1.16 ** -2, 0.86 ** -2] },
  { n: 1.585, fan: 0.040, soak: [1.55, 0.13, 0.80], lie: [46, 90], rim: FREE },
  { n: 1.770, fan: 0.050, soak: [0.05, 1.95, 1.60], lie: [42.5, 90], rim: FREE },
  { n: 2.418, fan: 0.105, soak: [0.02, 0.17, 1.15], lie: [40.93, 90], rim: FREE },
];

const STONE = `
uniform vec4 uP[${MAXP}]; uniform vec2 uRim; const int NP=${MAXP};
float leave(vec3 o,vec3 d,out vec3 n){ float qb=1e6,cb=1.; n=vec3(0.,1.,0.); for(int i=0;i<NP;i++){ vec4 p=uP[i]; float c=dot(p.xyz,d),q=p.w-dot(p.xyz,o); if(c>1e-5&&q*cb<qb*c){ qb=q; cb=c; n=p.xyz; } } float t=max(qb/cb,0.),A=dot(d.xz*d.xz,uRim),B=dot(o.xz*d.xz,uRim),C=dot(o.xz*o.xz,uRim)-1.; if(A>1e-6){ float s=(sqrt(max(B*B-A*C,0.))-B)/A; if(s<t){ t=max(s,0.); vec2 q=(o.xz+d.xz*t)*uRim; n=normalize(vec3(q.x,0.,q.y)); } } return t; }
bool enter(vec3 o,vec3 d,out float t,out vec3 n,out float edge){ float a=-1e9,b=1e9,a2=-1e9; n=vec3(0.); for(int i=0;i<NP;i++){ vec4 p=uP[i]; float c=dot(p.xyz,d),q=p.w-dot(p.xyz,o); if(abs(c)<1e-6){ if(q<0.)return false; continue; } float s=q/c; if(c<0.){ if(s>a){ if(dot(n,p.xyz)<.9999)a2=a; a=s;n=p.xyz; } else if(s>a2&&dot(n,p.xyz)<.9999)a2=s; } else b=min(b,s); }
  float A=dot(d.xz*d.xz,uRim),B=dot(o.xz*d.xz,uRim),C=dot(o.xz*o.xz,uRim)-1.,q=B*B-A*C; if(q<0.||(A<1e-6&&C>0.))return false; if(A>1e-6){ q=sqrt(q); float s=(-B-q)/A; if(s>a){ a2=a; a=s; vec2 w=(o.xz+d.xz*s)*uRim; n=normalize(vec3(w.x,0.,w.y)); } else a2=max(a2,s); b=min(b,(q-B)/A); } t=a; edge=a-a2; return a<b&&a>0.; }
float fres(float ci,float eta){ float s=eta*eta*(1.-ci*ci); if(s>=1.)return 1.; float ct=sqrt(1.-s); float a=(eta*ci-ct)/(eta*ci+ct),b=(ci-eta*ct)/(ci+eta*ct); return .5*(a*a+b*b); }
`;
// k runs from violet (0) to red (1); the average over k is white
const SPEC = `
vec3 spec(float k){ return (clamp(1.5-abs(4.*k-vec3(3.,2.,1.)),0.,1.)+vec3(.30,0.,.10)*smoothstep(.22,.0,k))*vec3(1.98,2.,2.08); }`;
// The studio, folded into a square
const SKY = `
vec3 unfold(vec2 u){ u=u*2.-1.; vec2 p=vec2(u.x+u.y,u.x-u.y)*.5; return normalize(vec3(p.x,1.-abs(p.x)-abs(p.y),p.y)); }
vec2 fold(vec3 d){ vec2 p=d.xz/(abs(d.x)+abs(d.y)+abs(d.z)); return vec2(p.x+p.y,p.x-p.y)*.5+.5; }`;
const LEDS = 34, SPAN = 8, REACH = 1.32;

export default class Diamond {
  constructor(env) {
    const T = env.tier;
    this.env = env; this.maxPixels = [0.34e6, 0.9e6, 2.2e6][T];
    const split = [2, 3, 3][T], bounce = [6, 8, 9][T];
    this.photons = [96, 220, 400][T]; this.cs = [384, 640, 1024][T]; this.es = [384, 768, 1024][T];
    // Soft boxes make the broad white and black of the facets. Small hard lamps, kept apart in the fourth channel, make the fire.
    this.sky = env.program(HEAD + COMMON + SKY + `uniform float uN; uniform vec4 uLed[${LEDS}]; out vec4 o;
      float box(vec3 d,vec3 c,vec3 u,vec2 s){ vec3 v=normalize(cross(c,u)); u=cross(v,c); float k=dot(d,c); if(k<=0.)return 0.; vec3 p=d/k; vec2 q=vec2(dot(p,u),dot(p,v)),e=abs(q)-s; float w=3./uN; return smoothstep(w,-w,max(e.x,e.y))*(.16+1.05*exp(-dot(q/s,q/s)*1.5)); }
      void main(){ vec3 d=unfold(gl_FragCoord.xy/uN); float f=0.; vec3 c=mix(vec3(.010,.012,.017),vec3(.026,.031,.044),d.y);
        c+=box(d,normalize(vec3(-.30,.86,.46)),vec3(1.,0.,.25),vec2(.60,.26))*vec3(4.6,4.9,5.4);
        c+=box(d,normalize(vec3(.88,.40,.36)),vec3(0.,1.,0.),vec2(.62,.045))*vec3(11.,9.6,7.8);
        c+=box(d,normalize(vec3(-.93,.34,.24)),vec3(0.,1.,0.),vec2(.55,.08))*vec3(4.0,5.3,7.4);
        c+=box(d,normalize(vec3(.25,.50,-.86)),vec3(1.,0.,.1),vec2(.75,.10))*vec3(5.2,5.8,6.8);
        for(int i=0;i<${LEDS};i++){ vec4 s=uLed[i]; float r=mix(.011,.022,fract(s.w*7.7)),m=length(d-s.xyz); if(m<r*1.4)f+=smoothstep(r*1.2,r*.8,m)*mix(26.,90.,s.w*s.w); }
        o=vec4(c,f); }`);
    // Light on the table: the lamp, cut out by the stone, and then every photon that came through it.
    this.lit = env.program(HEAD + COMMON + STONE + `uniform mat3 uM; uniform vec3 uLamp,uAt; uniform float uN,uSeed; out vec4 o; void main(){ vec2 g=gl_FragCoord.xy+hash22(gl_FragCoord.xy+uSeed*7.1)-.5; vec3 P=vec3((g/uN-.5)*${SPAN}.,0.).xzy,j=(hash32(gl_FragCoord.xy+uSeed*3.3)-.5)*.075,L=normalize(uLamp+j),n; float t,e; bool s=enter((P-uAt)*uM,L*uM,t,n,e); float r=dot(P.xz,P.xz); o=vec4(vec3(s?0.:uLamp.y*exp(-r*.055)),1.); }`);
    this.trace = env.program(HEAD + COMMON + STONE + `uniform mat3 uM; uniform vec3 uLamp,uAt; uniform float uSeed,uIdx,uFan; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
      void main(){ vec2 g=floor(gl_FragCoord.xy); vec3 h=hash32(g+uSeed*vec2(17.3,31.7)); float ph=6.2831853*h.x,rr=sqrt(h.y)*${REACH},k=h.z,eta=uIdx+uFan*(.5-k)*1.6,t,e,l=0.; vec3 L=normalize(uLamp+(hash32(g+uSeed*9.7)-.5)*.03),u=normalize(cross(L,vec3(0.,1.,.01))),v=cross(u,L),n; a=b=vec4(0.);
        vec3 O=(L*4.+(u*cos(ph)+v*sin(ph))*rr)*uM,d=-L*uM; if(!enter(O,d,t,n,e))return; vec3 p=O+d*t; float c=-dot(d,n);
        if(hash12(g+uSeed*5.1+.5)<fres(c,1./eta)){ a=vec4(uM*p+uAt,1e-3); b=vec4(uM*reflect(d,n),k); return; }
        vec3 q=refract(d,n,1./eta); for(int i=0;i<10;i++){ vec3 m; t=leave(p,q,m); l+=t; p+=q*t; float R=fres(dot(q,m),eta); if(hash12(g+vec2(float(i)*7.3+2.,uSeed*3.1))>=R){ a=vec4(uM*p+uAt,l); b=vec4(uM*refract(q,-m,eta),k); return; } q=reflect(q,-m); p-=m*1e-4; } }`);
    this.land = env.program(HEAD + `in vec3 vC; out vec4 o; void main(){ vec2 q=gl_PointCoord-.5; o=vec4(vC*exp(-dot(q,q)*9.),1.); }`, HEAD + SPEC + `uniform sampler2D uA,uB; uniform vec3 uSoak; uniform float uPt,uGain; out vec3 vC;
      void main(){ int w=textureSize(uA,0).x; ivec2 c=ivec2(gl_VertexID%w,gl_VertexID/w); vec4 a=texelFetch(uA,c,0),b=texelFetch(uB,c,0); gl_Position=vec4(3.,3.,0.,1.); gl_PointSize=1.; vC=vec3(0.); if(a.w<=0.||b.y>-.03)return; vec2 f=(a.xyz-b.xyz*(a.y/b.y)).xz/${SPAN}.; if(max(abs(f.x),abs(f.y))>.5)return; gl_Position=vec4(f*2.,0.,1.); gl_PointSize=uPt; vC=spec(b.w)*exp(-uSoak*a.w)*uGain; }`);
    this.keep = env.program(HEAD + `uniform sampler2D uOld,uNew; uniform vec2 uR; uniform float uA; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; o=mix(sane(texture(uOld,u),3e3),sane(texture(uNew,u),3e3),uA); }`);
    this.shade = env.program(HEAD + COMMON + STONE + SPEC + SKY + `
      uniform sampler2D uCaus,uSky; uniform vec2 uR,uOff,uJit; uniform vec3 uCam,uAt,uSoak; uniform mat3 uView,uM; uniform float uF,uIdx,uFan,uSeed; out vec4 o; const float S=${split}.;
      vec3 boxes(vec3 d,float lod){ return textureLod(uSky,fold(d),lod).rgb; }
      vec3 env(vec3 d){ vec4 e=textureLod(uSky,fold(d),0.); return e.rgb+e.a*mix(vec3(1.02,.92,.80),vec3(.86,.94,1.10),smoothstep(-.5,.5,d.x)); }
      // black lacquer under the lamp
      vec3 table(vec3 p,float lod){ vec2 u=p.xz/${SPAN}.+.5; float r2=dot(p.xz,p.xz),in1=1.-smoothstep(.40,.5,max(abs(u.x-.5),abs(u.y-.5))); vec3 q=textureLod(uCaus,u,lod+2.6).rgb,k=mix(q,textureLod(uCaus,u,lod).rgb,smoothstep(.12,1.1,max(q.r,max(q.g,q.b))))*in1; return vec3(.0105,.0112,.0135)*(k*vec3(2.5,2.45,2.35)+vec3(.10,.12,.17)*exp(-r2*.05)*(1.-.75*exp(-r2*1.1))); }
      vec3 room(vec3 p,vec3 d){ if(d.y<.002){ float t=p.y/max(-d.y,.004); return table(p+d*t,1.5)*exp(-t*.04)+vec3(.0012,.0014,.0019); } return env(d); }
      // One path through the stone. At every facet it meets, what leaks out fans into colours.
      vec3 inside(vec3 p,vec3 d,vec3 n,int B,float j){ vec3 v=refract(d,n,1./uIdx),c=vec3(0.),K=vec3(1.); float w=1.;
        for(int i=0;i<B;i++){ vec3 m; float t=leave(p,v,m); p+=v*t; K*=exp(-uSoak*t); float ci=dot(v,m),R=fres(ci,uIdx); vec3 W=uM*p+uAt;
          for(int k=0;k<${split};k++){ float x=(float(k)+fract(j+float(i)*.382))/S,eta=uIdx+uFan*(.5-x)*1.6,r=fres(ci,eta); if(r<1.)c+=w*(1.-r)*K*room(W,uM*refract(v,-m,eta))*spec(x); }
          w*=R; if(w<.012)break; v=reflect(v,-m); p-=m*1e-4; }
        return c/S+w*K*vec3(.02,.023,.03); }
      vec3 stone(vec3 O,vec3 d,float t,vec3 n,float edge,int B,float j){ vec3 p=O+d*t; float R=fres(-dot(d,n),1./uIdx); vec3 W=uM*p+uAt,r=uM*reflect(d,n); return R*(r.y>0.?boxes(r,0.):room(W,r))+(1.-R)*inside(p,d,n,B,j)+.010*exp(-edge*260.); }
      bool gem=false;
      vec3 look(vec2 f,float j){ vec2 uv=(f*2.-uR)/min(uR.x,uR.y)-uOff; vec3 D=normalize(uView*vec3(uv*uF,1.)),O=(uCam-uAt)*uM,d=D*uM,n; float b=dot(O,d),q=b*b-dot(O,O)+1.9,t,e;
        if(q>0.&&enter(O,d,t,n,e)){ gem=true; return stone(O,d,t,n,e,${bounce},j); }
        vec3 back=(vec3(.0040,.0048,.0068)+vec3(.022,.027,.038)*exp(-dot(uv*vec2(.55,1.),uv*vec2(.55,1.))*1.1)); if(D.y>-.004)return back;
        float k=-uCam.y/D.y; vec3 P=uCam+D*k,r=vec3(D.x,-D.y,D.z); float fr=.042+.958*pow(1.-r.y,5.);
        vec3 c=table(P,clamp(abs(k-length(uCam))*.45-.2,0.,4.)),O2=(P-uAt)*uM,d2=r*uM; float b2=dot(O2,d2),q2=b2*b2-dot(O2,O2)+1.9;
        if(q2>0.&&b2<0.&&enter(O2,d2,t,n,e))c+=fr*1.7*min(stone(O2,d2,t,n,e,5,j),vec3(9.)); else c+=fr*boxes(r,6.)*.16;
        return mix(back,c,exp(-max(k-5.5,0.)*.16)); }
      void main(){ float j=fract(ign(gl_FragCoord.xy)+uSeed*.61803399); vec2 f=gl_FragCoord.xy+uJit; vec3 c=look(f,j); ${T === 2 ? 'if(gem){ vec3 e=look(f+vec2(.5,.5),fract(j+.5)); c=(c/(1.+max(c.r,max(c.g,c.b)))+e/(1.+max(e.r,max(e.g,e.b))))*.5; c/=max(1.-max(c.r,max(c.g,c.b)),.012); }' : ''} o=vec4(min(c,vec3(80.)),1.); }`);
    // Successive frames look through slightly shifted pixels; blending them smooths every edge.
    this.fuse = env.program(HEAD + `uniform sampler2D uOld,uNew; uniform vec2 uR; uniform float uK; out vec4 o; vec3 c(vec3 v){ return v/(1.+max(v.r,max(v.g,v.b))); } void main(){ ivec2 p=ivec2(gl_FragCoord.xy),n=ivec2(uR)-1; vec3 a=c(texelFetch(uNew,p,0).rgb),m=vec3(0.),s=vec3(0.); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 q=c(texelFetch(uNew,clamp(p+ivec2(x,y),ivec2(0),n),0).rgb); m+=q; s+=q*q; } m/=9.; s=sqrt(max(s/9.-m*m,0.)); vec3 h=c(sane(texelFetch(uOld,p,0),90.).rgb); h=clamp(h,m-s*1.4,m+s*1.4); a=mix(h,a,uK); o=vec4(a/max(1.-max(a.r,max(a.g,a.b)),.012),1.); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; out vec4 o; vec3 film(vec3 c){ float m=max(c.r,max(c.g,c.b)); return mix(aces(c),c/max(m,1e-4)*aces(vec3(m)).x,.45); }
      void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.018; vec2 v=u-.5; c*=1.-dot(v,v)*.6; o=vec4(dither(toSRGB(film(c*1.05)),gl_FragCoord.xy),1.); }`);
    this.bloom = new Bloom(env, 6);
    this.env1 = env.target(this.es, this.es, 'rgba16', { mip: true });
    this.path = env.target(this.photons, this.photons, ['rgba32', 'rgba32'], { filter: 'nearest' });
    this.hit = env.target(this.cs, this.cs, 'rgba16'); this.floor = env.pair(this.cs, this.cs, 'rgba16', { mip: true });
    this.kind = 0; this.from = { ...STONES[0], cut: cuts[0] }; this.to = this.from; this.m = 1; this.rest(0); this.w = [0, 0, 0]; this.zoom = 0; this.z = 0; this.n = 0; this.eye = 0.66;
  }
  // lying on one of its lower facets, face turned to the eye
  rest(yaw) {
    const [g, z] = this.to.lie.map((v) => v * rad), a = [-Math.sin(g) * Math.cos(z), Math.cos(g), -Math.sin(g) * Math.sin(z)], b = V.norm(V.sub([0, 1, 0], V.mul(a, a[1]))), c = V.cross(a, b);
    this.home = V.mm3(V.rot([0, 1, 0], yaw), [c[0], a[0], b[0], c[1], a[1], b[1], c[2], a[2], b[2]]); if (!this.rot) this.rot = this.home;
  }
  resize(w, h) { const { env } = this; env.free(this.hdr, ...(this.acc ? [this.acc] : [])); this.hdr = env.target(w, h, 'rgba16'); this.acc = env.pair(w, h, 'rgba16'); this.bloom.resize(w, h); this.fresh = 1; }
  now() { const u = this.m * this.m * (3 - 2 * this.m), { from: a, to: b } = this, L = (x, y) => lerp(x, y, u); return { rim: a.rim.map((x, i) => L(x, b.rim[i])), n: L(a.n, b.n), fan: L(a.fan, b.fan), soak: a.soak.map((x, i) => L(x, b.soak[i])), cut: a.cut.map((p, i) => { const q = b.cut[i], n = V.norm([0, 1, 2].map((k) => L(p[k], q[k]) + 1e-5)); return [...n, L(p[3], q[3])]; }) }; }
  next() { this.from = this.now(); this.kind = (this.kind + 1) % STONES.length; this.to = { ...STONES[this.kind], cut: cuts[this.kind] }; this.m = 0; }
  // How far the stone reaches in direction g: slide down along facets and edges until nothing leads further
  reach(P, g) {
    let x = [0, 0, 0]; const A = [];
    for (let step = 0; step < 60; step++) {
      let d = g; if (A.length === 1) d = V.sub(g, V.mul(A[0], V.dot(g, A[0]))); else if (A.length === 2) { const e = V.norm(V.cross(A[0], A[1])); d = V.mul(e, V.dot(g, e)); } else if (A.length >= 3) d = [0, 0, 0];
      if (Math.hypot(...d) < 1e-5) { // at rest: is every facet holding it up?
        let worst = -1, low = -1e-6; if (A.length === 3) { const D = V.dot(A[0], V.cross(A[1], A[2])) || 1e-9, l = [V.dot(g, V.cross(A[1], A[2])) / D, V.dot(g, V.cross(A[2], A[0])) / D, V.dot(g, V.cross(A[0], A[1])) / D]; l.forEach((v, i) => { if (v < low) { low = v; worst = i; } }); }
        if (worst < 0) break; A.splice(worst, 1); continue;
      }
      let t = 1e9, hit = null; for (const p of P) { const c = V.dot(p, d); if (c > 1e-7) { const s = Math.max(0, (p[3] - V.dot(p, x)) / c); if (s < t && !A.some((q) => V.dot(q, p) > 0.99999)) { t = s; hit = p; } } }
      if (!hit) break; x = V.add(x, V.mul(d, t)); A.push([hit[0], hit[1], hit[2]]);
    }
    return V.dot(x, g);
  }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, gl = env.gl, asp = w / h, narrow = asp < 0.8;
    this.zoom = clamp(this.zoom + input.zoom, -0.35, 1.1); this.z = lerp(this.z, this.zoom, ease(4, dt));
    const e = 0.40, far = (narrow ? 7.4 : 6.6) * Math.exp(-this.z * 0.5), look = [0, this.eye, 0], cam = V.add(look, [0, Math.sin(e) * far, Math.cos(e) * far]), view = V.look(cam, look);
    if (input.taps.length) { this.next(); sound.hit(input.taps[0].x); }
    const moving = this.m < 1; this.m = Math.min(1, this.m + dt / 1.6); if (moving || !this.stone) { this.stone = this.now(); this.planes = new Float32Array(this.stone.cut.flat());
      this.hull = [...this.stone.cut, ...Array.from({ length: 32 }, (_, i) => { const a = i * T2 / 32, n = [Math.cos(a) * this.stone.rim[0] ** 0.5, 0, Math.sin(a) * this.stone.rim[1] ** 0.5], l = Math.hypot(...n); return [n[0] / l, 0, n[2] / l, 1 / l]; })]; }
    // a finger rolls it; left alone, it lies down again and turns slowly from side to side
    if (input.down) { const k = 2.8 / Math.max(dt, 0.004), a = V.add(V.mul(view.slice(0, 3), -input.dy * k), V.mul([0, 1, 0], input.dx * k * Math.max(asp, 0.7))); this.w = this.w.map((v, i) => lerp(v, clamp(a[i], -14, 14), 0.4)); this.calm = 0; }
    else { this.w = this.w.map((v) => lerp(v, 0, ease(1.3, dt))); this.calm = Math.min(1, (this.calm ?? 1) + (input.idle > 2.5 ? dt * 0.4 : 0)); }
    const s = Math.hypot(...this.w); if (s > 1e-4) this.rot = V.mm3(V.rot(this.w, s * dt), this.rot);
    this.rest(0.42 * Math.sin(t * 0.21) + 0.1);
    if (this.calm > 0) { // turn towards the resting pose along the shortest way
      const q = V.mm3(this.home, V.t3(this.rot)), c = clamp((q[0] + q[4] + q[8] - 1) / 2, -1, 1), a = Math.acos(c); if (a > 1e-4) { const ax = a > 3.1 ? [0, 1, 0] : [q[5] - q[7], q[6] - q[2], q[1] - q[3]]; this.rot = V.mm3(V.rot(ax, a * ease(3.2 * this.calm, dt)), this.rot); } }
    { const y = V.norm(this.rot.slice(3, 6)), x = V.norm(V.cross(y, this.rot.slice(6, 9))), z = V.cross(x, y); this.rot = [...x, ...y, ...z]; }
    const at = [0, this.reach(this.hull, V.m3(V.t3(this.rot), [0, -1, 0])), 0]; this.eye = lerp(this.eye, at[1] * 0.97, ease(2.5, dt));
    if (!this.lamps) { // the studio stands still, so it is drawn once
      this.lamps = true; const led = Array.from({ length: LEDS }, (_, i) => { const y = 0.16 + 0.80 * ((i * 0.618 + 0.31) % 1), x = Math.abs(Math.sin(i * 91.7) * 43758.5453) % 1, a = i * 2.39996 + 0.6 * x, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r, x]; }).flat();
      env.pass(this.sky, this.env1, { uN: this.es, uLed: led }); gl.bindTexture(gl.TEXTURE_2D, this.env1.tex); gl.generateMipmap(gl.TEXTURE_2D);
    }
    const lamp = V.norm([-0.52, 0.66, -0.54]), N = this.photons, seed = (this.n++ % 512) + 1, K = { uP: this.planes, uRim: this.stone.rim, uM: this.rot, uAt: at, uLamp: lamp, uIdx: this.stone.n, uFan: this.stone.fan, uSoak: this.stone.soak, uSeed: seed };
    env.pass(this.trace, this.path, K); env.pass(this.lit, this.hit, { ...K, uN: this.cs });
    const pt = Math.max(2, this.cs / 512 * [3.6, 2.6, 2][env.tier]); env.bind(this.hit); env.blend('add'); this.land.use({ ...K, uA: this.path.all[0], uB: this.path.all[1], uPt: pt, uGain: 2.6 * Math.PI * REACH ** 2 / (N * N) / ((SPAN / this.cs) ** 2 * pt * pt * 0.326) }); gl.drawArrays(gl.POINTS, 0, N * N); env.blend(null);
    const spin = s + (moving ? 1 : 0), keep = this.n < 3 ? 1 : clamp([0.05, 0.05, 0.06][env.tier] + spin * 0.10, 0, 0.5);
    env.pass(this.keep, this.floor.b, { uOld: this.floor.a.tex, uNew: this.hit.tex, uR: [this.cs, this.cs], uA: keep }); this.floor.swap(); gl.bindTexture(gl.TEXTURE_2D, this.floor.a.tex); gl.generateMipmap(gl.TEXTURE_2D);
    const J = [[0, 0], [-0.25, 0.17], [0.25, -0.17], [-0.38, -0.28], [0.12, 0.39], [-0.12, -0.39], [0.38, 0.28], [0.31, 0.06]][seed % 8];
    env.pass(this.shade, this.hdr, { ...K, uCam: cam, uView: view, uF: narrow ? 0.235 : 0.205, uOff: narrow ? [0, 0.12] : [0, 0.02], uJit: J, uCaus: this.floor.a.tex, uSky: this.env1.tex, uR: [w, h] });
    env.pass(this.fuse, this.acc.b, { uOld: this.acc.a.tex, uNew: this.hdr.tex, uR: [w, h], uK: this.fresh > 0 ? 1 : clamp(0.22 + spin * 0.35, 0, 0.8) }); this.acc.swap(); this.fresh--;
    env.pass(this.final, null, { uT: this.acc.a.tex, uB: this.bloom.run(this.acc.a), uR: [w, h] });
  }
}
