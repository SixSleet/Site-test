import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';

// Units: Schwarzschild radius = 1. Photon sphere 1.5, innermost stable orbit 3.
const OCT = `vec2 sq(vec3 d){ d/=abs(d.x)+abs(d.y)+abs(d.z); if(d.z<0.)d.xy=(1.-abs(d.yx))*vec2(d.x<0.?-1.:1.,d.y<0.?-1.:1.); return d.xy*.5+.5; }
vec3 dirOf(vec2 u){ u=u*2.-1.; vec3 d=vec3(u,1.-abs(u.x)-abs(u.y)); if(d.z<0.)d.xy=(1.-abs(d.yx))*vec2(d.x<0.?-1.:1.,d.y<0.?-1.:1.); return normalize(d); }
const vec3 POLE=vec3(-.2794,.8240,.4929), HEART=vec3(-.9354,-.3480,.0515);
`;
// The Milky Way, painted once onto a sphere folded into a square
const SKY = HEAD + COMMON + OCT + `uniform float uN; out vec4 o;
float n3(vec3 p){ vec3 i=floor(p),f=p-i; f=f*f*f*(f*(f*6.-15.)+10.); vec2 e=vec2(0.,1.); 
#define H(v) hash12((i+v).xy+(i+v).z*vec2(37.17,17.73))
  return mix(mix(mix(H(e.xxx),H(e.yxx),f.x),mix(H(e.xyx),H(e.yyx),f.x),f.y),mix(mix(H(e.xxy),H(e.yxy),f.x),mix(H(e.xyy),H(e.yyy),f.x),f.y),f.z); }
const mat3 T=mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64);
float fbm(vec3 p,int n){ float s=0.,a=.5; for(int i=0;i<n;i++){ s+=a*n3(p); p=T*p*2.03+7.3; a*=.52; } return s; }
float ridge(vec3 p,int n){ float s=0.,a=.5,w=1.; for(int i=0;i<n;i++){ float r=1.-abs(n3(p)*2.-1.); r*=r*w; w=clamp(r*1.8,0.,1.); s+=a*r; p=T*p*2.1+3.1; a*=.55; } return s; }
void main(){ vec3 d=dirOf(gl_FragCoord.xy/uN); float b=dot(d,POLE),c=dot(d,HEART); vec3 w=vec3(fbm(d*2.3+11.,4),fbm(d*2.3+31.,4),fbm(d*2.3+53.,4))-.5; float bw=b+w.x*.16;
  float core=exp(-(1.-c)*4.2),band=exp(-bw*bw*mix(42.,13.,core))+.22*exp(-bw*bw*6.); float cl=fbm(d*5.+w*2.2,6),fine=fbm(d*17.+w*3.,5);
  float lane=ridge(d*3.1+w*1.9+5.,6),dust=smoothstep(.34,.74,lane+.30*fine-.05)*exp(-bw*bw*62.)*(.55+.6*core)+.55*smoothstep(.5,.9,fbm(d*3.4+w*2.7+71.,5)*1.5)*exp(-bw*bw*16.);
  vec3 star=mix(vec3(.36,.52,1.05),vec3(1.12,.80,.52),clamp(core*1.5+.25*(cl-.4),0.,1.)); vec3 l=star*band*(.11+.85*pow(cl,2.2)+.40*core)*(.45+1.05*fine);
  l*=exp(-dust*vec3(1.5,2.2,3.0)*1.35);
  /* gas that glows where hot stars were born, and dust that only scatters blue */
  float h=smoothstep(.56,.86,fbm(d*4.2+w*3.2+23.,6)*1.25)*exp(-bw*bw*13.),r=smoothstep(.50,.95,ridge(d*2.4+w*2.6+41.,6)); l+=vec3(.62,.10,.17)*h*h*(.15+1.1*fine)*.24; l+=vec3(.030,.095,.26)*r*(.18+.82*band)*.30*(1.-.6*dust);
  /* the crowd of stars too faint to tell apart */
  vec3 k=hash32(gl_FragCoord.xy*1.37+3.); l+=(band*.9+.04)*exp(-dust*2.4)*pow(k.x,40.)*mix(vec3(1.,.78,.58),vec3(.66,.80,1.2),k.y)*.85*(.4+cl);
  o=vec4(max(l,0.)*.45+vec3(.0005,.0009,.0024),1.); }`;
const TRACE = (steps, k, sheets) => HEAD + COMMON + OCT + `
uniform vec2 uRes,uJit; uniform vec3 uCam; uniform mat3 uView; uniform float uFov,uT,uN,uSeed; uniform sampler2D uNoise,uSky; uniform vec4 uStar[4];
out vec4 o;
const float RIN=2.72, ROUT=13.5;
vec3 blackbody(float t){ // t in kilokelvin, normalised hue
  vec3 c; float x=t*10.;
  c.r = t<6.6 ? 1. : clamp(1.292936*pow(x-60.,-.1332047592),0.,1.);
  c.g = t<6.6 ? clamp(.39008*log(x)-.63184,0.,1.) : clamp(1.12989*pow(x-60.,-.0755148492),0.,1.);
  c.b = t>=6.6 ? 1. : t<=1.9 ? 0. : clamp(.54321*log(x-10.)-1.19625,0.,1.);
  return c*c; }
// clumps, streaks and threads, all wound up by the faster gas inside
vec2 gas(float r,float a,float age,float s){
  float w=2.6*pow(r,-1.5),u=(a-w*age)/6.2831853;
  vec4 n=textureLod(uNoise,vec2(u*2.+s,r*.115+s*1.7),0.);
  vec4 m=textureLod(uNoise,vec2(u*5.+n.g*.12-s,r*.42+n.r*.16+s),0.);
  vec4 q=textureLod(uNoise,vec2(u*9.+s+m.r*.05,r*1.55+m.g*.22),0.), z=textureLod(uNoise,vec2(u*13.-s,r*5.2+q.r*.35),0.);
  return vec2(n.r*.46+m.r*.36+q.b*.18+(z.a-.5)*.16, z.g*.55+q.a*.45); }
vec4 disk(vec3 p,vec3 rd,int layer){
  float r=length(p.xz); if(r<RIN||r>ROUT) return vec4(0.);
  float a=atan(p.z,p.x);
  // shear would wind the texture up forever, so cross-fade two resetting copies
  const float P=26.; float f=fract(uT/P),g2=fract(uT/P+.5);
  vec2 G=mix(gas(r,a,f*P+6.,.13),gas(r,a,g2*P+6.,.61),abs(f*2.-1.)); float n=G.x;
  float edge=smoothstep(RIN,RIN+.55,r)*smoothstep(ROUT,ROUT-7.5,r);
  float up=layer==0?0.:1.; // the outer sheets only hold the tops of the thickest clumps
  float den=smoothstep(.22+.20*r/ROUT+up*.22,.84+up*.10,n)*edge;
  float beta=sqrt(.5/(r-1.)); vec3 vd=vec3(-p.z,0.,p.x)/r;
  float g=sqrt(1.-1./r)*sqrt(1.-beta*beta)/(1.-beta*dot(vd,-rd));
  float T=(5.3-up*1.0)*pow(RIN/r,.62)*(.78+.42*n);
  float I=pow(RIN/r,2.0)*(5.0-up*3.2);
  for(int i=0;i<4;i++){ vec4 s=uStar[i]; if(s.w<=0.) continue; // infalling stars, torn into arcs
    float da=a-s.y; da=mod(da+3.14159265,6.2831853)-3.14159265; float str=.09+s.z*.16;
    da+=(r-s.x)*(.25+s.z*.5); // trailing arm: farther out lags behind
    da=mod(da+3.14159265,6.2831853)-3.14159265;
    float b=exp(-da*da/(str*str)-(r-s.x)*(r-s.x)/(.12+s.z*.25))*s.w; den+=b*1.3; I+=b*9.; T+=b*3.; }
  // gas is a thickness, not a sheet of paper: the flatter the ray, the more of it lies in the way
  float op=1.-exp(-clamp(den,0.,1.6)*(.55+.25*up)/max(abs(rd.y),.18));
  vec3 c=blackbody(clamp(T*g,1.,14.))*I*pow(g,3.3)*(.18+1.35*n)*(.62+.76*G.y);
  return vec4(c*op,op*(.90+.06*up)); }
vec3 stars(vec3 d,vec3 dx,vec3 dy){ vec3 a=abs(d); vec2 P,X,Y; float m,mx,my,face;
  if(a.x>a.y&&a.x>a.z){ P=d.yz; X=dx.yz; Y=dy.yz; m=a.x; mx=dx.x*sign(d.x); my=dy.x*sign(d.x); face=d.x>0.?0.:1.; }
  else if(a.y>a.z){ P=d.xz; X=dx.xz; Y=dy.xz; m=a.y; mx=dx.y*sign(d.y); my=dy.y*sign(d.y); face=d.y>0.?2.:3.; }
  else { P=d.xy; X=dx.xy; Y=dy.xy; m=a.z; mx=dx.z*sign(d.z); my=dy.z*sign(d.z); face=d.z>0.?4.:5.; }
  vec2 uv=P/m; X=(X*m-P*mx)/(m*m); Y=(Y*m-P*my)/(m*m); vec3 c=vec3(0.); float crowd=exp(-pow(dot(d,POLE)*3.2,2.));
  // a star is a point, spread over the pixel. Where gravity stretches the sky, it is stretched too.
  for(int l=0;l<3;l++){ float n=l==0?15.:l==1?37.:88.; vec2 g=uv*n,id=floor(g); vec3 h=hash32(id+face*131.+float(l)*57.),k=hash32(id*1.7+face*31.+float(l)*13.); vec2 q=g-id-.25-.5*h.xy; float w=uN*n*(l==0?.52:.40);
    float A=w*w+n*n*.42*(X.x*X.x+Y.x*Y.x),B=n*n*.42*(X.x*X.y+Y.x*Y.y),C=w*w+n*n*.42*(X.y*X.y+Y.y*Y.y),D=A*C-B*B; float e=(C*q.x*q.x-2.*B*q.x*q.y+A*q.y*q.y)/D; float on=step(l==0?.72:l==1?.80-.25*crowd:.90-.45*crowd,h.z);
    float M=(l==0?.090:l==1?.030:.010)*pow(k.x+.0015,-.67); float big=max(A,C); vec3 hue=mix(vec3(1.,.66,.42),vec3(.62,.78,1.25),smoothstep(.1,.75,k.y));
    float s=exp(-e)*uN*uN*n*n/sqrt(D)*.75; if(l==0)s+=.012*M/(1.+e*.9)*smoothstep(26.,0.,e); c+=on*hue*M*s*smoothstep(.030,.006,big); }
  return c*5.2; }
void main(){
  vec2 uv=((gl_FragCoord.xy+uJit)*2.-uRes)/min(uRes.x,uRes.y);
  vec3 d=normalize(uView*vec3(uv*uFov,1.)),p=uCam,v=d; vec3 L=cross(p,v); float h2=dot(L,L);
  vec3 col=vec3(0.); float tr=1.; bool fell=false; float rp=length(p.xz);
  p+=v*fract(ign(gl_FragCoord.xy)+uSeed)*.3; rp=length(p.xz);
  for(int i=0;i<${steps};i++){
    float r2=dot(p,p),r=sqrt(r2);
    if(r<1.02){fell=true;break;}
    if(r>16.&&dot(p,v)>0.) break;
    float dt=r*${k}*(1.-.45*smoothstep(4.,1.4,r));
    // leapfrog through a = -3/2 h^2 r / |r|^5
    vec3 vm=v-.75*h2*p/(r2*r2*r)*dt; vec3 q=p+vm*dt; float q2=dot(q,q); v=vm-.75*h2*q/(q2*q2*sqrt(q2))*dt; float rq=length(q.xz);
    if(tr>.02&&abs(p.y)<rp*.05+abs(vm.y)*dt+.01){ vec3 dir=normalize(vm); float way=p.y>0.?1.:-1.;
      for(int j=0;j<${sheets};j++){ float s=${sheets === 1 ? '0.' : '(1.-float(j))*way*.036'},A=p.y-s*rp,B=q.y-s*rq; if(A*B<0.){ vec4 c=disk(mix(p,q,A/(A-B)),dir,j==${sheets === 1 ? '0' : '1'}?0:1); col+=tr*c.rgb; tr*=1.-c.a; } } }
    col+=tr*vec3(1.,.40,.14)*exp(-abs(q.y)*4.2)*smoothstep(RIN-.2,RIN+1.4,rq)*exp(-rq*.40)*dt*.10; // thin hot haze either side of the disk
    p=q; rp=rq; }
  vec3 D=normalize(v),X=dFdx(D),Y=dFdy(D);
  if(!fell&&tr>.02){ float lod=log2(max(max(length(X),length(Y))*float(textureSize(uSky,0).x)*.36,1.)); col+=tr*(textureLod(uSky,sq(D),lod).rgb+stars(D,X,Y)); }
  o=vec4(col,1.); }`;

export default class Gravity {
  constructor(env) {
    const T = env.tier; this.env = env;
    this.maxPixels = [0.3e6, 0.62e6, 1.9e6][T];
    this.trace = env.program(TRACE(...[[70, '.13', 1], [95, '.105', 3], [150, '.075', 3]][T]));
    this.paint = env.program(SKY); this.bloom = new Bloom(env, 7);
    this.mix = env.program(HEAD + `uniform sampler2D uOld,uNew; uniform float uA; out vec4 o; void main(){ ivec2 p=ivec2(gl_FragCoord.xy); o=mix(sane(texelFetch(uOld,p,0),400.),sane(texelFetch(uNew,p,0),400.),uA); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uRes; out vec4 o; vec3 film(vec3 c){ float m=max(c.r,max(c.g,c.b)); return mix(aces(c),c/max(m,1e-4)*aces(vec3(m)).x,.45); }
      void main(){ vec2 u=gl_FragCoord.xy/uRes; vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.075,s=vec3(0.); for(int i=1;i<9;i++){ float x=.0065*float(i*i),w=exp(-float(i)*.33); s+=(max(texture(uB,u+vec2(x,0.)).rgb-1.2,0.)+max(texture(uB,u-vec2(x,0.)).rgb-1.2,0.))*w; } c+=s*vec3(.55,.62,1.)*.0075; /* the streak a wide lens draws */
      vec2 q=u-.5; c*=1.-dot(q,q)*.55; o=vec4(dither(toSRGB(film(c*.86)),gl_FragCoord.xy),1.); }`);
    this.noise = env.noise(256, 4, 6, 3); this.sn = [512, 1536, 2048][T]; this.sky = env.target(this.sn, this.sn, 'rgba16', { mip: true });
    this.yaw = 0.6; this.pitch = 0.13; this.dist = 17; this.vy = 0; this.vp = 0; this.zoom = 0; this.n = 0;
    this.stars = []; this.auto = 4;
  }
  *start() { // the sky is painted in strips, so no frame has to wait for all of it
    const { env, sky, sn } = this, gl = env.gl, k = 16; gl.enable(gl.SCISSOR_TEST);
    try { for (let i = 0; i < k; i++) { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, i * sn / k, sn, sn / k); env.pass(this.paint, sky, { uN: sn }); gl.disable(gl.SCISSOR_TEST); if (i % 4 === 3) yield; } } finally { gl.disable(gl.SCISSOR_TEST); }
    gl.bindTexture(gl.TEXTURE_2D, sky.tex); gl.generateMipmap(gl.TEXTURE_2D);
  }
  resize(w, h) { this.env.free(this.hdr, this.sum); this.hdr = this.env.target(w, h, 'rgba16'); this.sum = this.env.pair(w, h, 'rgba16'); this.bloom.resize(w, h); this.fresh = true; }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, asp = w / h, D = Math.max(dt, 0.004);
    if (input.down) { this.vy = lerp(this.vy, -input.dx * 4.5 * Math.max(1, asp) / D, 0.5); this.vp = lerp(this.vp, -input.dy * 3 / D, 0.5); }
    else { this.vy = lerp(this.vy, 0.045, ease(1.6, dt)); this.vp = lerp(this.vp, input.idle > 6 ? (0.13 + 0.1 * Math.sin(t * 0.09) - this.pitch) * 0.25 : 0, ease(2, dt)); }
    this.yaw += clamp(this.vy, -5, 5) * dt; this.pitch = clamp(this.pitch + clamp(this.vp, -4, 4) * dt, -1.45, 1.45);
    this.zoom = clamp(this.zoom + input.zoom, -0.5, 1);
    const want = (asp < 0.8 ? 19 : 17) * Math.exp(-this.zoom * 0.95), was = this.dist; this.dist = lerp(this.dist, want, ease(4, dt));
    const cp = Math.cos(this.pitch), cam = [cp * Math.cos(this.yaw) * this.dist, Math.sin(this.pitch) * this.dist, cp * Math.sin(this.yaw) * this.dist];
    let view = V.look(cam, [0, 0, 0]);
    // a slight roll makes the disk cut the frame diagonally
    view = V.mm3(view, V.rot([0, 0, 1], asp < 0.8 ? 0.5 : 0.2));
    const fov = asp < 0.8 ? 0.5 : 0.56;
    for (const tap of input.taps) this.drop(cam, view, fov, tap, w, h, sound);
    this.auto -= dt;
    if (this.auto < 0 && input.idle > 8) { this.auto = 9 + Math.random() * 6; this.stars.push({ r: 11, a: Math.random() * 6.28, age: 0 }); }
    const S = new Float32Array(16);
    this.stars = this.stars.filter((s) => s.r > 2.6).slice(-4);
    this.stars.forEach((s, i) => { s.age += dt; s.a += 2.6 * Math.pow(s.r, -1.5) * dt; s.r -= dt * (0.25 + 2.2 / s.r); S.set([s.r, s.a, Math.min(s.age * 0.35, 3), clamp(s.age * 2, 0, 1) * clamp((s.r - 2.6) * 1.2, 0, 1)], i * 4); });
    // each frame looks through a slightly different spot in every pixel; the average has smooth edges
    const i = this.n++ % 8, H = (n, b) => { let f = 1, r = 0; while (n > 0) { f /= b; r += f * (n % b); n = Math.floor(n / b); } return r; }, move = Math.abs(this.vy) + Math.abs(this.vp) + Math.abs(this.dist - was) / D * 0.12;
    env.pass(this.trace, this.hdr, { uRes: [w, h], uJit: [H(i + 1, 2) - 0.5, H(i + 1, 3) - 0.5], uSeed: i * 0.618, uCam: cam, uView: view, uFov: fov, uT: t, uN: 2 * fov / Math.min(w, h), uNoise: this.noise, uSky: this.sky.tex, uStar: S });
    env.pass(this.mix, this.sum.b, { uOld: this.sum.a.tex, uNew: this.hdr.tex, uA: this.fresh ? 1 : clamp(0.30 + move * 1.6, 0, 1) }); this.sum.swap(); this.fresh = false;
    env.pass(this.final, null, { uT: this.sum.a.tex, uB: this.bloom.run(this.sum.a, 0, 1), uRes: [w, h] });
  }
  drop(cam, view, fov, tap, w, h, sound) {
    const m = Math.min(w, h), x = (tap.x * 2 - 1) * w / m * fov, y = (tap.y * 2 - 1) * h / m * fov;
    const d = V.norm(V.m3(view, [x, y, 1])), k = -cam[1] / d[1], p = V.add(cam, V.mul(d, k));
    let r = Math.hypot(p[0], p[2]); if (!(k > 0) || !isFinite(r)) { r = 9; }
    this.stars.push({ r: clamp(r, 5, 11), a: Math.atan2(p[2], p[0]), age: 0 }); sound.hit(0.2 + 0.6 * tap.x);
  }
}
