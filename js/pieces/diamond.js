import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';

// A stone is just a list of cutting planes (n, d), n.x <= d. Because it is
// convex, tracing a ray through it is a loop over planes, and morphing between
// cuts is interpolation of those planes.
const MAXP = 73, rad = Math.PI / 180;
const cuts = (() => {
  const P = (ang, az, d, down) => { const s = Math.sin(ang * rad), c = Math.cos(ang * rad); return [s * Math.cos(az), down ? -c : c, s * Math.sin(az), d]; };
  // plane at angle `ang` from horizontal, azimuth az, passing through radius r at height y
  const thru = (ang, az, r, y, down) => P(ang, az, Math.sin(ang * rad) * r + (down ? -1 : 1) * Math.cos(ang * rad) * y, down);
  const T = Math.PI * 2, g = 0.025, brilliant = [], emerald = [], trillion = [], rose = [];
  const yT = g + (1 - 0.56) * Math.tan(34.5 * rad);
  brilliant.push([0, 1, 0, yT]);
  for (let i = 0; i < 8; i++) { const a = i * T / 8; brilliant.push(thru(34.5, a, 1, g), thru(23, a + T / 16, 0.56 * Math.cos(T / 16), yT), thru(40.75, a, 1, -g, true)); }
  for (let i = 0; i < 16; i++) { const a = (i + 0.5) * T / 16, r = Math.cos(T / 32); brilliant.push(thru(42, a, r, g), thru(42.3, a, r, -g, true), [Math.cos(a), 0, Math.sin(a), r]); }
  // step cut: rectangle with clipped corners, three terraces above, three below
  emerald.push([0, 1, 0, 0.36]);
  for (let i = 0; i < 8; i++) {
    const a = i * T / 8, r = i % 2 ? 0.98 : i % 4 ? 0.74 : 1.08;
    emerald.push([Math.cos(a), 0, Math.sin(a), r], thru(48, a, r, g), thru(38, a, r - 0.11, g + 0.125), thru(26, a, r - 0.25, g + 0.235));
    const k = r / 0.98; emerald.push(thru(56, a, r, -g, true), thru(45, a, r - 0.16 * k, -g - 0.24, true), thru(36, a, r - 0.40 * k, -g - 0.48, true));
  }
  // trillion: a triangle with bowed sides, twelve facets to a ring
  trillion.push([0, 1, 0, 0.40]);
  for (let i = 0; i < 12; i++) {
    const a = T / 4 + Math.floor(i / 4) * T / 3 + (i % 4 - 1.5) * 0.38, r = 1.72 - 0.86 * Math.cos((i % 4 - 1.5) * 0.38), e = i % 4 === 1 || i % 4 === 2;
    trillion.push([Math.cos(a), 0, Math.sin(a), r], thru(e ? 36 : 43, a, r, g), thru(e ? 25 : 29, a, r - 0.20, g + 0.155), thru(e ? 39 : 43, a, r, -g, true), thru(e ? 33 : 37, a, r - 0.30, -g - 0.265, true));
  }
  // rose cut double dome
  const rows = [[12, 0], [36, 0.5], [60, 0], [82, 0.5]];
  for (const [ang, o] of rows) for (let i = 0; i < 9; i++) { const a = (i + o) * T / 9; rose.push(P(ang, a, 0.80 + 0.04 * Math.sin(ang * rad)), P(ang, a, 0.80 + 0.04 * Math.sin(ang * rad), true)); }
  const pad = (c) => { const o = c.slice(0, MAXP); for (let i = 0; o.length < MAXP; i++) o.push(c[i % c.length]); return o; };
  const list = [brilliant, emerald, trillion, rose].map(pad);
  // pair planes by direction so facets slide instead of tumbling
  for (let k = 1; k < list.length; k++) {
    const free = [...list[k]], out = [];
    for (const p of list[k - 1]) { let b = 0, m = -9; free.forEach((q, i) => { const s = V.dot(p, q); if (s > m) { m = s; b = i; } }); out.push(free.splice(b, 1)[0]); }
    list[k] = out;
  }
  return list;
})();

const STONE = `
uniform vec4 uP[${MAXP}]; const int NP=${MAXP};
float leave(vec3 o,vec3 d,out vec3 n){ float qb=1e6,cb=1.; n=vec3(0.,1.,0.); for(int i=0;i<NP;i++){ vec4 p=uP[i]; float c=dot(p.xyz,d),q=p.w-dot(p.xyz,o); if(c>1e-5&&q*cb<qb*c){ qb=q; cb=c; n=p.xyz; } } return max(qb/cb,0.); }
bool enter(vec3 o,vec3 d,out float t,out vec3 n,out float edge){ float a=-1e9,b=1e9,a2=-1e9; n=vec3(0.); for(int i=0;i<NP;i++){ vec4 p=uP[i]; float c=dot(p.xyz,d),q=p.w-dot(p.xyz,o); if(abs(c)<1e-6){ if(q<0.)return false; continue; } float s=q/c; if(c<0.){ if(s>a){ if(dot(n,p.xyz)<.9999)a2=a; a=s;n=p.xyz; } else if(s>a2&&dot(n,p.xyz)<.9999)a2=s; } else b=min(b,s); } t=a; edge=a-a2; return a<b&&a>0.; }
float fres(float ci,float eta){ float s=eta*eta*(1.-ci*ci); if(s>=1.)return 1.; float ct=sqrt(1.-s); float a=(eta*ci-ct)/(eta*ci+ct),b=(ci-eta*ct)/(ci+eta*ct); return .5*(a*a+b*b); }
`;
// k runs from violet (0) to red (1)
const SPEC = `
vec3 spec(float k){ return clamp(1.5-abs(4.*k-vec3(3.,2.,1.)),0.,1.)+vec3(.30,0.,.10)*smoothstep(.22,.0,k); }`;
// The room above the table, folded into a square: a dark hall with small hard lamps, which make fire, and a few dim panels, which give the facets their greys.
const SKY = `
vec3 unfold(vec2 u){ u=u*2.-1.; vec2 p=vec2(u.x+u.y,u.x-u.y)*.5; return normalize(vec3(p.x,1.-abs(p.x)-abs(p.y),p.y)); }
vec2 fold(vec3 d){ vec2 p=d.xz/(abs(d.x)+abs(d.y)+abs(d.z)); return vec2(p.x+p.y,p.x-p.y)*.5+.5; }`;

export default class Diamond {
  constructor(env) {
    const T = env.tier;
    this.env = env; this.maxPixels = [0.32e6, 0.8e6, 2.3e6][T];
    const bounce = [5, 7, 8][T], split = [3, 4, 5][T];
    this.photons = [72, 128, 224][T]; this.rays = [1600, 5200, 14000][T]; this.cs = [384, 640, 1024][T]; this.es = [256, 512, 768][T];
    this.sky = env.program(HEAD + COMMON + SKY + `uniform float uN; out vec4 o;
      float box(vec3 d,vec3 c,vec3 u,vec2 s,float e){ vec3 v=normalize(cross(c,u)); u=cross(v,c); float k=dot(d,c); if(k<=0.)return 0.; vec3 p=d/k; vec2 q=abs(vec2(dot(p,u),dot(p,v)))-s; return smoothstep(e,-e,max(q.x,q.y)); }
      void main(){ vec3 d=unfold(gl_FragCoord.xy/uN); vec3 c=mix(vec3(.006,.007,.014),vec3(.016,.020,.036),smoothstep(0.,1.,d.y));
        c+=box(d,normalize(vec3(-.55,.70,-.40)),vec3(.5,.1,-.8),vec2(.55,.20),.10)*vec3(.56,.62,.78);
        c+=box(d,normalize(vec3(.80,.50,-.30)),vec3(.3,0.,1.),vec2(.70,.07),.05)*vec3(1.15,1.,.86);
        c+=box(d,normalize(vec3(-.10,1.,-.55)),vec3(1.,0.,.3),vec2(.34,.10),.08)*vec3(.62,.68,.84);
        for(int i=0;i<72;i++){ float f=float(i); vec3 h=hash32(vec2(f*3.7+1.,9.)); float y=mix(.10,.985,fract(f*.618+.31)),a=f*2.39996+.7*h.x; vec3 s=vec3(cos(a)*sqrt(1.-y*y),y,sin(a)*sqrt(1.-y*y)); float r=mix(.012,.040,h.y*h.y),m=acos(clamp(dot(d,s),-1.,1.));
          c+=smoothstep(r*1.25,r*.75,m)*mix(14.,60.,h.z*h.z)*mix(vec3(1.,.86,.68),vec3(.80,.90,1.10),fract(h.z*7.3)); }
        o=vec4(c,1.); }`);
    const ROOM = `
      uniform sampler2D uCaus,uSky; uniform vec3 uLamp,uAim; uniform mat3 uM; uniform float uFloor,uRad;
      vec3 table(vec3 p,float lod){ float r2=dot(p.xz,p.xz); vec2 u=p.xz/9.+.5; float in1=step(max(abs(u.x-.5),abs(u.y-.5)),.5); vec3 k=textureLod(uCaus,u,lod).rgb*in1; return vec3(.0030,.0036,.0064)*(.25+1.9*exp(-r2*.10))*(1.-.8*exp(-r2*1.3))+k*.32; }
      vec3 room(vec3 o,vec3 d){ vec3 c; if(d.y<0.){ float t=(uFloor-o.y)/min(d.y,-.004); c=table(o+d*t,2.)*exp(-t*.05); }
        else { c=textureLod(uSky,fold(d),0.).rgb; vec3 q=o-uAim; q-=uLamp*dot(q,uLamp); c+=smoothstep(.9988,.9996,dot(d,uLamp))*smoothstep(uRad*1.1,uRad*.8,length(q))*vec3(420.); } return c; }`;
    this.shade = env.program(HEAD + COMMON + STONE + SPEC + SKY + ROOM + `
      uniform sampler2D uNoise; uniform vec2 uR,uOff; uniform vec3 uCam; uniform mat3 uView; uniform float uF,uIn,uT; out vec4 o;
      const float S=${split}.;
      vec3 inside(vec3 p,vec3 d,vec3 n,int B){ // one path through the stone; at every facet it meets, what leaks out fans into colours
        vec3 v=refract(d,n,1./2.43),c=vec3(0.); float w=1.;
        for(int i=0;i<B;i++){ vec3 m; float t=leave(p,v,m); p+=v*t; float ci=dot(v,m),R=fres(ci,2.43); vec3 W=uM*p;
          for(int k=0;k<${split};k++){ float x=(float(k)+.5)/S,eta=mix(2.53,2.35,x),r=fres(ci,eta); if(r<1.)c+=w*(1.-r)*room(W,uM*refract(v,-m,eta))*spec(x); }
          w*=R; if(w<.02)break; v=reflect(v,-m); p-=m*1e-4; }
        return c*(2.6/S)+w*vec3(.014,.016,.026); }
      vec3 stone(vec3 O,vec3 d,float t,vec3 n,float edge,int B){ vec3 p=O+d*t; float R=fres(-dot(d,n),1./2.43); return R*room(uM*p,uM*reflect(d,n))+(1.-R)*inside(p,d,n,B)+.05*exp(-edge*170.)*vec3(.8,.9,1.2); }
      bool gem=false;
      vec4 look(vec2 f){ vec2 uv=(f*2.-uR)/min(uR.x,uR.y)-uOff; vec3 D=normalize(uView*vec3(uv*uF,1.)),O=uCam*uM,d=D*uM,n,c; float b=dot(O,d),q=b*b-dot(O,O)+1.75,t,e;
        if(q>0.&&enter(O,d,t,n,e)){ gem=true; return vec4(stone(O,d,t,n,e,${bounce}),t); }
        if(D.y>-.004)return vec4(vec3(.0001),60.);
        float k=(uFloor-uCam.y)/D.y; vec3 P=uCam+D*k,N=normalize(vec3((texture(uNoise,P.xz*.7).rg-.5)*.010,1.).xzy),r=reflect(D,N); float fr=.045+.955*pow(1.-max(r.y,0.),5.);
        c=table(P,clamp(abs(k-length(uCam))*.75-.4,0.,4.)); vec3 O2=P*uM,d2=r*uM; float b2=dot(O2,d2),q2=b2*b2-dot(O2,O2)+1.75;
        if(q2>0.&&b2<0.&&enter(O2,d2,t,n,e))c+=fr*2.2*exp(-max(t-.1,0.)*.45)*min(stone(O2,d2,t,n,e,4),vec3(14.)); else c+=fr*vec3(.012,.014,.022);
        return vec4(c*exp(-max(k-7.,0.)*.10),k); }
      void main(){ vec4 h=${T === 2 ? `look(gl_FragCoord.xy+vec2(-.25,.25)); if(gem){ vec4 g=look(gl_FragCoord.xy+vec2(.25,-.25)); h=vec4((h.rgb/(1.+max(h.r,max(h.g,h.b)))+g.rgb/(1.+max(g.r,max(g.g,g.b))))*.5,min(h.a,g.a)); h.rgb/=max(1.-max(h.r,max(h.g,h.b)),.016); }` : 'look(gl_FragCoord.xy);'}
        /* the white beam: chord of a thin cylinder of lit haze, up to the facet it strikes */
        vec2 uv=(gl_FragCoord.xy*2.-uR)/min(uR.x,uR.y)-uOff; vec3 D=normalize(uView*vec3(uv*uF,1.)),w=uCam-uAim; float b=dot(D,uLamp),d0=dot(D,w),e0=dot(uLamp,w),den=max(1.-b*b,1e-3),t=(b*e0-d0)/den,s=(e0-b*d0)/den; vec3 x=w+D*t-uLamp*s; float r2=dot(x,x)/(uRad*uRad);
        if(t>0.&&t<h.a&&s>uIn){ float z=texture(uNoise,vec2(s*.12-uT*.006,r2*.03+uT*.01)).r; h.rgb+=vec3(1.,1.02,1.08)*(exp(-r2*2.8)*3.+exp(-sqrt(r2)*.55)*.055)*(.45+1.1*z)*smoothstep(uIn+9.,uIn+.2,s)/sqrt(den); }
        o=vec4(min(h.rgb,vec3(60.)),h.a); }`);
    // Photons. Each one enters with the beam, then at every facet either leaves or bounces, by chance, in the proportion Fresnel gives.
    this.trace = env.program(HEAD + COMMON + STONE + `uniform mat3 uM; uniform vec3 uLamp,uAim; uniform float uSeed,uRad; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
      void main(){ vec2 g=floor(gl_FragCoord.xy); vec3 h=hash32(g+uSeed*vec2(17.3,31.7)); float ph=6.2831853*h.x,rr=sqrt(h.y)*uRad,k=h.z,eta=mix(2.68,2.24,k),t,e; vec3 u=normalize(cross(uLamp,vec3(0.,1.,.01))),v=cross(u,uLamp),n; a=b=vec4(0.);
        vec3 O=(uAim+uLamp*4.+(u*cos(ph)+v*sin(ph))*rr)*uM,d=-uLamp*uM; if(!enter(O,d,t,n,e))return; vec3 p=O+d*t; float c=-dot(d,n);
        if(hash12(g+uSeed*5.1+.5)<fres(c,1./eta)){ a=vec4(uM*p,1.); b=vec4(uM*reflect(d,n),k); return; }
        vec3 q=refract(d,n,1./eta); for(int i=0;i<9;i++){ vec3 m; t=leave(p,q,m); p+=q*t; float R=fres(dot(q,m),eta); if(hash12(g+vec2(float(i)*7.3+2.,uSeed*3.1))>=R){ a=vec4(uM*p,1.); b=vec4(uM*refract(q,-m,eta),k); return; } q=reflect(q,-m); p-=m*1e-4; } }`);
    this.land = env.program(HEAD + `in vec3 vC; out vec4 o; void main(){ vec2 q=gl_PointCoord-.5; o=vec4(vC*exp(-dot(q,q)*9.),1.); }`, HEAD + SPEC + `uniform sampler2D uA,uB; uniform float uFloor,uPt,uGain; out vec3 vC;
      void main(){ int w=textureSize(uA,0).x; ivec2 c=ivec2(gl_VertexID%w,gl_VertexID/w); vec4 a=texelFetch(uA,c,0),b=texelFetch(uB,c,0); gl_Position=vec4(3.,3.,0.,1.); gl_PointSize=1.; vC=vec3(0.); if(a.w<.5||b.y>-.03)return; vec2 f=(a.xyz+b.xyz*((uFloor-a.y)/b.y)).xz/9.; if(max(abs(f.x),abs(f.y))>.5)return; gl_Position=vec4(f*2.,0.,1.); gl_PointSize=uPt; vC=spec(b.w)*uGain; }`);
    // The same photons as lines through the haze. Lines seen end-on are longer than they look, so they glow more.
    this.beam = env.program(HEAD + `uniform sampler2D uH; uniform vec2 uR; in vec3 vC; in float vD; out vec4 o; void main(){ float s=texture(uH,gl_FragCoord.xy/uR).a; o=vec4(vC*(vD>s?.0:1.),1.); }`, HEAD + SPEC + `uniform sampler2D uA,uB; uniform vec2 uR,uOff; uniform vec3 uCam; uniform mat3 uView; uniform float uF,uFloor,uGain; out vec3 vC; out float vD;
      void main(){ int id=gl_VertexID>>1,w=textureSize(uA,0).x; ivec2 c=ivec2(id%w,id/w); vec4 a=texelFetch(uA,c,0),b=texelFetch(uB,c,0); gl_Position=vec4(3.,3.,0.,1.); vC=vec3(0.); vD=0.; if(a.w<.5)return; float L=b.y<-.01?min((uFloor-a.y)/b.y,9.):9.; vec3 q0=(a.xyz-uCam)*uView,q1=(a.xyz+b.xyz*L-uCam)*uView; bool e=(gl_VertexID&1)==1; vec3 q=e?q1:q0; float m=min(uR.x,uR.y);
        vec2 l=abs(q1.xy/(max(q1.z,1.)*uF)-q0.xy/(max(q0.z,1.)*uF))*m*.5; gl_Position=vec4((q.xy/uF+uOff*q.z)*m/uR,0.,q.z); vD=length(q); vC=spec(b.w)*uGain*L/max(max(l.x,l.y),6.)*(e?exp(-L*.33):1.); }`);
    this.mix = env.program(HEAD + `uniform sampler2D uOld,uNew; uniform vec2 uR; uniform float uA; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; o=mix(sane(texture(uOld,u),3e4),sane(texture(uNew,u),3e4),uA); }`);
    // Points brighter than white throw a six-armed star. First a short blur along the arm closes the gaps, then a long comb draws it.
    this.pick = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uR,uPx; out vec4 o; vec3 s(vec2 u){ vec3 c=min(texture(uT,u).rgb,vec3(50.)); float l=max(c.r,max(c.g,c.b)); return c*smoothstep(4.,16.,l); } void main(){ vec2 u=gl_FragCoord.xy/uR; o=vec4((s(u+uPx)+s(u-uPx)+s(u+vec2(uPx.x,-uPx.y))+s(u+vec2(-uPx.x,uPx.y)))*.25,1.); }`);
    this.arm = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uR,uD; uniform bool uLong; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 c=vec3(0.); if(!uLong)for(int i=-4;i<=4;i++)c+=texture(uT,u+uD*float(i)).rgb*(5.-abs(float(i)))/25.; else for(int i=-9;i<=9;i++){ float x=abs(float(i))/9.; c+=texture(uT,u+uD*float(i)*5.).rgb*exp(-x*vec3(3.4,4.1,5.2))*(1.-x*.9); } o=vec4(c,1.); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB,uS,uRay,uNoise; uniform vec2 uR; uniform float uTime; out vec4 o; vec3 T(vec2 u){ vec3 c=texture(uT,u).rgb; return c/(1.+max(c.r,max(c.g,c.b))); }
      vec3 film(vec3 c){ float m=max(c.r,max(c.g,c.b)); return mix(aces(c),c/max(m,1e-4)*aces(vec3(m)).x,.6); }
      void main(){ vec2 u=gl_FragCoord.xy/uR,p=1./uR; const vec3 W=vec3(.3,.59,.11); vec3 m=T(u); float l=dot(m,W),a=dot(T(u+vec2(-p.x,p.y)),W),b=dot(T(u+p),W),d=dot(T(u-p),W),e=dot(T(u+vec2(p.x,-p.y)),W); float lo=min(l,min(min(a,b),min(d,e))),hi=max(l,max(max(a,b),max(d,e)));
        if(hi-lo>.05){ vec2 v=vec2(-((a+b)-(d+e)),(a+d)-(b+e)); v=clamp(v/(min(abs(v.x),abs(v.y))+(a+b+d+e)*.031+.004),-6.,6.)*p; vec3 A=.5*(T(u-v/6.)+T(u+v/6.)),B=A*.5+.25*(T(u-v*.5)+T(u+v*.5)); float k=dot(B,W); m=k<lo||k>hi?A:B; }
        vec3 c=m/max(1.-max(m.r,max(m.g,m.b)),.012); vec2 s=u*vec2(uR.x/uR.y,1.); float z=texture(uNoise,s*.55+vec2(uTime*.006,-uTime*.004)).r*.65+texture(uNoise,s*1.6-vec2(uTime*.011,0.)).g*.35; c+=texture(uRay,u).rgb*(.45+1.1*z); c+=texture(uB,u).rgb*.055+texture(uS,u).rgb*.05; vec2 v=u-.5; c*=1.-dot(v,v)*.55; o=vec4(dither(toSRGB(film(c*1.1)),gl_FragCoord.xy),1.); }`);
    this.bloom = new Bloom(env, 6); this.noise = env.noise(256, 4, 6, 33);
    this.env1 = env.target(this.es, this.es, 'rgba16');
    this.path = env.target(this.photons, this.photons, ['rgba32', 'rgba32'], { filter: 'nearest' });
    this.hit = env.target(this.cs, this.cs, 'rgba16'); this.floor = env.pair(this.cs, this.cs, 'rgba16', { mip: true });
    this.cut = 0; this.from = cuts[0]; this.to = cuts[0]; this.m = 1; this.rot = V.mm3(V.rot([1, 0, 0], 0.62), V.rot([0, 1, 0], 0.3)); this.w = [0, 0.3, 0]; this.zoom = 0; this.z = 0; this.n = 0; this.autoCut = 18;
  }
  resize(w, h) {
    const { env } = this; env.free(this.hdr, this.ray, this.now, ...(this.st || []));
    this.hdr = env.target(w, h, 'rgba16'); const k = env.tier === 2 ? 2 : 1.6, a = [Math.ceil(w / k), Math.ceil(h / k), 'rgba16'], q = [Math.max(2, w >> 2), Math.max(2, h >> 2), 'rgba16'];
    this.now = env.target(...a); this.ray = env.pair(...a); this.st = [0, 1, 2].map(() => env.target(...q)); this.bloom.resize(w, h); this.fresh = 3;
  }
  recut() { const e = this.blend(); this.from = e; this.cut = (this.cut + 1) % cuts.length; this.to = cuts[this.cut]; this.m = 0; }
  blend() { const u = this.m * this.m * (3 - 2 * this.m); return this.from.map((p, i) => { const q = this.to[i], n = V.norm([0, 1, 2].map((k) => lerp(p[k], q[k], u) + 1e-5)); return [...n, lerp(p[3], q[3], u)]; }); }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, gl = env.gl, asp = w / h, narrow = asp < 0.8;
    const cam = V.mul([0, 2.45, 6.3], Math.exp(-this.z * 0.45)), view = V.look(cam, [0, -0.25, 0]);
    if (input.down) { const k = 3.4 / Math.max(dt, 0.004), a = V.add(V.mul(view.slice(0, 3), -input.dy * k), V.mul([0, 1, 0], input.dx * k * Math.max(asp, 0.7))); this.w = this.w.map((v, i) => lerp(v, clamp(a[i], -14, 14), 0.4)); }
    else this.w = this.w.map((v, i) => lerp(v, [0, 0.16, 0][i], ease(1.1, dt)));
    const s = Math.hypot(...this.w); if (s > 1e-5) this.rot = V.mm3(V.rot(this.w, s * dt), this.rot);
    if (!input.down && input.idle > 5) { // settle with the table towards the eye again
      const up = this.rot.slice(3, 6), want = V.norm([0.20 * Math.sin(t * 0.23), 1, 0.74 + 0.14 * Math.cos(t * 0.17)]), ax = V.cross(up, want), l = Math.hypot(...ax); if (l > 1e-4) this.rot = V.mm3(V.rot(ax, Math.min(l, 1) * ease(0.7, dt)), this.rot); }
    { const y = V.norm(this.rot.slice(3, 6)), x = V.norm(V.cross(y, this.rot.slice(6, 9))), z = V.cross(x, y); this.rot = [...x, ...y, ...z]; }
    this.zoom = clamp(this.zoom + input.zoom, -0.4, 1); this.z = lerp(this.z, this.zoom, ease(4, dt));
    if (input.taps.length) { this.recut(); sound.hit(input.taps[0].x); this.autoCut = 34; }
    this.autoCut -= dt; if (this.autoCut < 0) { this.recut(); this.autoCut = 18; }
    const moving = this.m < 1; this.m = Math.min(1, this.m + dt / 1.5); if (moving || !this.planes) this.planes = new Float32Array(this.blend().flat());
    const la = 0.35 + 0.18 * Math.sin(t * 0.09), lamp = V.norm([-Math.cos(la), 0.62 + 0.06 * Math.sin(t * 0.13), -Math.sin(la)]), aim = [0.04 * Math.sin(t * 0.21), 0.10, 0.05 * Math.cos(t * 0.17)], rad = 0.06;
    // where the beam meets the stone
    let hit = 0; { const o = V.m3(V.t3(this.rot), V.add(aim, V.mul(lamp, 4))), d = V.m3(V.t3(this.rot), V.mul(lamp, -1)); let a = -1e9; for (let i = 0; i < this.planes.length; i += 4) { const n = this.planes.subarray(i, i + 3), c = V.dot(n, d); if (c < -1e-6) a = Math.max(a, (this.planes[i + 3] - V.dot(n, o)) / c); } hit = 4 - a; }
    const K = { uP: this.planes, uM: this.rot, uLamp: lamp, uAim: aim, uRad: rad, uFloor: -1.22, uT: t };
    if (!this.lit) { this.lit = true; env.pass(this.sky, this.env1, { uN: this.es }); }
    const N = this.photons, seed = (this.n++ % 512) + 1, spin = Math.hypot(...this.w);
    env.pass(this.trace, this.path, { ...K, uSeed: seed });
    env.bind(this.hit); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); env.blend('add');
    const pt = Math.max(2, this.cs / 512 * [3.4, 2.6, 2.2][env.tier]); this.land.use({ uA: this.path.all[0], uB: this.path.all[1], uFloor: K.uFloor, uPt: pt, uGain: 0.42 / (N * N * pt * pt * 0.35 * (9 / this.cs) ** 2) }); gl.drawArrays(gl.POINTS, 0, N * N); env.blend(null);
    const keep = this.n < 3 ? 1 : clamp([0.06, 0.08, 0.10][env.tier] + spin * 0.05 + (moving ? 0.1 : 0), 0, 0.5);
    env.pass(this.mix, this.floor.b, { uOld: this.floor.a.tex, uNew: this.hit.tex, uR: [this.cs, this.cs], uA: keep }); this.floor.swap(); gl.bindTexture(gl.TEXTURE_2D, this.floor.a.tex); gl.generateMipmap(gl.TEXTURE_2D);
    const F = narrow ? 0.29 : 0.205, C = { uCam: cam, uView: view, uF: F, uOff: narrow ? [0, 0.10] : [0.12 * Math.min(asp, 1.8), 0.10] };
    env.pass(this.shade, this.hdr, { ...K, ...C, uCaus: this.floor.a.tex, uSky: this.env1.tex, uNoise: this.noise, uR: [w, h], uIn: hit });
    env.bind(this.now); gl.clear(gl.COLOR_BUFFER_BIT); env.blend('add'); const R = [this.now.w, this.now.h], M = Math.min(this.rays, N * N), fp = V.dot(V.sub([0, 0, 0], cam), view.slice(6, 9)) * F * 2 / Math.min(...R);
    this.beam.use({ ...C, uA: this.path.all[0], uB: this.path.all[1], uH: this.hdr.tex, uR: R, uFloor: K.uFloor, uGain: 4.2 / (M * fp * fp) }); gl.drawArrays(gl.LINES, 0, M * 2); env.blend(null);
    const fresh = this.fresh > 0; this.fresh--; env.pass(this.mix, this.ray.b, { uOld: this.ray.a.tex, uNew: this.now.tex, uR: R, uA: fresh ? 1 : keep * 0.7 }); this.ray.swap();
    const [s0, s1, s2] = this.st, q = [s0.w, s0.h], len = (narrow ? w : h) / 900; env.pass(this.pick, s0, { uT: this.hdr.tex, uR: q, uPx: [1 / w, 1 / h] });
    env.bind(s2); gl.clear(gl.COLOR_BUFFER_BIT); for (let i = 0; i < 3; i++) { const g = 0.30 + i * Math.PI / 3, D = [Math.cos(g) * len / q[0], Math.sin(g) * len / q[1]]; env.pass(this.arm, s1, { uT: s0.tex, uR: q, uD: D, uLong: 0 }); env.blend('add'); env.pass(this.arm, s2, { uT: s1.tex, uR: q, uD: D, uLong: 1 }); env.blend(null); }
    env.pass(this.final, null, { uT: this.hdr.tex, uS: s2.tex, uB: this.bloom.run(this.hdr), uRay: this.ray.a.tex, uNoise: this.noise, uR: [w, h], uTime: t });
  }
}
