import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';

// An Apollonian sphere packing repeated through space. Speed is tied to the
// distance of the nearest wall, so you never arrive: you only get smaller.
const de = (p, s, n) => { let [x, y, z] = p, k = 1; const f = (v) => { v = 0.5 * v + 0.5; return -1 + 2 * (v - Math.floor(v)); }; for (let i = 0; i < n; i++) { x = f(x); y = f(y); z = f(z); const q = s / Math.max(x * x + y * y + z * z, 1e-9); x *= q; y *= q; z *= q; k *= q; } return 0.25 * Math.abs(y) / k; };
const TRACE = (steps, shadow) => HEAD + COMMON + `
uniform vec2 uR; uniform vec3 uCam; uniform mat3 uView; uniform float uF,uS,uD,uT,uPulse; uniform int uN; out vec4 o;
float map(vec3 p,out vec4 tr){ float s=1.; tr=vec4(1e3); for(int i=0;i<15;i++){ if(i>=uN)break; p=-1.+2.*fract(.5*p+.5); float r=max(dot(p,p),1e-9); tr=min(tr,vec4(abs(p),r)); float k=uS/r; p*=k; s*=k; } return .25*abs(p.y)/s; }
void main(){ vec2 uv=(gl_FragCoord.xy*2.-uR)/min(uR.x,uR.y); vec3 d=normalize(uView*vec3(uv*uF,1.)); float px=uF*2./min(uR.x,uR.y); vec4 tr; float t=uD*.35*hash12(gl_FragCoord.xy+fract(uT)*61.)*.2; float end=uD*130.+.7,g=0.; bool hit=false; float n=0.;
  for(int i=0;i<${steps};i++){ float h=map(uCam+d*t,tr); if(h<px*t*.55){ hit=true; break; } g+=exp(-h/(uD*.10+t*.012))*min(h,uD); t+=h*.93; n+=1.; if(t>end)break; }
  if(n>=${steps}.-.5)hit=true;
  vec3 far=mix(vec3(.010,.018,.075),vec3(.10,.045,.16),.5+.5*d.y); vec3 c=far; 
  if(hit){ vec3 p=uCam+d*t; float e=max(px*t*.6,1e-6); vec2 q=vec2(1.,-1.); vec4 u; vec3 N=normalize(q.xyy*map(p+q.xyy*e,u)+q.yyx*map(p+q.yyx*e,u)+q.yxy*map(p+q.yxy*e,u)+q.xxx*map(p+q.xxx*e,u)); if(dot(N,d)>0.)N=-N;
    map(p,tr); float ao=pow(clamp(tr.w*1.9,0.,1.),1.15); float gold=smoothstep(.13,.02,tr.x)+smoothstep(.10,.015,tr.z); gold=clamp(gold,0.,1.);
    vec3 lapis=mix(vec3(.018,.05,.34),vec3(.03,.24,.52),smoothstep(.1,.7,tr.y)); float nv0=abs(dot(N,d)); vec3 film=.5+.5*cos(6.2831853*(vec3(.02,.30,.62)+nv0*.95+tr.y*.8)); vec3 pearl=mix(vec3(.05,.05,.17),film,.24); float ln=abs(fract(tr.y*7.+tr.w*3.)-.5)*2.; gold+=smoothstep(.09,.03,ln)*.8*smoothstep(.0,.12,tr.y)*exp(-t/(uD*14.)); gold=min(gold,1.); vec3 alb=mix(lapis,pearl,smoothstep(.28,.62,tr.w)); alb=mix(alb,vec3(.95,.56,.16),gold);
    // a lantern beside you, scaled to your present size, and a cool light far above
    vec3 lp=uCam+uView*vec3(.55,.75,.6)*uD*1.3; vec3 l=lp-p; float ld=length(l); l/=ld; float at=1./(1.+pow(ld/(uD*7.),2.)); float nl=max(dot(N,l),0.); float sh=1.;
    ${shadow ? `{ float s=ld*.03; for(int i=0;i<22;i++){ float h=map(p+N*e*2.+l*s,u); sh=min(sh,9.*h/s+.02); s+=clamp(h,ld*.012,ld*.2); if(s>ld||sh<.05)break; } sh=clamp(sh,0.,1.); }` : ''}
    vec3 H=normalize(l-d); float sp=pow(max(dot(N,H),0.),mix(38.,70.,gold)); vec3 R=reflect(d,N);
    float sky=.5+.5*N.y; c=alb*(vec3(1.5,1.12,.78)*nl*at*sh*2.3+vec3(.16,.25,.62)*sky*.62*ao+vec3(.55,.16,.30)*max(dot(N,normalize(vec3(-.7,-.35,.4))),0.)*.42*ao);
    c+=mix(vec3(.5),vec3(1.5,.92,.38),gold)*sp*at*sh*2.4; c+=mix(vec3(.05),vec3(1.1,.62,.22),gold)*pow(clamp(.5+.5*R.y,0.,1.),4.)*.55*ao; c*=.22+.78*ao;
    c+=vec3(1.7,.52,.12)*pow(clamp(1.-tr.w*5.,0.,1.),3.)*(.5+.5*sin(uT*.8-log(uD)*2.+tr.y*9.))*.9;                      // embers deep in the folds
    if(uPulse>0.){ float R=1.+uPulse*uPulse*95.,x=(t/uD-R)/(.5+R*.10); float k=x>0.?exp(-x*x*3.):exp(x*.9); c+=(vec3(.25,.75,2.2)*(.25+ao)+alb*vec3(.8,1.2,2.))*k*(1.-uPulse)*1.5; }
    c=mix(c,far,1.-exp(-pow(t/end*2.1,2.))); }
  c+=vec3(.16,.30,.75)*min(g/uD*.0085,.5)*.5; o=vec4(c,1.); }`;
export default class Infinity_ {
  constructor(env) {
    this.env = env; this.maxPixels = [0.24e6, 0.38e6, 1.7e6][env.tier];
    this.trace = env.program(TRACE([58, 78, 120][env.tier], env.tier === 2)); this.bloom = new Bloom(env, 6);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR,v=u-.5; float k=dot(v,v)*.006; vec3 c=vec3(texture(uT,u+v*k).r,texture(uT,u).g,texture(uT,u-v*k).b)+texture(uB,u).rgb*.075; c*=1.-dot(v,v)*.8; c/=1.+dot(c,vec3(.33))*.35; c*=1.-.45*smoothstep(.42,.0,u.y)*step(uR.x,uR.y); o=vec4(dither(toSRGB(aces(c*1.25)),gl_FragCoord.xy),1.); }`);
    this.p = [0.28, 0.42, 0.9]; this.view = V.look([0, 0, 0], [0.6, -0.12, 1]); this.w = [0, 0]; this.D = 0.05; this.thr = 1; this.pulse = 1; this.out = 0;
  }
  resize(w, h) { this.env.free(this.hdr); this.hdr = this.env.target(w, h, 'rgba16'); this.bloom.resize(w, h); }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, asp = w / h, D = Math.max(dt, 0.004), s = 1.13 + 0.09 * Math.sin(t * 0.045);
    const N = Math.round(clamp(8 + Math.log2(0.03 / this.D) * 0.75, 8, 15)), d = de(this.p, s, N); this.D = Math.exp(lerp(Math.log(this.D), Math.log(clamp(d, 3e-5, 0.3)), ease(2.2, dt)));
    if (input.down) this.w = [lerp(this.w[0], input.dx * Math.max(asp, 0.8) * 2 / D, 0.4), lerp(this.w[1], input.dy * 1.7 / D, 0.4)];
    else {
      let a = [0.10 * Math.sin(t * 0.17), 0.075 * Math.sin(t * 0.13 + 1)];
      if (input.idle > 4 || this.out > 0) { // on its own: turn towards whichever side is more open
        const e = this.D * 2.2, at = (x, y) => de(V.add(this.p, V.m3(this.view, [x * e, y * e, e * 1.4])), s, N), gx = (at(1, 0) - at(-1, 0)) / e, gy = (at(0, 1) - at(0, -1)) / e, k = clamp((0.022 - this.D) / 0.02, 0, 1) * 1.1 + 0.1; a = [a[0] + clamp(gx, -1, 1) * k, a[1] + clamp(gy, -1, 1) * k]; }
      this.w = this.w.map((v, i) => lerp(v, a[i], ease(1.6, dt)));
    }
    if (this.D < 7e-5) this.out = 4; this.out -= dt; // single precision ends here; drift back out
    const f = 1; this.view = V.mm3(this.view, V.mm3(V.rot([0, 1, 0], clamp(this.w[0], -3, 3) * dt), V.mm3(V.rot([1, 0, 0], -clamp(this.w[1], -3, 3) * dt), V.rot([0, 0, 1], -clamp(this.w[0], -1, 1) * 0.25 * dt))));
    { const z = V.norm(this.view.slice(6, 9)), y0 = this.view.slice(3, 6), x = V.norm(V.cross(z, y0)), sgn = V.dot(x, this.view.slice(0, 3)) < 0 ? -1 : 1, X = V.mul(x, sgn), y = V.mul(V.cross(z, x), -1); this.view = [...X, ...V.mul(y, V.dot(y, y0) < 0 ? -1 : 1), ...z]; }
    this.thr = clamp(this.thr + input.zoom * 1.6, -2, 4); if (input.idle > 6) this.thr = lerp(this.thr, 1, ease(0.4, dt)); sound.level = clamp(Math.log2(0.1 / this.D) / 10, 0, 1);
    const sp = (this.out > 0 ? -1.6 : this.thr) * 0.62 * Math.min(d, this.D * 1.6) + (d < 2e-5 ? -1e-5 : 0); this.p = V.add(this.p, V.mul(this.view.slice(6, 9), sp * dt)); this.p = this.p.map((v) => v > 4 ? v - 4 : v < -4 ? v + 4 : v);
    if (input.taps.length) { this.pulse = 0.001; sound.hit(input.taps[0].x); } this.pulse = Math.min(1, this.pulse + dt * 0.45);
    env.pass(this.trace, this.hdr, { uR: [w, h], uCam: this.p, uView: this.view, uF: asp < 0.8 ? 0.72 : 0.78, uS: s, uD: this.D, uT: t % 1000, uN: N, uPulse: this.pulse < 1 ? this.pulse : 0 });
    env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr), uR: [w, h] });
  }
}
