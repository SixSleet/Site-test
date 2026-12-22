import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';

// A stone is just a list of cutting planes (n, d), n.x <= d. Because it is
// convex, tracing a ray through it is a loop over planes, and morphing between
// cuts is interpolation of those planes.
const MAXP = 73, rad = Math.PI / 180;
const cuts = (() => {
  const P = (ang, az, d, down) => { const s = Math.sin(ang * rad), c = Math.cos(ang * rad); return [s * Math.cos(az), down ? -c : c, s * Math.sin(az), d]; };
  // plane at angle `ang` from horizontal, azimuth az, passing through radius r at height y
  const thru = (ang, az, r, y, down) => P(ang, az, Math.sin(ang * rad) * r + (down ? -1 : 1) * Math.cos(ang * rad) * y, down);
  const T = Math.PI * 2, g = 0.025, brilliant = [], emerald = [], raw = [], rose = [];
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
  // as it leaves the ground: an octahedron with worn edges
  for (let i = 0; i < 4; i++) { const a = (i + 0.5) * T / 4; raw.push(P(54.7, a, 0.68), P(54.7, a, 0.68, true)); const b = i * T / 4; raw.push(P(45, b, 0.785), P(45, b, 0.785, true), [Math.cos(a), 0, Math.sin(a), 0.80], [Math.cos(b), 0, Math.sin(b), 1.04]); }
  raw.push([0, 1, 0, 1.04], [0, -1, 0, 1.04]);
  // rose cut double dome
  const rows = [[12, 0], [36, 0.5], [60, 0], [82, 0.5]];
  for (const [ang, o] of rows) for (let i = 0; i < 9; i++) { const a = (i + o) * T / 9; rose.push(P(ang, a, 0.80 + 0.04 * Math.sin(ang * rad)), P(ang, a, 0.80 + 0.04 * Math.sin(ang * rad), true)); }
  const pad = (c) => { const o = c.slice(0, MAXP); for (let i = 0; o.length < MAXP; i++) o.push(c[i % c.length]); return o; };
  const list = [brilliant, emerald, raw, rose].map(pad);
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
float leave(vec3 o,vec3 d,out vec3 n){ float t=1e9; n=vec3(0.,1.,0.); for(int i=0;i<NP;i++){ vec4 p=uP[i]; float c=dot(p.xyz,d); if(c>1e-5){ float q=(p.w-dot(p.xyz,o))/c; if(q<t){t=q;n=p.xyz;} } } return max(t,0.); }
bool enter(vec3 o,vec3 d,out float t,out vec3 n,out float edge){ float a=-1e9,b=1e9,a2=-1e9; n=vec3(0.); for(int i=0;i<NP;i++){ vec4 p=uP[i]; float c=dot(p.xyz,d),q=p.w-dot(p.xyz,o); if(abs(c)<1e-6){ if(q<0.)return false; continue; } float s=q/c; if(c<0.){ if(s>a){ if(dot(n,p.xyz)<.9999)a2=a; a=s;n=p.xyz; } else if(s>a2&&dot(n,p.xyz)<.9999)a2=s; } else b=min(b,s); } t=a; edge=a-a2; return a<b&&a>0.; }
float fres(float ci,float eta){ float s=eta*eta*(1.-ci*ci); if(s>=1.)return 1.; float ct=sqrt(1.-s); float a=(eta*ci-ct)/(eta*ci+ct),b=(ci-eta*ct)/(ci+eta*ct); return .5*(a*a+b*b); }
`;
const ROOM = `
uniform sampler2D uCaus; uniform vec3 uLamp; uniform mat3 uM; uniform float uFloor,uT; uniform sampler2D uNoise;
const vec3 WALL=vec3(.12,.075,.23);
float box(vec3 d,vec3 c,vec3 u,vec3 v,vec2 s){ float k=dot(d,c); if(k<=0.)return 0.; vec3 p=d/k-c; vec2 q=abs(vec2(dot(p,u),dot(p,v)))-s; return smoothstep(.035,-.035,max(q.x,q.y)); }
vec3 lampTint=vec3(1.,.93,.84);
vec3 floorAt(vec3 p){ float r=length(p.xz); vec2 u=p.xz/9.+.5; vec3 k=(u.x>0.&&u.y>0.&&u.x<1.&&u.y<1.)?texture(uCaus,u).rgb:vec3(.88,.849,.806);
  float pool=exp(-r*r*.05); vec3 base=mix(vec3(.045,.028,.10),vec3(.34,.235,.52),pool); 
  float g=texture(uNoise,p.xz*.21).r*.6+texture(uNoise,p.xz*1.7).g*.4; base*=.93+.13*g;
  return base*k*1.15+k*k*.05; }
vec3 room(vec3 o,vec3 d){
  if(d.y<-.001){ float t=(uFloor-o.y)/d.y; vec3 p=o+d*t; float f=exp(-t*.055); return mix(WALL*.42,floorAt(p),f); }
  vec3 c=mix(WALL*.42,vec3(.05,.035,.10),smoothstep(0.,.8,d.y));
  c+=box(d,normalize(vec3(-.5,.75,.42)),normalize(vec3(.64,0.,.77)),normalize(vec3(-.58,-.66,.48)),vec2(.42,.17))*vec3(2.5,2.6,3.1);
  c+=box(d,normalize(vec3(.85,.45,.1)),vec3(0.,1.,0.),vec3(0.,0.,1.),vec2(.5,.09))*vec3(3.4,2.7,2.2);
  c+=box(d,normalize(vec3(.1,.5,-.9)),vec3(1.,0.,0.),vec3(0.,.87,.5),vec2(.6,.07))*vec3(1.7,1.5,3.);
  c+=box(d,normalize(vec3(-.2,1.,-.25)),vec3(1.,0.,0.),vec3(0.,0.,1.),vec2(.16))*vec3(5.);
  float m=max(dot(d,uLamp),0.); c+=lampTint*(smoothstep(.9925,.9955,m)*46.+pow(m,60.)*.9);
  // pin-lights: tiny sources are what make fire
  for(int i=0;i<7;i++){ float a=float(i)*2.399+.4,y=.30+.095*float(i); vec3 s=vec3(cos(a)*sqrt(1.-y*y),y,sin(a)*sqrt(1.-y*y)); c+=smoothstep(.9972,.9988,dot(d,s))*vec3(26.); }
  return c; }`;

export default class Diamond {
  constructor(env) {
    this.env = env; this.maxPixels = [0.32e6, 0.72e6, 2.3e6][env.tier];
    const bounce = [5, 6, 8][env.tier], split = env.tier === 2;
    this.photons = [96, 176, 330][env.tier]; this.cs = [384, 512, 900][env.tier];
    this.shade = env.program(HEAD + COMMON + STONE + ROOM + `
      uniform vec2 uR; uniform vec3 uCam; uniform mat3 uView; uniform float uF; uniform vec2 uOff; out vec4 o;
      const vec3 ETA=vec3(2.385,2.43,2.495);
      vec3 inside(vec3 p,vec3 d,vec3 n,float eta,vec3 mask){ // follow one refracted path
        vec3 v=refract(d,n,1./eta); vec3 c=vec3(0.); float w=1.;
        for(int i=0;i<${bounce};i++){ vec3 m; float t=leave(p,v,m); p+=v*t; float ci=dot(v,m); float R=fres(ci,eta);
          if(R<.999){ ${split ? `vec3 q=refract(v,-m,eta); c+=w*(1.-R)*room(uM*p,uM*q)*mask;`
    : `vec3 g=refract(v,-m,ETA.g); if(dot(g,g)<.1)g=refract(v,-m,2.); vec3 r=refract(v,-m,2.33); vec3 b=refract(v,-m,2.56); if(dot(b,b)<.1)b=g; vec3 W=uM*p; c+=w*(1.-R)*vec3(room(W,uM*r).r,room(W,uM*g).g,room(W,uM*b).b);`} }
          w*=R; if(w<.03)break; v=reflect(v,-m); p-=m*1e-4; }
        return c+w*vec3(.16,.13,.24)*mask; }
      void main(){ vec2 uv=(gl_FragCoord.xy*2.-uR)/min(uR.x,uR.y)-uOff; vec3 D=normalize(uView*vec3(uv*uF,1.)); vec3 c; 
        vec3 O=uCam*uM,d=D*uM; float b=dot(O,d),q=b*b-dot(O,O)+1.75; float t,edge; vec3 n; 
        if(q>0.&&enter(O,d,t,n,edge)){ vec3 p=O+d*t; float R=fres(-dot(d,n),1./2.43); c=R*room(uM*p,uM*reflect(d,n));
          ${split ? `c+=(1.-R)*(inside(p,d,n,ETA.r,vec3(1.,0.,0.))+inside(p,d,n,ETA.g,vec3(0.,1.,0.))+inside(p,d,n,ETA.b,vec3(0.,0.,1.)));` : `c+=(1.-R)*inside(p,d,n,2.43,vec3(1.));`}
          c+=.10*exp(-edge*160.)*vec3(.9,.9,1.2); }
        else c=room(uCam,D);
        o=vec4(min(c,vec3(60.)),1.); }`);
    // each photon: enter the stone, leave by the first facet that lets it, land on the table
    this.photon = env.program(HEAD + `in vec3 vC; out vec4 o; void main(){ vec2 q=gl_PointCoord-.5; o=vec4(vC*exp(-dot(q,q)*7.),1.); }`, HEAD + COMMON + STONE + `
      uniform mat3 uM; uniform vec3 uLamp; uniform float uFloor,uN,uSeed,uPt,uGain; out vec3 vC;
      void main(){ int N=int(uN); vec2 g=vec2(gl_VertexID%N,gl_VertexID/N); vec2 j=hash22(g+uSeed); vec2 s=((g+j)/uN*2.-1.)*1.32; gl_Position=vec4(3.,3.,0.,1.); gl_PointSize=1.; vC=vec3(0.);
        vec3 u=normalize(cross(uLamp,vec3(0.,1.,.01))),v=cross(u,uLamp); vec3 O=(uLamp*4.+u*s.x+v*s.y)*uM,d=-uLamp*uM; float t,e; vec3 n; if(!enter(O,d,t,n,e))return;
        float k=hash12(g*1.7+uSeed+3.); vec3 col=clamp(1.5-abs(4.*k-vec3(3.,2.,1.)),0.,1.); float eta=mix(2.52,2.36,k); vec3 p=O+d*t; float w=1.-fres(-dot(d,n),1./eta); vec3 r=refract(d,n,1./eta);
        for(int i=0;i<6;i++){ vec3 m; t=leave(p,r,m); p+=r*t; float R=fres(dot(r,m),eta); if(R<.55||(R<.999&&i==5)){ r=refract(r,-m,eta); w*=1.-R; break; } if(i==5)return; w*=R; r=reflect(r,-m); p-=m*1e-4; }
        vec3 P=uM*p,Q=uM*r; if(Q.y>-.04)return; float T=(uFloor-P.y)/Q.y; vec2 f=(P+Q*T).xz/9.; if(abs(f.x)>.5||abs(f.y)>.5)return;
        gl_Position=vec4(f*2.,0.,1.); gl_PointSize=uPt; vC=col*w*uGain; }`);
    // direct lamp light with the stone's shadow, plus the running photon average
    this.gather = env.program(HEAD + `uniform sampler2D uOld,uNew; uniform vec2 uR; uniform float uA; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; o=mix(texture(uOld,u),texture(uNew,u),uA); }`);
    this.lit = env.program(HEAD + COMMON + STONE + `uniform sampler2D uC; uniform vec2 uR; uniform mat3 uM; uniform vec3 uLamp; uniform float uFloor; out vec4 o;
      void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 p=vec3((u.x-.5)*9.,uFloor,(u.y-.5)*9.); float sh=0.; vec3 lu=normalize(cross(uLamp,vec3(0.,1.,.01))),lv=cross(lu,uLamp);
        vec3 pc=p-uLamp*dot(p,uLamp); if(dot(pc,pc)<2.2){ for(int i=0;i<4;i++){ vec2 j=(vec2(i%2,i/2)-.5)*.034; float t,e; vec3 n; vec3 L=normalize(uLamp+lu*j.x+lv*j.y); if(enter(p*uM,L*uM,t,n,e))sh+=.25; } }
        o=vec4(vec3(1.,.95,.88)*(1.-sh)*.62+texture(uC,u).rgb+.26-.10*exp(-dot(p.xz,p.xz)*.9),1.); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.05; vec2 v=u-.5; c*=1.-dot(v,v)*.5; o=vec4(dither(toSRGB(aces(c*.95)),gl_FragCoord.xy),1.); }`);
    this.bloom = new Bloom(env, 5); this.noise = env.noise(256, 4, 6, 33);
    this.hit = env.target(this.cs, this.cs, 'rgba16'); this.acc = env.pair(this.cs, this.cs, 'rgba16'); this.floor = env.target(this.cs, this.cs, 'rgba16');
    this.cut = 0; this.from = cuts[0]; this.to = cuts[0]; this.m = 1; this.rot = V.mm3(V.rot([1, 0, 0], 0.32), V.rot([0, 1, 0], 0.3)); this.w = [0, 0.3, 0]; this.zoom = 0; this.z = 0; this.n = 0; this.autoCut = 16;
  }
  resize(w, h) { this.env.free(this.hdr); this.hdr = this.env.target(w, h, 'rgba16'); this.bloom.resize(w, h); }
  recut() { const e = this.blend(); this.from = e; this.cut = (this.cut + 1) % cuts.length; this.to = cuts[this.cut]; this.m = 0; }
  blend() { const u = this.m * this.m * (3 - 2 * this.m); return this.from.map((p, i) => { const q = this.to[i], n = V.norm([0, 1, 2].map((k) => lerp(p[k], q[k], u) + 1e-5)); return [...n, lerp(p[3], q[3], u)]; }); }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, gl = env.gl, asp = w / h, narrow = asp < 0.8;
    const cam = [0, 2.55, 6.4 * Math.exp(-this.z * 0.5)].map((v, i) => (i === 1 ? v * Math.exp(-this.z * 0.35) : v)), view = V.look(cam, [0, -0.32, 0]);
    if (input.down) { const k = 3.4 / Math.max(dt, 0.004), a = V.add(V.mul(view.slice(0, 3), -input.dy * k), V.mul([0, 1, 0], input.dx * k * Math.max(asp, 0.7))); this.w = this.w.map((v, i) => lerp(v, clamp(a[i], -14, 14), 0.4)); }
    else this.w = this.w.map((v, i) => lerp(v, [0, 0.3, 0][i], ease(1.1, dt)));
    const s = Math.hypot(...this.w); if (s > 1e-5) this.rot = V.mm3(V.rot(this.w, s * dt), this.rot);
    if (!input.down && input.idle > 5) { // settle table-up again
      const up = this.rot.slice(3, 6), want = V.norm([0.16 * Math.sin(t * 0.3), 1, 0.36 + 0.1 * Math.cos(t * 0.23)]), ax = V.cross(up, want), l = Math.hypot(...ax); if (l > 1e-4) this.rot = V.mm3(V.rot(ax, Math.min(l, 1) * ease(0.7, dt)), this.rot); }
    { const y = V.norm(this.rot.slice(3, 6)), x = V.norm(V.cross(y, this.rot.slice(6, 9))), z = V.cross(x, y); this.rot = [...x, ...y, ...z]; }
    this.zoom = clamp(this.zoom + input.zoom, -0.4, 1); this.z = lerp(this.z, this.zoom, ease(4, dt));
    if (input.taps.length) { this.recut(); sound.hit(input.taps[0].x); this.autoCut = 30; }
    this.autoCut -= dt; if (this.autoCut < 0) { this.recut(); this.autoCut = 16; }
    const moving = this.m < 1; this.m = Math.min(1, this.m + dt / 1.5); if (moving || !this.planes) this.planes = new Float32Array(this.blend().flat());
    const la = 0.75 + 0.22 * Math.sin(t * 0.11), lamp = V.norm([-Math.cos(la) * 0.95, 0.92, -Math.sin(la) * 0.95]);
    const K = { uP: this.planes, uM: this.rot, uLamp: lamp, uFloor: -1.32, uT: t };
    env.bind(this.hit); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); env.blend('add');
    const N = this.photons, pt = this.cs / 512 * [3.6, 2.8, 2.6][env.tier], area = (1.32 * 2 / N) ** 2 / ((9 / this.cs) ** 2 * 0.45 * pt * pt);
    this.photon.use({ ...K, uN: N, uSeed: (this.n++ % 64) * 1.37, uPt: pt, uGain: area * 2.6 * 4.6 }); gl.drawArrays(gl.POINTS, 0, N * N); env.blend(null);
    env.pass(this.gather, this.acc.b, { uOld: this.acc.a.tex, uNew: this.hit.tex, uR: [this.cs, this.cs], uA: this.n < 3 ? 1 : clamp([0.05, 0.08, 0.1][env.tier] + Math.hypot(...this.w) * 0.05 + (moving ? 0.1 : 0), 0, 0.5) }); this.acc.swap();
    env.pass(this.lit, this.floor, { ...K, uC: this.acc.a.tex, uR: [this.cs, this.cs] });
    env.pass(this.shade, this.hdr, { ...K, uCaus: this.floor.tex, uNoise: this.noise, uR: [w, h], uCam: cam, uView: view, uF: narrow ? 0.27 : 0.25, uOff: narrow ? [0, 0.12] : [0.12 * Math.min(asp, 1.8), 0.06] });
    env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr), uR: [w, h] });
  }
}
