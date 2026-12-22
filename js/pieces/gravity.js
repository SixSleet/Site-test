import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';

// Units: Schwarzschild radius = 1. Photon sphere 1.5, innermost stable orbit 3.
const TRACE = (steps, k) => HEAD + COMMON + `
uniform vec2 uRes; uniform vec3 uCam; uniform mat3 uView; uniform float uFov,uT,uPix; uniform sampler2D uNoise; uniform vec4 uStar[4];
out vec4 o;
const float RIN=2.75, ROUT=13.;
vec3 blackbody(float t){ // t in kilokelvin, normalised hue
  vec3 c; float x=t*10.;
  c.r = t<6.6 ? 1. : clamp(1.292936*pow(x-60.,-.1332047592),0.,1.);
  c.g = t<6.6 ? clamp(.39008*log(x)-.63184,0.,1.) : clamp(1.12989*pow(x-60.,-.0755148492),0.,1.);
  c.b = t>=6.6 ? 1. : t<=1.9 ? 0. : clamp(.54321*log(x-10.)-1.19625,0.,1.);
  return c*c; }
float gas(float r,float a,float age,float s){
  float w=2.6*pow(r,-1.5);           // Keplerian: inner gas laps outer gas
  float u=(a-w*age)/6.2831853;
  vec4 n=textureLod(uNoise,vec2(u*2.+s,r*.115+s*1.7),0.);
  vec4 m=textureLod(uNoise,vec2(u*5.+n.g*.12-s,r*.42+n.r*.16+s),0.);
  vec4 q=textureLod(uNoise,vec2(u*11.+s,r*1.35+m.g*.2),0.);
  return n.r*.5+m.r*.38+q.b*.22; }
vec4 disk(vec3 p,vec3 rd){
  float r=length(p.xz); if(r<RIN||r>ROUT) return vec4(0.);
  float a=atan(p.z,p.x);
  // shear would wind the texture up forever, so cross-fade two resetting copies
  const float P=26.; float f=fract(uT/P),g2=fract(uT/P+.5);
  float n=mix(gas(r,a,(f)*P+6.,.13),gas(r,a,(g2)*P+6.,.61),abs(f*2.-1.));
  float edge=smoothstep(RIN,RIN+.7,r)*smoothstep(ROUT,ROUT-7.,r);
  float den=smoothstep(.24+.2*r/ROUT,.86,n)*edge;
  float beta=sqrt(.5/(r-1.)); vec3 vd=vec3(-p.z,0.,p.x)/r;
  float g=sqrt(1.-1./r)*sqrt(1.-beta*beta)/(1.-beta*dot(vd,-rd));
  float T=5.3*pow(RIN/r,.62)*(.78+.42*n);
  float I=pow(RIN/r,2.1)*5.2;
  for(int i=0;i<4;i++){ vec4 s=uStar[i]; if(s.w<=0.) continue; // infalling stars, torn into arcs
    float da=a-s.y; da=mod(da+3.14159265,6.2831853)-3.14159265; float str=.09+s.z*.16;
    // trailing arm: farther out lags behind
    da+= (r-s.x)*(.25+s.z*.5);
    da=mod(da+3.14159265,6.2831853)-3.14159265;
    float b=exp(-da*da/(str*str)-(r-s.x)*(r-s.x)/(.12+s.z*.25))*s.w; den+=b*1.3; I+=b*9.; T+=b*3.; }
  den=clamp(den,0.,1.);
  vec3 c=blackbody(clamp(T*g,1.,14.))*I*pow(g,3.4)*(.25+n*1.25);
  return vec4(c*den,den*.93); }
vec3 sky(vec3 d){
  vec3 a=abs(d); vec2 uv; float face;
  if(a.x>a.y&&a.x>a.z){uv=d.yz/a.x;face=d.x>0.?0.:1.;} else if(a.y>a.z){uv=d.xz/a.y;face=d.y>0.?2.:3.;} else {uv=d.xy/a.z;face=d.z>0.?4.:5.;}
  vec3 c=vec3(0.);
  for(int l=0;l<2;l++){ float n=l==0?26.:64.; vec2 g=uv*n,id=floor(g); vec3 h=hash32(id+face*131.+float(l)*57.);
    vec2 q=fract(g)-(.2+.6*h.xy); float px=uPix*n*1.3; float m=pow(h.z,l==0?22.:12.)*(l==0?9.:2.2);
    float w=max(px,.045); c+=m*exp(-dot(q,q)/(w*w))*min(1.,.9*(.045*.045)/(px*px)+.25)*mix(vec3(1.,.72,.5),vec3(.62,.78,1.2),hash12(id+face*7.)); }
  // a galaxy band crossing the whole sky
  vec3 nrm=normalize(vec3(.35,.86,-.36)); float b=dot(d,nrm); vec3 t1=normalize(cross(nrm,vec3(0,0,1))),t2=cross(nrm,t1);
  float th=atan(dot(d,t1),dot(d,t2))/6.2831853; 
  vec4 n1=textureLod(uNoise,vec2(th*3.,b*.9),0.),n2=textureLod(uNoise,vec2(th*8.,b*2.6+.3),0.);
  float band=exp(-b*b*(9.+14.*n1.g)); float dust=smoothstep(.35,.75,n2.r*.6+n1.b*.5)*exp(-b*b*90.);
  c+=band*(.03+.16*n1.r*n2.g)*mix(vec3(.62,.42,.62),vec3(1.,.72,.5),n1.b)*(1.-.85*dust);
  c+=band*pow(n2.b,5.)*vec3(.35,.1,.16)*.5;
  return c; }
void main(){
  vec2 uv=(gl_FragCoord.xy*2.-uRes)/min(uRes.x,uRes.y);
  vec3 d=normalize(uView*vec3(uv*uFov,1.)),p=uCam,v=d; vec3 L=cross(p,v); float h2=dot(L,L);
  vec3 col=vec3(0.); float tr=1.; bool fell=false;
  p+=v*hash12(gl_FragCoord.xy)*.15;
  for(int i=0;i<${steps};i++){
    float r2=dot(p,p),r=sqrt(r2);
    if(r<1.02){fell=true;break;}
    if(r>16.&&dot(p,v)>0.) break;
    float dt=r*${k}*(1.-.45*smoothstep(4.,1.4,r));
    // leapfrog through a = -3/2 h^2 r / |r|^5
    vec3 vm=v-.75*h2*p/(r2*r2*r)*dt; vec3 q=p+vm*dt; float q2=dot(q,q); v=vm-.75*h2*q/(q2*q2*sqrt(q2))*dt;
    if(p.y*q.y<0.){ vec3 x=mix(p,q,p.y/(p.y-q.y)); vec4 c=disk(x,normalize(vm)); col+=tr*c.rgb; tr*=1.-c.a; if(tr<.02) break; }
    float rr=length(q.xz); // thin hot haze either side of the disk
    col+=tr*vec3(1.,.42,.16)*exp(-abs(q.y)*5.)*smoothstep(RIN-.4,RIN+1.,rr)*exp(-rr*.42)*dt*.32;
    p=q; }
  if(!fell) col+=tr*sky(normalize(v));
  o=vec4(col,1.); }`;

export default class Gravity {
  constructor(env) {
    this.env = env;
    this.maxPixels = [0.3e6, 0.62e6, 1.9e6][env.tier];
    this.trace = env.program(TRACE(...[[70, '.13'], [95, '.105'], [150, '.075']][env.tier]));
    this.bloom = new Bloom(env, 7);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uRes; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uRes; vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.085;
      vec2 q=u-.5; c*=1.-dot(q,q)*.5; c=aces(c*.95); o=vec4(dither(toSRGB(c),gl_FragCoord.xy),1.); }`);
    this.noise = env.noise(256, 4, 6, 3);
    this.yaw = 0.6; this.pitch = 0.13; this.dist = 19; this.vy = 0; this.vp = 0; this.zoom = 0;
    this.stars = []; this.auto = 4;
  }
  resize(w, h) { this.env.free(this.hdr); this.hdr = this.env.target(w, h, 'rgba16'); this.bloom.resize(w, h); }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, asp = w / h;
    if (input.down) { this.vy = lerp(this.vy, -input.dx * 4.5 * Math.max(1, asp) / Math.max(dt, 0.004), 0.5); this.vp = lerp(this.vp, -input.dy * 3 / Math.max(dt, 0.004), 0.5); }
    else { this.vy = lerp(this.vy, 0.045, ease(1.6, dt)); this.vp = lerp(this.vp, input.idle > 6 ? (0.13 + 0.1 * Math.sin(t * 0.09) - this.pitch) * 0.25 : 0, ease(2, dt)); }
    this.yaw += clamp(this.vy, -5, 5) * dt; this.pitch = clamp(this.pitch + clamp(this.vp, -4, 4) * dt, -1.45, 1.45);
    this.zoom = clamp(this.zoom + input.zoom, -0.5, 1);
    const want = 19 * Math.exp(-this.zoom * 0.95); this.dist = lerp(this.dist, want, ease(4, dt));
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
    env.pass(this.trace, this.hdr, { uRes: [w, h], uCam: cam, uView: view, uFov: fov, uT: t, uPix: 2 * fov / Math.min(w, h), uNoise: this.noise, uStar: S });
    const b = this.bloom.run(this.hdr, 0, 1);
    env.pass(this.final, null, { uT: this.hdr.tex, uB: b, uRes: [w, h] });
  }
  drop(cam, view, fov, tap, w, h, sound) {
    const m = Math.min(w, h), x = (tap.x * 2 - 1) * w / m * fov, y = (tap.y * 2 - 1) * h / m * fov;
    const d = V.norm(V.m3(view, [x, y, 1])), k = -cam[1] / d[1], p = V.add(cam, V.mul(d, k));
    let r = Math.hypot(p[0], p[2]); if (!(k > 0) || !isFinite(r)) { r = 9; }
    this.stars.push({ r: clamp(r, 5, 11), a: Math.atan2(p[2], p[0]), age: 0 }); sound.hit(0.2 + 0.6 * tap.x);
  }
}
