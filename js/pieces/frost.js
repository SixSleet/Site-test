import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';
import { phys, SUNT, TRANS, MULTI, VIEW, AIR, sunlight, soft } from '../sky.js';

// A soap bubble sits in the snow at sunrise and freezes. Its colours are interference in a
// film a few hundred nanometres thick, carried about by swirls. The ice is grown by a
// solidification model; what is stored is the moment it reaches every point (see tools/ice.c).
const rad = Math.PI / 180, EL = 5.2 * rad, AZ = 0.34, SUN = [-Math.sin(AZ) * Math.cos(EL), Math.sin(EL), -Math.cos(AZ) * Math.cos(EL)], NV = 24, EX = 1.5;

// The surroundings, all the way round
const WORLD = `
uniform sampler2D uWorld; uniform vec3 uSun,uSunC;
vec2 wuv(vec3 d){ return vec2(atan(d.x,-d.z)/6.2831853,.5+asin(clamp(d.y,-1.,1.))/3.1415927); }
vec3 world(vec3 d,float lod){ return textureLod(uWorld,wuv(d),lod).rgb; }
`;
// Height of the snow, and a coarse copy of it that costs a single lookup: 8 units wide in red, 128 in green
const SNOW = `
uniform sampler2D uNoise,uBase; uniform vec4 uBall;
float HB(vec2 p){ return max(abs(p.x),abs(p.y))<3.95?textureLod(uBase,p*.125+.5,0.).r:textureLod(uBase,p*.0078125+.5,0.).g; }
float H(vec2 p,float px){ float r=length(p); vec2 e=vec2(.8,.6);
  float big=(textureLod(uNoise,p*.021+.31,0.).r-.5)*.95*smoothstep(1.5,11.,r),mid=(textureLod(uNoise,p*.093+.17,0.).g-.5)*.30*(.25+.75*smoothstep(.5,3.5,r));
  float cup=.085*exp(-(r-.66)*(r-.66)*14.)-.03*exp(-r*r*5.); float L=log2(max(px*512.,1e-4));
  return big+mid+cup+(textureLod(uNoise,mat2(e.x,-e.y,e.y,e.x)*p*.62,max(L-.7,0.)).b-.5)*.075+(textureLod(uNoise,p*2.9+.5,max(L+1.5,0.)).r-.5)*.020; }
`;
const ICE = (N) => `
const int NC=${N}; uniform vec4 uC[NC],uX[NC]; uniform vec2 uS[NC]; uniform sampler2D uIceA,uIceB; uniform float uNow,uIceN;
vec4 plate(vec2 q,float kind,float lod){ vec2 u=q*.5+.5; return kind<.5?textureLod(uIceA,u,lod):textureLod(uIceB,u,lod); }
// The ice at p: seconds since it froze, height of the relief, its slope, closeness of the seam to the next crystal, place on the crystal
void ice(vec3 p,float px,out float age,out float hi,out vec3 sl,out float seam,out vec2 at){ age=-99.; hi=0.; sl=vec3(0.); seam=1.; at=vec2(0.); float next=-99.,L=0.; int w=-1;
  for(int i=0;i<NC;i++){ vec4 c=uC[i]; float m=dot(p,c.xyz); if(c.w>uNow||m<-.25)continue; vec3 x=uX[i].xyz; vec2 q=vec2(dot(p,x),dot(p,cross(c.xyz,x))); q*=acos(clamp(m,-1.,1.))/max(length(q),1e-5)*uS[i].x; q+=.05*vec2(sin(q.y*2.9+c.w*3.)-sin(c.w*3.),sin(q.x*3.3+c.w*7.)-sin(c.w*7.));
    if(max(abs(q.x),abs(q.y))>.985)continue; float l=log2(max(px*uS[i].x*uIceN*.5,1.)),t=plate(q,uX[i].w,l).r,A=uNow-c.w-t*t*1.35*uS[i].y; if(A>age){ next=age; age=A; w=i; at=q; L=l; } else next=max(next,A); }
  if(w<0)return; vec4 g=plate(at,uX[w].w,L); hi=g.g; vec2 s=(g.ba-.5)*2.; sl=uX[w].xyz*s.x+cross(uC[w].xyz,uX[w].xyz)*s.y; seam=smoothstep(0.,.45,age-next); hi*=mix(.15,1.,seam); }
`;
const FACE = `vec3 face(int f,vec2 u){ u=u*2.-1.; return normalize(f==0?vec3(1.,-u.y,-u.x):f==1?vec3(-1.,-u.y,u.x):f==2?vec3(u.x,1.,u.y):f==3?vec3(u.x,-1.,-u.y):f==4?vec3(u.x,-u.y,1.):vec3(-u.x,-u.y,-1.)); }`;

// Colour reflected by a water film in white light, by thickness (0 to 1600 nm) and slant of the view
function film(W, HH) {
  const g = (x, m, a, b) => Math.exp(-0.5 * ((x - m) * (x < m ? a : b)) ** 2), o = new Float32Array(W * HH * 4), S = [], n = 1.33;
  for (let l = 380; l <= 740; l += 6) { // the eye's response, then to screen primaries
    const x = 1.056 * g(l, 599.8, 0.0264, 0.0323) + 0.362 * g(l, 442, 0.0624, 0.0374) - 0.065 * g(l, 501.1, 0.0490, 0.0382), y = 0.821 * g(l, 568.8, 0.0213, 0.0247) + 0.286 * g(l, 530.9, 0.0613, 0.0322), z = 1.217 * g(l, 437, 0.0845, 0.0278) + 0.681 * g(l, 459, 0.0385, 0.0725);
    S.push([l, 3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.2040 * y + 1.0570 * z]);
  }
  const w = [1, 2, 3].map((k) => S.reduce((s, q) => s + q[k], 0));
  for (let j = 0; j < HH; j++) {
    const c = (j + 0.5) / HH, t = Math.sqrt(1 - (1 - c * c) / (n * n)), rs = ((c - n * t) / (c + n * t)) ** 2, rp = ((n * c - t) / (n * c + t)) ** 2;
    for (let i = 0; i < W; i++) { const h = (i + 0.5) / W * 1600, p = (j * W + i) * 4; for (const q of S) { const s = Math.sin(2 * Math.PI * n * h * t / q[0]) ** 2; let R = 0; for (const r of [rs, rp]) R += 2 * r * s / ((1 - r) ** 2 + 4 * r * s); for (let k = 0; k < 3; k++) o[p + k] += R * q[k + 1] / w[k]; } o[p + 3] = 1; }
  }
  return o;
}

// Breaks a sphere into pieces: every site keeps the part that is nearest to it. Returns triangles as x, y, z, piece
// and how far in from the edge (1 at the middle), cut fine enough to keep the curve of the sphere.
function shards(sites) {
  const verts = [], from = [];
  sites.forEach((s, i) => {
    const a = V.norm(V.cross(s, Math.abs(s[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), b = V.cross(s, a); let P = [[-1.6, -1.6], [1.6, -1.6], [1.6, 1.6], [-1.6, 1.6]];
    sites.forEach((q, j) => { // cut along the plane half way to every other site
      if (i === j || P.length < 3 || V.dot(s, q) < -0.2) return; const d = V.sub(s, q), c = V.dot(s, d), A = V.dot(a, d), B = V.dot(b, d), f = (p) => c + p[0] * A + p[1] * B, o = [];
      P.forEach((p, k) => { const r = P[(k + 1) % P.length], u = f(p), w = f(r); if (u >= 0) o.push(p); if ((u >= 0) !== (w >= 0)) { const t = u / (u - w); o.push([lerp(p[0], r[0], t), lerp(p[1], r[1], t)]); } }); P = o;
    });
    const R = P.map((p) => V.norm(V.add(s, V.add(V.mul(a, p[0]), V.mul(b, p[1]))))); let m = [0, 0, 0]; R.forEach((p) => { m = V.add(m, p); }); m = V.norm(m); from.push([verts.length, R.length * 18, m]);
    const mid = (p, q) => V.norm(V.add(p, q)), put = (...l) => l.forEach(([p, e]) => verts.push([...p, i, e]));
    R.forEach((p, k) => { const q = R[(k + 1) % R.length], h = mid(p, q), a = [mid(m, p), 0.5], b = [mid(m, h), 0.5], c = [mid(m, q), 0.5]; put([m, 1], a, b, [m, 1], b, c, a, [p, 0], [h, 0], a, [h, 0], b, b, [h, 0], [q, 0], b, [q, 0], c); });
  });
  return { verts, from };
}
const qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];

const turn = (q, v) => { const c = V.add(V.cross(q, v), V.mul(v, q[3])); return V.add(v, V.mul(V.cross(q, c), 2)); };

export default class Frost {
  constructor(env) {
    const T = env.tier, gl = env.gl; this.env = env; this.maxPixels = [0.4e6, 1.1e6, 3.2e6][T]; const NC = this.NC = [10, 13, 16][T];
    const p = (s) => env.program(s);
    this.tr = p(TRANS(phys())); this.multi = p(MULTI(phys())); this.sky = p(VIEW);
    this.bake = p(HEAD + COMMON + AIR + `uniform sampler2D uNoise; uniform vec3 uSunC; uniform vec2 uN; uniform float uEx; out vec4 o;
      float firs(float a,float n,float seed,out float g){ float x=a*n,i=floor(x),h=0.; g=0.; for(int k=-2;k<=2;k++){ float j=mod(i+float(k),n); vec2 r=hash22(vec2(j,seed)); float c=i+float(k)+.5+.7*(r.x-.5),w=.42+.38*r.y,t=1.-abs(x-c)/w; if(t<=0.)continue; t=max(t+.13*(fract(t*(6.+4.*r.x))-.55)*t,0.); t*=.40+.60*r.y; if(t>h){ h=t; g=r.x; } } return h; }
      void main(){ vec2 u=gl_FragCoord.xy/uN; float el=(u.y-.5)*3.1415927,az=u.x*6.2831853; vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));
        vec3 c=air(normalize(vec3(d.x,max(d.y,.003),d.z)))*uEx,up=air(vec3(0.,1.,0.))*uEx,near=air(normalize(vec3(uSun.x,.05,uSun.z)))*uEx,side=air(normalize(vec3(uSun.z,.12,-uSun.x)))*uEx; float m=dot(d,uSun);
        if(d.y>0.){ // ice clouds, high enough to be lit from below
          vec2 g=d.xz/(d.y+.07); vec4 n=texture(uNoise,g*vec2(.020,.034)+.2),q=texture(uNoise,vec2(g.x*.8+g.y*.6,g.y*.8-g.x*.6)*vec2(.045,.16)+n.rg*.25),q2=texture(uNoise,vec2(g.x*.8+g.y*.6,g.y*.8-g.x*.6)*vec2(.12,.52)+q.gb*.4); float k=smoothstep(.44,.80,n.r*.52+q.g*.34+q2.b*.24)*smoothstep(.0,.10,d.y); float f=(1.-.36)/pow(1.36-1.2*m,1.5); c=mix(c,vec3(1.5,.86,.62)*uSunC*(.028+.030*f)+up*.75,clamp(k*.85,0.,.9)); }
        float rim=exp(-max(1.-m,0.)*9.); c+=smoothstep(cos(.0078),cos(.0060),m)*uSunC*900.; float da=abs(atan(d.x*uSun.z-d.z*uSun.x,d.x*uSun.x+d.z*uSun.z)); c+=uSunC*(.050*exp(-da*da*2800.)*exp(-abs(el-asin(uSun.y))*13.)+.012*exp(-pow((acos(clamp(m,-1.,1.))-.384)*26.,2.)))*step(0.,el); /* pillar and halo: ice in the air */
        vec3 haze=air(normalize(vec3(d.x,.012,d.z)))*uEx;
        for(int l=0;l<3;l++){ float L=float(l),g,h=(firs(u.x,l==0?210.:l==1?130.:74.,3.+L*7.,g)*(l==0?.050:l==1?.15:.27)*(.55+.75*texture(uNoise,vec2(u.x*3.,.13+L*.3)).r)+(l==0?.012:l==1?.050:.055))*(l==0?1.:1.-(l==1?.72:.93)*exp(-da*da*26.)); if(el<h&&el>-.004)c=mix(mix(vec3(.006,.011,.014)+up*.020+side*.022,haze,l==0?.50:l==1?.17:.05),uSunC*.20,rim*smoothstep(.018,.0,h-el)*(l==2?.5:.3)); }
        if(el<0.){ vec2 g=d.xz/max(-d.y,.002); float n=texture(uNoise,g*.02).r-.5; vec3 s=.86*(uSunC*.3183*(uSun.y+.16*n+.05)+up*.62+side*.30+near*.05); c=mix(s,haze,exp(d.y*26.)*.8); }
        o=vec4(min(c,vec3(3e4)),1.); }`);
    this.prep = p(HEAD + `uniform sampler2D uA; out vec4 o; void main(){ ivec2 p=ivec2(gl_FragCoord.xy); int n=textureSize(uA,0).y; ivec2 r=ivec2(n,0); float hx=texelFetch(uA,clamp(p+ivec2(1,0),ivec2(0),ivec2(n-1))+r,0).r-texelFetch(uA,clamp(p-ivec2(1,0),ivec2(0),ivec2(n-1))+r,0).r,hy=texelFetch(uA,clamp(p+ivec2(0,1),ivec2(0),ivec2(n-1))+r,0).r-texelFetch(uA,clamp(p-ivec2(0,1),ivec2(0),ivec2(n-1))+r,0).r; o=vec4(texelFetch(uA,p,0).r,texelFetch(uA,p+r,0).r,.5-.5*clamp(vec2(hx,hy)*1.4,-1.,1.)); }`);
    this.flow = p(HEAD + COMMON + `precision highp samplerCube; uniform samplerCube uOld; uniform vec4 uV[${NV}]; uniform float uDt,uT,uN,uFill; uniform int uFace; out vec4 o; ${FACE}
      float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
      float vn(vec3 p){ vec3 i=floor(p),f=p-i; f=f*f*(3.-2.*f); vec2 e=vec2(0.,1.); return mix(mix(mix(h13(i),h13(i+e.yxx),f.x),mix(h13(i+e.xyx),h13(i+e.yyx),f.x),f.y),mix(mix(h13(i+e.xxy),h13(i+e.yxy),f.x),mix(h13(i+e.xyy),h13(i+1.),f.x),f.y),f.z); }
      float fbm(vec3 p){ return vn(p)*.5+vn(p*2.03+7.1)*.27+vn(p*4.1+3.3)*.15+vn(p*8.3+1.7)*.08; }
      void main(){ vec3 n=face(uFace,gl_FragCoord.xy/uN),v=vec3(0.); for(int i=0;i<${NV};i++){ vec4 k=uV[i]; v+=k.w*cross(k.xyz,n)/(1.02-dot(k.xyz,n)); }
        float want=mix(980.,190.,smoothstep(-.9,.95,n.y)),h; if(uFill>.5){ vec3 q=n*2.2; q+=1.7*vec3(fbm(q+3.),fbm(q+11.),fbm(q+23.)); h=want+(fbm(q*1.3)-.5)*900.; }
        else { h=textureLod(uOld,normalize(n-v*uDt),0.).r; vec3 up=vec3(0.,1.,0.)-n*n.y; h=textureLod(uOld,normalize(n-(v+up*clamp((want-h)*.00022,-.10,.10))*uDt),0.).r; /* thin patches rise, thick ones sink */
          float r=smoothstep(-.1,-.75,n.y); h+=(want-h)*uDt*(.05+.25*r)+(fbm(n*5.+vec3(0.,-uT*.11,uT*.05))-.5)*uDt*(90.+520.*r); }
        o=vec4(clamp(h,12.,1500.),0.,0.,1.); }`);
    this.land = p(HEAD + COMMON + WORLD + SNOW + ICE(NC) + `uniform vec2 uR,uOff; uniform vec3 uCam; uniform mat3 uView; uniform float uF,uPx,uFocus,uLens,uShade; out vec4 o;
      void main(){ vec2 uv=(gl_FragCoord.xy*2.-uR)/min(uR.x,uR.y)-uOff; vec3 D=normalize(uView*vec3(uv*uF,1.)); vec3 c=min(world(D,1.),vec3(60.)); float z=uLens;
        if(D.y<-.0015){ float t=(uCam.y-.62)/-D.y,end=(uCam.y+.75)/-D.y,a=t; const int N=${[16, 24, 34][T]}; float g=pow(end/t,1./float(N)); bool hit=false; for(int i=0;i<N;i++){ a=t; t*=g; if(uCam.y+D.y*t<HB(uCam.xz+D.xz*t)){ hit=true; break; } }
          if(hit){ for(int i=0;i<5;i++){ float m=.5*(a+t); if(uCam.y+D.y*m<HB(uCam.xz+D.xz*m))t=m; else a=m; } float s=.014/max(-D.y,.04); a=t-s; t+=s; for(int i=0;i<4;i++){ float m=.5*(a+t); if(uCam.y+D.y*m<H(uCam.xz+D.xz*m,uPx*m))t=m; else a=m; } t=.5*(a+t); }
          vec3 P=uCam+D*t; float px=uPx*t,e=max(px*1.3,.004); vec3 n=normalize(vec3(H(P.xz-vec2(e,0.),px)-H(P.xz+vec2(e,0.),px),2.*e,H(P.xz-vec2(0.,e),px)-H(P.xz+vec2(0.,e),px)));
          float lit=1.; for(int i=1;i<7;i++){ float k=.10*exp2(float(i)*.95); vec3 q=P+uSun*k; lit=min(lit,1.+(q.y-HB(q.xz))/(k*.05+.01)); } lit=clamp(lit,0.,1.);
          /* the bubble's own shadow, with the pattern of its ice in it */
          vec3 q=(P-uBall.xyz)/max(uBall.w,1e-3); float b=dot(q,uSun),k=b*b-dot(q,q)+1.; vec3 through=vec3(1.); if(k>0.&&b<0.&&uBall.w>.01){ k=sqrt(k); for(int i=0;i<2;i++){ vec3 w=normalize(q+uSun*(-b+(i==0?-k:k))); float age,hi,seam; vec3 sl; vec2 at; ice(w,.012,age,hi,sl,seam,at); through*=mix(vec3(.93),vec3(.80,.84,.90)-.62*hi,smoothstep(0.,1.,age)); } through*=smoothstep(-.02,.25,k); through=mix(vec3(1.),through,smoothstep(0.,.08,k)*uShade); }
          vec3 sun=uSunC*through*lit; float wrap=max(dot(n,uSun),0.)*.8+.085*smoothstep(-.35,.5,dot(n,uSun)); vec3 amb=world(normalize(n+vec3(0.,.2,0.)),7.5)*.85+world(vec3(0.,1.,0.),7.)*.30;
          vec3 s=vec3(.93,.95,.97)*(sun*.3183*wrap*2.2+amb); float cs=max(dot(D,uSun),0.); s+=sun*.030*pow(cs,6.); /* glow of light passing through the crust towards us */
          /* flat grains that happen to mirror the sun */
          float f=exp2(floor(log2(.42/max(px,1e-4)))); vec2 g2=P.xz*f,id=floor(g2); vec3 h=hash32(id+f); vec3 gn=normalize(n+vec3(h.x-.5,0.,h.y-.5)*1.1); float gl=smoothstep(.990,.9995,dot(reflect(D,gn),uSun)),dd=length(fract(g2)-.5-.25*(h.zx-.5)); s+=sun*gl*smoothstep(.34,.10,dd)*42.*step(.62,h.z)*vec3(.80,1.,1.35);
          c=mix(s,world(vec3(D.x,.004,D.z),3.),1.-exp(-max(t-14.,0.)*.018)); z=uLens*clamp(1.-uFocus/t,-1.4,1.); }
        o=vec4(min(c,vec3(200.)),z); }`);
    this.blur = p(HEAD + COMMON + `uniform sampler2D uT; uniform vec2 uR; uniform float uMax; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; float z=textureLod(uT,u,0.).a,r=abs(z)*uMax,l=log2(max(r*.42,1.)); if(r<.6){ o=textureLod(uT,u,0.); return; } vec4 s=vec4(0.); float a=ign(gl_FragCoord.xy)*6.2831853; const int N=${[20, 28, 36][T]}; for(int i=0;i<N;i++){ float k=sqrt((float(i)+.5)/float(N)),b=a+float(i)*2.3999632; vec4 q=textureLod(uT,u+vec2(cos(b),sin(b))*k*r/uR,l); float w=z>0.?smoothstep(.0,.6,q.a/z+.15):1.; s+=vec4(q.rgb,1.)*w; } o=vec4(s.rgb/max(s.a,1e-3),z); }`);
    this.draw = p(HEAD + COMMON + `precision highp samplerCube;` + WORLD + SNOW + ICE(NC) + `
      uniform sampler2D uLand,uSoft,uLut; uniform samplerCube uFilm; uniform vec2 uR,uOff; uniform vec3 uCam; uniform mat3 uView,uWob; uniform float uF,uPx,uWN,uGlow; out vec4 o;
      float hg(float c,float g){ return (1.-g*g)*.0795775/pow(1.+g*g-2.*g*c,1.5); }
      // One passage through the skin of the bubble: what it lets through, T, and what it adds, C
      void skin(vec3 n,vec3 N,vec3 D,float px,out vec3 T,out vec3 C,out vec3 bend){ float ct=clamp(dot(N,-D),0.,1.),age,hi,seam; vec3 sl; vec2 at; ice(n,px/max(ct,.25),age,hi,sl,seam,at); float a=smoothstep(0.,.35,age),lod=log2(max(2.*px/max(ct,.06)*uWN/6.2831853,1.))+.8; T=vec3(1.); C=vec3(0.); bend=vec3(0.);
        if(a<1.){ float h=textureLod(uFilm,n,0.).r; if(age>-90.)h=mix(h,90.,exp(min(age,0.)*2.6)*.8); vec3 R=texture(uLut,vec2(h/1600.,ct)).rgb,E=world(reflect(D,N),lod);
        C=max(E*R,0.)*1.5; T=1.-clamp(R,0.,1.); }
        if(a<=0.)return;
        // ice: a clear pane with a relief of frosted feathers on it
        float old=1.-exp(-max(age,0.)*.16),fe=smoothstep(.10,.75,hi),sg=length(sl); vec3 M=normalize(N+sl*(.55*sign(dot(N,n)))); float mt=max(dot(M,-D),.02),F=.02+.98*pow(1.-mt,5.); F=2.*F/(1.+F); vec3 r=reflect(D,M),Ei=world(r,max(lod,1.)+1.);
        float op=(.03+.07*old)+fe*(.17+.22*old)+.34*smoothstep(.06,.55,sg); op=1.-pow(1.-op,.6/max(ct,.25)+.4);
        float cs=dot(D,uSun),ns=dot(n,uSun); vec3 st=uSun-n*ns; float re=clamp(1.+3.4*dot(sl,st)/max(length(st),.2)-.25*(1.-fe),.10,3.4); vec3 sun=uSunC*(.30+.70*abs(ns))*re; vec3 L=sun*vec3(.86,1.,1.30)*(hg(cs,.80)*.085+hg(cs,.30)*.055+.006)+(.30*(world(n,6.)+world(-n,6.))+world(vec3(0.,1.,0.),6.)*vec3(.50,.58,.74))*(.62+.38*re);
        vec2 g=at*uIceN*.16; float fr=exp2(floor(log2(max(.010/px,.02)))); g*=min(fr,1.); vec2 id=floor(g); vec3 q=hash32(id+uX[0].w*3.); vec3 fn=normalize(M+(q.x-.5)*vec3(.9,.2,-.3)+(q.y-.5)*vec3(-.2,.8,.5)); float gl=smoothstep(.975,.9985,dot(reflect(D,fn),uSun))*step(.80,q.z)*fe; 
        vec3 iC=Ei*F*(1.-op*.5)+L*op+uSunC*vec3(.8,1.,1.3)*(gl*14.+pow(max(dot(r,uSun),0.),140.)*2.2),iT=vec3((1.-F)*(1.-op))*mix(vec3(1.),vec3(.95,.98,1.),old);
        C=mix(C,iC,a); T=mix(T,iT,a); bend=sl*a*(.4+.6*old); }
      float wob(vec3 n){ return dot(n,uWob*n); }
      void main(){ vec2 st=gl_FragCoord.xy/uR,uv=(gl_FragCoord.xy*2.-uR)/min(uR.x,uR.y)-uOff; vec3 D=normalize(uView*vec3(uv*uF,1.)); vec4 land=texture(uLand,st); vec3 c=mix(land.rgb,texture(uSoft,st).rgb,smoothstep(.05,.22,abs(land.a)));
        vec3 O=(uCam-uBall.xyz)/max(uBall.w,1e-3); float b=dot(O,D),cc=dot(O,O),far=length(O); vec3 x=normalize(O-D*b); float rim=1.+wob(x),d=rim-sqrt(max(cc-b*b,0.)),px=uPx*far;
        if(d>0.&&uBall.w>.0){ float s=sqrt(max(rim*rim-cc+b*b,0.)); vec3 f=normalize(O+D*(-b-s)),k=normalize(O+D*(-b+s)); for(int i=0;i<2;i++){ float rf=1.+wob(f),rk=1.+wob(k); f=normalize(O+D*(-b-sqrt(max(rf*rf-cc+b*b,0.)))); k=normalize(O+D*(-b+sqrt(max(rk*rk-cc+b*b,0.)))); }
          vec3 gf=2.*(uWob*f),gk=2.*(uWob*k),nf=normalize(f-(gf-f*dot(f,gf))),nk=normalize(k-(gk-k*dot(k,gk))); vec3 pf=uBall.xyz+f*(1.+wob(f))*uBall.w,pk=uBall.xyz+k*(1.+wob(k))*uBall.w; float over=smoothstep(-.002,.004,pf.y-H(pf.xz,uPx)),inn=smoothstep(-.002,.004,pk.y-H(pk.xz,uPx));
          vec3 T1,C1,T2,C2,b1,b2; skin(k,-nk,D,px*1.2,T2,C2,b2); skin(f,nf,D,px,T1,C1,b1); vec3 v=(b1+b2*inn)*uView; vec2 sh=clamp(st+v.xy*vec2(uR.y/uR.x,1.)*.17,.002,.998); vec4 l2=texture(uLand,sh); vec3 in0=mix(l2.rgb,texture(uSoft,sh).rgb,smoothstep(.05,.22,abs(l2.a))); vec3 in1=mix(in0,in0*T2+C2,inn),r=in1*T1+C1; c=mix(c,r,smoothstep(0.,1.6*px,d)*over); }
        o=vec4(min(max(c,0.),vec3(300.)),1.); }`);
    this.level = p(HEAD + SNOW + `uniform float uN; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uN*2.-1.; o=vec4(H(u*4.,8./uN),H(u*64.,128./uN),0.,1.); }`);
    this.motes = env.program(HEAD + `in vec4 vC; in float vR; out vec4 o; void main(){ float r=length(gl_PointCoord-.5)*2.,e=2.2/vR; o=vec4(vC.rgb*smoothstep(1.,1.-e,r)*(.72+.42*smoothstep(.55,1.,r)),1.); }`, HEAD + COMMON + `uniform vec3 uCam,uSun,uSunC; uniform mat3 uView; uniform vec2 uR,uOff; uniform float uF,uT,uFocus,uMax,uLens; uniform vec2 uSpan; out vec4 vC; out float vR;
      void main(){ float i=float(gl_VertexID)+uSpan.x; vec3 h=hash32(vec2(i,3.1)),g=hash32(vec2(i,8.7)); float z=mix(uSpan.y<0.?-15.:1.35,uSpan.y<0.?-1.4:4.6,h.z); vec3 P=vec3((h.x-.5)*(9.+abs(z)*1.1),h.y*(3.4+abs(z)*.25),z); P+=vec3(sin(uT*.11+g.x*40.),0.,cos(uT*.13+g.y*40.))*.5; P.y=mod(P.y-uT*(.05+.07*g.z),3.4+abs(z)*.25)+.02;
        vec3 q=(P-uCam)*uView; float k=length(P-uCam),c=abs(uLens*(1.-uFocus/k)); gl_Position=vec4((q.xy/uF/q.z+uOff)*min(uR.x,uR.y)/uR,0.,1.); if(q.z<.3)gl_Position=vec4(3.); vR=max(c*uMax,1.1); gl_PointSize=min(vR*2.+2.,250.);
        float w=uT*(.5+1.7*g.x)+g.y*50.,f=pow(max(sin(w),0.),14.)+.22*pow(max(sin(w*.37+2.),0.),6.),m=dot((P-uCam)/k,uSun); vC=vec4(uSunC*f*(.010+.085*(.36/pow(1.64-1.6*m,1.5)))*26./(1.+vR*vR*.10)*(.4+g.z),1.); }`);
    // the pieces of a broken one
    this.bits = env.program(HEAD + COMMON + WORLD + ICE(NC) + `in vec3 vN,vP; in float vE; flat in vec4 vQ; flat in float vA; uniform vec3 uCam; uniform float uPx; out vec4 o; vec3 turn(vec4 q,vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
      void main(){ vec3 n=normalize(vN),D=normalize(vP-uCam),N=turn(vQ,n); float age,hi,seam,px=uPx*length(vP-uCam); vec3 sl; vec2 at; ice(n,px,age,hi,sl,seam,at); float fe=smoothstep(.10,.75,hi),sg=length(sl); vec3 M=normalize(N+turn(vQ,sl)*.55); if(dot(M,D)>0.)M=-M; float F=.02+.98*pow(1.-max(dot(M,-D),.02),5.); F=2.*F/(1.+F); vec3 r=reflect(D,M);
        float e=vE/max(fwidth(vE),1e-4),rim=smoothstep(2.2,.5,e),cs=dot(D,uSun),fl=pow(max(dot(r,uSun),0.),40.),ed=.5+.5*sin(dot(at,vec2(23.,31.))); float op=clamp(.05+fe*.26+.34*smoothstep(.06,.55,sg)+rim*.22*ed,0.,.96); op=1.-pow(1.-op,.6/max(abs(dot(N,D)),.25)+.4);
        vec3 L=uSunC*vec3(.86,1.,1.30)*(.022*(.4+abs(dot(N,uSun)))*(1.+3.*pow(max(cs,0.),8.))+rim*.03*ed+fl*1.6)+(.30*(world(N,6.)+world(-N,6.))+world(vec3(0.,1.,0.),6.)*vec3(.50,.58,.74)); o=vec4(world(r,3.)*F*(1.-op*.5)+L*op,1.-(1.-F)*(1.-op))*vA*clamp(e*.8,0.,1.); }`,
    HEAD + `uniform sampler2D uVerts,uMove; uniform vec3 uCam,uAt; uniform mat3 uView; uniform vec2 uR,uOff; uniform float uF; out vec3 vN,vP; out float vE; flat out vec4 vQ; flat out float vA; vec3 turn(vec4 q,vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
      void main(){ int w=textureSize(uVerts,0).x; ivec2 c=ivec2(gl_VertexID%w,gl_VertexID/w); vec4 v=texelFetch(uVerts,c,0); int i=int(floor(v.w)); vec4 m=texelFetch(uMove,ivec2(i,0),0),q=texelFetch(uMove,ivec2(i,1),0),k=texelFetch(uMove,ivec2(i,2),0); vE=fract(v.w)*2.; vN=v.xyz; vQ=q; vA=m.w; vP=m.xyz+turn(q,v.xyz-k.xyz); vec3 e=(vP-uCam)*uView; gl_Position=e.z<.2?vec4(3.):vec4((e.xy/uF/e.z+uOff)*min(uR.x,uR.y)/uR,0.,1.); }`);
    this.final = p(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; out vec4 o; vec3 film(vec3 c){ float m=max(c.r,max(c.g,c.b)); return mix(aces(c),c/max(m,1e-4)*aces(vec3(m)).x,.35); }
      void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 c=texture(uT,u).rgb,b=texture(uB,u).rgb; c+=b*.024; vec2 q=u-.5; c*=.50*(1.-dot(q,q)*.62); c=max(mix(vec3(dot(c,vec3(.25,.60,.15))),c,1.08),0.); c=pow(c,vec3(1.10)); o=vec4(dither(toSRGB(film(c)),gl_FragCoord.xy),1.); }`);
    this.bloom = new Bloom(env, 6); this.noise = env.noise(512, 4, 7, 21); this.lut = env.texture(256, 32, 'rgba16', { data: null });
    const size = T === 2 && gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 4096 ? 2048 : 1024;
    Promise.all(['a', 'b'].map((n) => fetch(`frost/${n}-${size}.webp`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('frost/' + n)))).then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })))).then((m) => { this.maps = m; }, (e) => { this.lost = e; });
    this.iceN = size; this.yaw = 0; this.pitch = 0; this.zoom = 0; this.z = 0; this.vy = 0; this.seed = 5; this.vort = Array.from({ length: NV }, () => ({ x: this.any(), g: 0 })); this.birth(0.9); this.first = true;
  }
  rnd() { const x = Math.sin((this.seed += 1.37) * 127.1) * 43758.5453; return x - Math.floor(x); }
  any() { const y = this.rnd() * 2 - 1, a = this.rnd() * 6.283, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; }
  birth(now = 0) { // a new bubble; the first one is already there when we arrive
    this.now = now; this.ice = []; this.wob = [0.05, -0.02, 0.02, 0.015, 0.01].map((v) => ({ x: now ? v * 0.3 : v, v: 0 })); this.nextSeed = 1.3; this.calm = 0;
    this.vort.forEach((v, i) => { v.g = i < 2 ? 0 : (i % 2 ? 1 : -1) * (0.012 + 0.03 * this.rnd()); });
  }
  // Struck at p: cracks run out from there, and pieces come away as they pass
  shatter(p, sound) {
    const { env } = this, gl = env.gl, n = [60, 120, 200][env.tier], S = [p]; while (S.length < n) { const q = this.any(); if (q[1] > -0.85 && this.rnd() < 0.10 + Math.exp(-2.6 * Math.acos(clamp(V.dot(p, q), -1, 1)))) S.push(q); }
    const { verts, from } = shards(S); for (let i = 0; i < n; i++) { // and crumbs
      const c = V.norm(V.add(S[i], V.mul(this.any(), 0.12))), a = V.mul(V.norm(V.cross(c, this.any())), 0.010 + 0.022 * this.rnd() ** 2), b = V.mul(V.cross(c, a), 0.4 + this.rnd()); from.push([verts.length, 3, c]); [V.add(c, a), V.sub(c, V.add(V.mul(a, 0.6), b)), V.sub(c, V.sub(V.mul(a, 0.3), b))].forEach((q) => verts.push([...q, n + i, 0.5])); }
    const W = 256, H = Math.ceil(verts.length / W), d = new Float32Array(W * H * 4); verts.forEach((v, i) => d.set([v[0], v[1], v[2], v[3] + v[4] * 0.5], i * 4)); if (this.vt) env.free(this.vt, this.mv); this.vt = env.texture(W, H, 'data32', { filter: 'nearest', data: d }); this.mv = env.texture(2 * n, 3, 'data32', { filter: 'nearest', data: new Float32Array(n * 24) });
    this.pieces = from.map(([first, count, m], i) => { const a = Math.acos(clamp(V.dot(p, m), -1, 1)), away = V.norm(V.add(V.sub(m, V.mul(p, V.dot(m, p))), [1e-4, 0, 0])); const wild = i < n ? 1 : 2.2; return { first, count, m, wait: a * 0.16, x: V.add([0, 0.86, 0], m), v: V.add(V.add(V.mul(m, (0.15 + 0.6 * this.rnd()) * wild), V.mul(p, -1.2 * Math.exp(-a * 1.6))), V.add(V.mul(away, 0.35 * Math.exp(-a)), V.mul([this.rnd() - 0.5, this.rnd(), this.rnd() - 0.5], 0.5 * wild))), q: [0, 0, 0, 1], w: V.mul(this.any(), (1 + 6 * this.rnd() ** 2) * wild), a: 1, lies: 0, heavy: 1.7 - 0.9 * this.rnd() }; });
    this.broke = 0; this.struck = p; this.tinkle = 0; sound.hit(0.5);
  }
  fall(dt, sound) {
    this.broke += dt; if (this.broke < 1.7 && (this.tinkle -= dt) < 0) { this.tinkle = 0.05 + 0.16 * this.rnd(); sound.hit(this.rnd()); }
    for (const k of this.pieces) {
      if (this.broke < k.wait) continue; const floor = 0.035 + 0.03 * Math.sin(k.first);
      if (k.x[1] > floor) { // light as they are, they flutter down
        k.v = V.add(k.v, V.mul([-k.v[0] * 0.9, -4.2 - k.v[1] * k.heavy, -k.v[2] * 0.9], dt)); k.x = V.add(k.x, V.mul(k.v, dt)); const s = Math.hypot(...k.w); k.w = V.mul(k.w, 1 - 0.5 * dt); const c = Math.cos(s * dt / 2), g = Math.sin(s * dt / 2) / (s || 1); k.q = qm([k.w[0] * g, k.w[1] * g, k.w[2] * g, c], k.q); k.w = V.add(k.w, V.mul([Math.sin(k.first + this.broke * 9), 0, Math.cos(k.first * 1.7 + this.broke * 8)], 7 * dt)); const l = Math.hypot(...k.q); k.q = k.q.map((v) => v / l);
      } else { // and settle flat on the snow, where they fade
        k.lies += dt; const u = turn(k.q, k.m), s = u[1] < 0 ? -1 : 1, up = V.norm([0.35 * Math.sin(k.first * 3.1), s, 0.35 * Math.cos(k.first * 2.3)]), ax = V.cross(u, up), sn = Math.hypot(...ax), an = Math.atan2(sn, V.dot(u, up)) * ease(9, dt); if (sn > 1e-3) { const g = Math.sin(an / 2) / sn; k.q = qm([ax[0] * g, ax[1] * g, ax[2] * g, Math.cos(an / 2)], k.q); }
      }
      k.a = 1 - soft(1.0, 3.2, k.lies);
    }
    if (this.pieces.every((k) => k.a <= 0)) this.pieces = null;
  }
  // is there ice at p yet?
  solid(p) { return this.ice.some((q) => this.now - q.t > Math.acos(clamp(V.dot(p, q.c), -1, 1)) * q.size * q.dur * 1.05); }
  freeze(c, size = 0.70 + 0.22 * this.rnd()) { if (this.ice.length >= this.NC) return; let a = V.cross(c, this.any()); a = V.norm(a); this.ice.push({ c, a, t: this.now, kind: this.ice.length % 2, size, dur: 12.5 / (0.85 + 0.3 * this.rnd()), spin: (this.rnd() - 0.5) * 0.9 }); }
  *start() {
    const { env } = this, gl = env.gl, T = env.tier, mu = SUN[1], n = [[144, 72], [192, 96], [256, 128]][T];
    const tt = env.target(256, 64), mt = env.target(32, 32), at = env.target(...n); env.pass(this.tr, tt, { uN: [256, 64], uHaze: 1.1 }); env.pass(this.multi, mt, { uTr: tt.tex, uHaze: 1.1 }); env.pass(this.sky, at, { uTr: tt.tex, uMs: mt.tex, uN: n, uMu: mu, uHaze: 1.1 }); yield;
    this.sunC = sunlight(0.01, mu, 1.1).map((x) => x * 20 * EX);
    this.wn = [1024, 2048, 2048][T]; this.world = env.target(this.wn, this.wn / 2, 'rgba16', { wrap: 'repeat', mip: true }); env.pass(this.bake, this.world, { uAir: at.tex, uSun: SUN, uNoise: this.noise, uSunC: this.sunC, uN: [this.wn, this.wn / 2], uEx: EX }); gl.bindTexture(gl.TEXTURE_2D, this.world.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.generateMipmap(gl.TEXTURE_2D); env.free(tt, mt, at); { const n = T ? 1024 : 512; this.base = env.target(n, n, 'rgba16'); env.pass(this.level, this.base, { uNoise: this.noise, uN: n }); } yield;
    { const W = 256, HH = 32; gl.bindTexture(gl.TEXTURE_2D, this.lut); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, W, HH, 0, gl.RGBA, gl.FLOAT, film(W, HH)); } yield;
    const N = this.fn = [96, 192, 320][T]; this.cube = [0, 1].map(() => { const x = gl.createTexture(); env.textures.add(x); gl.bindTexture(gl.TEXTURE_CUBE_MAP, x); for (let i = 0; i < 6; i++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGBA16F, N, N, 0, gl.RGBA, gl.HALF_FLOAT, null); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, k, v);
      return { x, fbo: Array.from({ length: 6 }, (_, i) => { const b = gl.createFramebuffer(); env.fbos.add(b); gl.bindFramebuffer(gl.FRAMEBUFFER, b); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, x, 0); return { fbo: b, w: N, h: N }; }) }; });
    this.stir(0, 0, 1); for (let i = 0; i < 30; i++) { this.swirl(0.09); this.stir(0.09, i * 0.09); if (i % 6 === 5) yield; }
    while (!this.maps) { if (this.lost) throw this.lost; yield; }
    const ax = gl.getExtension('EXT_texture_filter_anisotropic'); this.plates = []; for (const m of this.maps) { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, m); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const q = env.target(m.height, m.height, 'rgba8', { mip: true }); env.pass(this.prep, q, { uA: x }); gl.bindTexture(gl.TEXTURE_2D, q.tex); if (ax) gl.texParameterf(gl.TEXTURE_2D, ax.TEXTURE_MAX_ANISOTROPY_EXT, [1, 2, 4][T]); gl.generateMipmap(gl.TEXTURE_2D); gl.deleteTexture(x); m.close(); this.plates.push(q.tex); yield; }
    this.maps = null;
    // we arrive when the first feathers are well on their way
    const still = { zoom: 0, taps: [], down: false, idle: 0, dx: 0, dy: 0, x: 0, y: 0 }; for (let i = 0; i < 122; i++) { this.frame({ t: i * 0.05, dt: 0.05, w: 100, h: 100, input: still, sound: { hit() {} }, blind: true }); if (i % 12 === 11) yield; }
  }
  // The swirls carry each other round the sphere
  drift(p, skip) { let v = [0, 0, 0]; for (const k of this.vort) if (k !== skip) v = V.add(v, V.mul(V.cross(k.x, p), k.g / (1.02 - V.dot(k.x, p)))); return v; }
  swirl(dt) { const v = this.vort.map((k) => this.drift(k.x, k)); this.vort.forEach((k, i) => { k.x = V.norm(V.add(k.x, V.mul(v[i], dt))); }); }
  stir(dt, t, fill = 0) { const { env } = this, gl = env.gl; this.flow.use({ uOld: this.cube[0].x, uV: this.vort.flatMap((k) => [...k.x, k.g]), uDt: dt, uT: t, uN: this.fn, uFill: fill }); for (let i = 0; i < 6; i++) { env.bind(this.cube[1].fbo[i]); this.flow.use({ uFace: i }); gl.drawArrays(gl.TRIANGLES, 0, 3); } this.cube.reverse(); }
  resize(w, h) {
    const { env } = this, s = 2; env.free(this.hdr, this.ground, this.mist); this.hdr = env.target(w, h, 'rgba16'); const a = Math.ceil(w / s), b = Math.ceil(h / s); this.ground = env.target(a, b, 'rgba16', { mip: true }); this.mist = env.target(a, b, 'rgba16'); this.bloom.resize(w, h);
  }
  frame({ t, dt, w, h, input, sound, blind }) { // blind: live on, but do not draw
    const { env } = this, gl = env.gl, asp = w / h, nar = asp < 0.8, mn = Math.min(w, h); dt = Math.min(dt, 0.05);
    this.now += dt; this.zoom = clamp(this.zoom + input.zoom, -0.3, 1.15); this.z = lerp(this.z, this.zoom, ease(3.5, dt));
    if (input.down) { this.vy = lerp(this.vy, -input.dx * 3.2 / Math.max(dt, 0.004) * 0.8, 0.35); this.pitch = clamp(this.pitch - input.dy * 1.1, -0.05, 0.42); } else this.vy = lerp(this.vy, input.idle > 4 ? 0.035 * Math.sin(t * 0.13) - 0.30 * Math.sin(this.yaw) : 0, ease(1.2, dt));
    this.yaw += this.vy * dt;
    const grow = soft(0, 1.7, this.now), R = Math.max(0.02, grow), C = [0, 0.86 * R, 0], el = 0.035 + this.pitch, far = lerp(6.3, 2.25, soft(-0.3, 1.15, this.z) ) , look = [0, lerp(0.80, 0.98, soft(0, 1, this.z)), 0], cam = V.add(look, V.mul([Math.sin(this.yaw) * Math.cos(el), Math.sin(el), Math.cos(this.yaw) * Math.cos(el)], far)), view = V.look(cam, look), uF = nar ? 0.225 : 0.235, uOff = [0, nar ? 0.02 : -0.02];
    // it wobbles while it is water, less and less as the ice takes hold
    const age = this.ice.length ? this.now - this.ice[0].t : 0, stiff = 1 - soft(2, 9, age); this.wob.forEach((m, i) => { m.v += (-m.x * (46 + i * 9) - m.v * (1.1 + 5 * (1 - stiff))) * dt; m.x += m.v * dt; }); const [a, b, c, d, e] = this.wob.map((m) => m.x * (0.15 + 0.85 * stiff)), W = [a + 0.012, b, c, b, -2 * a - 0.024 + 0, d, c, d, a + e + 0.012]; { const tr = (W[0] + W[4] + W[8]) / 3; W[0] -= tr; W[4] -= tr; W[8] -= tr; }
    // crystals set out from the snow first, then anywhere
    const free = this.ice.length < this.NC - 4; if (free && !this.gone && this.now > this.nextSeed) { let best = null, m = -9; for (let i = 0; i < 14; i++) { let p = this.any(); if (this.ice.length < 3) p = V.norm(this.first ? [[-0.42, 0.02, 0.9], [0.55, -0.6, 0.7], [0.5, 0.75, 0.2]][this.ice.length] : [p[0], -0.62 + 0.1 * this.rnd(), p[2]]); const g = Math.min(4, ...this.ice.map((q) => Math.acos(clamp(V.dot(q.c, p), -1, 1)))); if (g > m) { m = g; best = p; } } this.freeze(best); this.nextSeed = this.now + (this.ice.length < 3 ? 0.5 : 0.75); }
    const touch = (x, y) => { const d = V.norm(V.m3(view, [((x * 2 - 1) * w / mn - uOff[0]) * uF, ((y * 2 - 1) * h / mn - uOff[1]) * uF, 1])), o = V.mul(V.sub(cam, C), 1 / R), b = V.dot(o, d), q = b * b - V.dot(o, o) + 1; return q > 0 && !this.gone ? V.norm(V.add(o, V.mul(d, -b - Math.sqrt(q)))) : null; };
    for (const p of input.taps) { const at = touch(p.x, p.y); if (!at) continue; if (this.solid(at)) this.burst = at; else { sound.hit(p.x); this.freeze(at); } }
    // a hand passing over the film drags it along: one swirl on either side
    { const p = this.vort[0], q = this.vort[1], k = Math.exp(-1.1 * dt); p.g *= k; q.g *= k; const v = Math.hypot(input.dx * w, input.dy * h) / mn / Math.max(dt, 0.004); if (v > 0.05 && input.idle < 0.3) { const at = touch(input.x, input.y); if (at) { const dir = V.add(V.mul(view.slice(0, 3), input.dx * w), V.mul(view.slice(3, 6), input.dy * h)), side = V.norm(V.cross(at, V.norm(dir))), g = Math.min(0.10, 0.05 * v); p.x = V.norm(V.add(at, V.mul(side, 0.28))); q.x = V.norm(V.sub(at, V.mul(side, 0.28))); p.g = lerp(p.g, -g, 0.3); q.g = lerp(q.g, g, 0.3); } } }
    // left alone long enough, it gives way by itself
    const last = this.ice[this.ice.length - 1]; if (!this.gone && !free && this.now - last.t > 26 && input.idle > 8) this.burst = V.norm([0.5, 0.45, 0.8]);
    if (this.burst) { this.shatter(this.burst, sound); this.burst = null; this.held = this.now; this.gone = true; }
    if (this.pieces) this.fall(dt, sound); if (this.gone && this.broke > 2.6) { this.gone = this.first = false; this.birth(); }
    for (const q of this.ice) { const k = 1 - soft(1.5, 6, this.now - q.t); if (k > 0) { q.c = V.norm(V.add(q.c, V.mul(this.drift(q.c), k * dt))); q.a = V.m3(V.rot(q.c, q.spin * k * dt), q.a); q.a = V.norm(V.sub(q.a, V.mul(q.c, V.dot(q.a, q.c)))); } }
    if (stiff > 0.02) { this.swirl(dt); this.stir(dt, t); }
    if (blind) return;
    const pad = Array.from({ length: this.NC }, (_, i) => this.ice[i] || { c: [0, 1, 0], a: [1, 0, 0], t: 1e9, kind: 0, size: 1, dur: 1 }), K = { uC: pad.flatMap((q) => [...q.c, q.t]), uX: pad.flatMap((q) => [...q.a, q.kind]), uS: pad.flatMap((q) => [q.size, q.dur]), uIceA: this.plates[0], uIceB: this.plates[1], uNow: this.gone ? this.held : this.now, uIceN: this.iceN, uWorld: this.world.tex, uSun: SUN, uSunC: this.sunC, uNoise: this.noise, uBase: this.base.tex, uBall: [...C, this.gone ? 0 : R], uCam: cam, uView: view, uF, uOff };
    const g = this.ground, lens = 1, focus = far - 0.62 * R, blur = 0.030 / uF * Math.min(g.w, g.h) * 0.5; // the lens spreads a far point over 1.7 degrees
    env.pass(this.land, g, { ...K, uBall: [...C, R], uShade: this.gone ? 1 - soft(0.1, 0.7, this.broke) : 1, uR: [g.w, g.h], uPx: 2 * uF / Math.min(g.w, g.h), uFocus: focus, uLens: lens }); gl.bindTexture(gl.TEXTURE_2D, g.tex); gl.generateMipmap(gl.TEXTURE_2D);
    env.pass(this.blur, this.mist, { uT: g.tex, uR: [g.w, g.h], uMax: blur });
    const specks = (to, from, n, side, s) => { env.bind(to); env.blend('add'); this.motes.use({ uCam: cam, uSun: SUN, uSunC: this.sunC, uView: view, uR: [to.w, to.h], uOff, uF, uT: t, uFocus: focus, uMax: blur * s, uLens: lens, uSpan: [from, side] }); gl.drawArrays(gl.POINTS, 0, n); env.blend(null); };
    specks(this.mist, 0, 60, -1, 1);
    env.pass(this.draw, this.hdr, { ...K, uLand: g.tex, uSoft: this.mist.tex, uLut: this.lut, uFilm: this.cube[0].x, uR: [w, h], uWob: W, uPx: 2 * uF / mn, uWN: this.wn });
    if (this.pieces) {
      const P = this.pieces, m = new Float32Array(P.length * 12), n = P.length; P.forEach((k, i) => { m.set([...k.x, k.a], i * 4); m.set(k.q, (n + i) * 4); m.set([...k.m, 0], (2 * n + i) * 4); }); env.update(this.mv, n, 3, 'data32', m);
      const order = P.filter((k) => k.a > 0).sort((a, b) => V.dot(V.sub(b.x, cam), view.slice(6, 9)) - V.dot(V.sub(a.x, cam), view.slice(6, 9))); env.bind(this.hdr); env.blend('over'); this.bits.use({ ...K, uNow: this.held, uVerts: this.vt, uMove: this.mv, uR: [w, h], uPx: 2 * uF / mn }); for (const k of order) gl.drawArrays(gl.TRIANGLES, k.first, k.count); env.blend(null);
    }
    specks(this.hdr, 400, 14, 1, w / g.w);
    env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr), uR: [w, h] });
  }
}
