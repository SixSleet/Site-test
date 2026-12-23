import { HEAD, COMMON, STARS, Bloom, V, clamp, ease, lerp } from '../gl.js';

// Mountains and trees never move, so they are traced once into a wide panorama of
// shapes. Each frame only the light is new: the aurora, what it falls on, and its
// reflection. Angles: az 0 is straight ahead, el 0 the horizon.
const RAD = Math.PI / 180, AZ = 78 * RAD, E0 = -3 * RAD, E1 = 32 * RAD;
const N2 = `
float vh(vec2 p){ uvec2 q=uvec2(ivec2(p)+20000)*uvec2(1597334677u,3812015801u); uint n=(q.x^q.y)*1597334677u; n^=n>>15u; n*=2246822519u; n^=n>>13u; return float(n)/4294967295.; }
float vn(vec2 p){ vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(vh(i),vh(i+vec2(1,0)),u.x),mix(vh(i+vec2(0,1)),vh(i+vec2(1,1)),u.x),u.y); }
const mat2 R2=mat2(.8,.6,-.6,.8);
`;
// metres; the lake lies around the origin and runs away to the north (-z)
const HEIGHT = HEAD + N2 + `uniform float uN; out vec4 o; void main(){ vec2 p=(gl_FragCoord.xy/uN-.5)*44000.; float r=length(p*vec2(1.,.62)); vec2 w=vec2(vn(p/5200.+3.),vn(p/5200.+9.))-.5; vec2 q=(p+w*3200.)/5200.+vec2(4.3,2.6); float a=1.,s=0.,k=1.,t=0.; for(int i=0;i<11;i++){ float n=1.-abs(vn(q)*2.-1.); n*=n; s+=a*n*k; t+=a; k=clamp(n*1.55,0.,1.); a*=.49; q=R2*q*2.04+7.1; } s/=t; 
  float shore=2100.+1500.*(vn(p/2600.+31.)-.4)+500.*(vn(p/700.+5.)-.5); float d=r-shore; float side=smoothstep(.0,.9,abs(atan(p.x,-p.y))/1.6); float up=smoothstep(0.,5200.,d); float h=d<0.?d*.03:d*.035+(pow(s,1.55)*5200.*(.72+.45*side))*pow(up,1.15)+90.*vn(p/420.)*smoothstep(0.,900.,d); vec2 e=(p-vec2(2300.,-9800.))/vec2(2500.,2300.); e+=(w.yx)*.5; float pk=length(e); if(d>0.)h+=2700.*exp(-pk*1.75)*(.55+.9*s)*smoothstep(0.,2500.,d); float m=length(p)*.565,e1=h/m; if(e1>.62)h=m*(.62+.38*(1.-exp((.62-e1)/.38))); float c=floor(h/32.)*32.; o=vec4(c,h-c,0.,1.); }`;
const TRACE = (steps) => HEAD + COMMON + N2 + `
uniform sampler2D uH; uniform vec2 uS,uRange; uniform vec3 uMoon; layout(location=0) out vec4 o; layout(location=1) out vec4 oB;
float tex(vec2 p){ vec2 h=texture(uH,p/44000.+.5).rg; return h.x+h.y; }
float fine(vec2 p,float h){ float f=(vn(p/95.)-.5)*26.+(vn(p/38.)-.5)*12.; return f*smoothstep(120.,700.,h); }
float wood(vec2 p,float h){ float dens=smoothstep(.30,.55,vn(p/310.)+.25)*smoothstep(620.,260.,h+160.*vn(p/210.))*smoothstep(2.,10.,h); if(dens<.05)return 0.; vec2 g=p/11.,i=floor(g); float m=0.; for(int k=0;k<4;k++){ vec2 c=i+vec2(k&1,k>>1)-.5; c=floor(g+vec2(k&1,k>>1)-.5); float r=vh(c),z=vh(c+77.); vec2 q=g-c-.5-(vec2(r,z)-.5)*.5; m=max(m,(1.-length(q)*2.2)*(.55+.75*z)*step(r,dens)); } return max(m,0.)*25.; }
float full(vec2 p,out float tree){ float h=tex(p); tree=wood(p,h); return h+fine(p,h)+tree; }
// one spruce, x across in tree heights, y up
float pine(vec2 p,float s){ if(p.y<0.||p.y>1.)return 9.; float n=11.+floor(s*7.); float row=p.y*n+.35*sin(p.x*9.+s*20.),f=fract(row),id=floor(row); float side=p.x>0.?1.:0.; float l=(1.-pow(p.y,.85))*.215*(.72+.5*vh(vec2(id*3.+side,s*997.)))*(1.-smoothstep(.0,.09,.10-p.y)); float w=l*(1.-.62*f)+.004; w*=.86+.28*vn(vec2(p.x*60.,p.y*150.+s*50.)); return abs(p.x)-max(w,.007*(1.-p.y)); }
void main(){ vec2 u=gl_FragCoord.xy/uS; vec3 A=vec3(0.); vec4 S0=vec4(0.),S1=vec4(0.); float az=(u.x*2.-1.)*${AZ.toFixed(5)},el=mix(uRange.x,uRange.y,u.y),px=(uRange.y-uRange.x)/uS.y; vec2 dir=vec2(sin(az),-cos(az)); float te=tan(el);
  float t=700.,near=1e9; bool hit=false; float tr,h; for(int i=0;i<${steps};i++){ float y=2.2+te*t; float g=y-tex(dir*t); if(g>75.){ t+=max(t*.0016,(g-68.)*.22); if(t>21000.)break; continue; } h=full(dir*t,tr); g=y-h; if(g<0.){ hit=true; break; } near=min(near,g/(t*px)); t+=max(t*.0014,g*.22); if(t>21000.||(el<=0.&&y<0.))break; }
  float cov=hit?1.:0.; if(hit){ float a=t-max(t*.0016,1.),b=t; for(int i=0;i<6;i++){ float m=.5*(a+b); if(2.2+te*m<full(dir*m,tr))b=m; else a=m; } t=b; vec2 p=dir*t; float e=max(8.,t*.0022),z; h=full(p,tr); vec3 n=normalize(vec3(full(p-vec2(e,0.),z)-full(p+vec2(e,0.),z),2.*e,full(p-vec2(0.,e),z)-full(p+vec2(0.,e),z)));
    float base=tex(p),slope=n.y; float snow=smoothstep(.34,.58,slope+.12*(vn(p/60.)-.5))*(tr>1.?.0:1.); snow=max(snow,.18*step(1.,tr)*vn(p/5.)); if(tr>1.)n=normalize(n+vec3(0.,.4,0.)); 
    float sh=1.,q=60.; for(int i=0;i<34;i++){ vec3 s=vec3(p.x,h+3.,p.y)+uMoon*q; sh=min(sh,clamp((s.y-tex(s.xz))/(q*.05)+.5,0.,1.)); q*=1.16; } float ao=clamp(.62+(base-.25*(tex(p+vec2(260.,0.))+tex(p-vec2(260.,0.))+tex(p+vec2(0.,260.))+tex(p-vec2(0.,260.))))/150.,.25,1.);
    S0=vec4(n*.5+.5,1.); S1=vec4(snow,sh*max(dot(n,uMoon),0.),ao,clamp(log(t/40.)/log(550.),0.,1.)); }
  // near banks with standing spruces
  for(int k=0;k<5;k++){ float D=k==0?420.:k==1?250.:k==2?150.:k==3?95.:62.; float w=atan(6.5/D)*(k<3?1.:1.25),c=floor(az/w); float zone=k<2?smoothstep(.40,.62,abs(az)+.10*vn(vec2(az*5.,float(k)))):smoothstep(k==2?.58:k==3?.78:.98,k==2?.80:k==3?1.02:1.2,abs(az)+.14*(vn(vec2(az*4.,float(k)*3.))-.5)); 
    float bank=-2.2/D+zone*(1.6+1.6*vn(vec2(az*22.,float(k)*9.)))/D,foot=-2.2/(D*(1.-.24*zone))-zone*.35*(vn(vec2(az*31.,float(k)*5.))-.5)/D; if(zone>.0){ float cv=smoothstep(-px,px,bank-el)*smoothstep(-px,px,el-foot); S0=mix(S0,vec4(.5,.95,.62,1.),cv); float dr=vn(vec2(az*D*.16,(el-foot)*D*1.6)),dd=vn(vec2(az*D*.9,el*D*7.)); S0.xyz=mix(S0.xyz,vec3(.5+(dr-.5)*.5,.90,.62),cv); S1=mix(S1,vec4((.30+.42*dr+.14*dd)*smoothstep(-.02/D,.22/D,el-foot),.10+.32*dr*dd,.45+.4*dr,log(D/40.+1.)*.05),cv); }
    for(int j=-1;j<=1;j++){ float id=c+float(j),r=vh(vec2(id,float(k)*13.)),z=vh(vec2(id,float(k)*7.+40.)); if(r>zone*.85)continue; float H=(10.+13.*z)/D; vec2 q=vec2(az-(id+.5+(r-.5)*.9)*w,el-bank+.4/D)/H; float d=pine(q,z)*H; float cv=smoothstep(px*.7,-px*.7,d); if(cv>0.){ float top=smoothstep(.55,.95,fract(q.y*(11.+floor(z*7.))))*vn(q*vec2(50.,90.)); S0=mix(S0,vec4(vec3(clamp(q.x*2.2,-.4,.4),.55,.72)*.5+.5,1.),cv); S1=mix(S1,vec4(.05+.34*top,.10+.12*top,.55,log(D/40.+1.)*.05),cv); } } }
  // someone is awake over there
  vec2 cb=vec2(az+.235,el-.0030)/vec2(.0062,.0040); float roof=step(abs(cb.x),1.25)*step(1.,cb.y)*step(cb.y,2.1-abs(cb.x)*.85),wall=step(abs(cb.x),1.)*step(-1.2,cb.y)*step(cb.y,1.); float lit=0.; if(wall+roof>.5){ S0=vec4(.5,.8,.8,1.); S1=vec4(roof*.8,.12,.8,.72); vec2 g=abs(vec2(abs(cb.x)-.45,cb.y+.05))-vec2(.24,.42); lit=step(max(g.x,g.y),0.)*wall; }
  o=vec4(S0.rgb,S0.a); if(S0.a>.0&&!hit&&S0.a<1.)o.rgb=S0.rgb/S0.a; oB=vec4(S1.rgb,S1.a); if(S0.a>0.&&!hit)oB=S1/max(S0.a,.01); if(lit>.5)oB.a=1.; }`;

const LOOK = `
uniform sampler2D uAur,uGa,uGb,uNoise; uniform vec4 uWin; uniform vec2 uRange; uniform float uT; uniform vec3 uMoon; vec3 uL0,uL1,uL2;
void lights(){ float l=log2(float(textureSize(uAur,0).x))-1.5; uL0=textureLod(uAur,vec2(.16,.42),l).rgb; uL1=textureLod(uAur,vec2(.5,.45),l+.6).rgb; uL2=textureLod(uAur,vec2(.84,.42),l).rgb; }
vec2 ang(vec3 d){ return vec2(atan(d.x,-d.z),asin(clamp(d.y,-1.,1.))); }
vec3 aur(vec2 a,float lod){ return textureLod(uAur,clamp((a-uWin.xy)/uWin.zw,vec2(.002),vec2(.998)),lod).rgb; }
vec4 land(vec2 a,vec3 back,float lod){ vec2 u=vec2(a.x/${AZ.toFixed(5)}*.5+.5,(a.y-uRange.x)/(uRange.y-uRange.x)); if(u.y>=1.||u.y<=0.||u.x<=0.||u.x>=1.)return vec4(0.); vec4 g=textureLod(uGa,u,lod); if(g.a<.004)return vec4(0.); vec4 m=textureLod(uGb,u,lod); vec3 n=normalize(g.rgb*2.-1.); if(m.a>.985)return vec4(vec3(2.6,1.15,.30)*1.7,1.);
  float dist=40.*exp(m.a*6.31); vec3 alb=mix(vec3(.050,.056,.066),vec3(.84,.90,.98),m.r); vec3 E=uL0*max(n.x*-.75+.45,0.)+uL1*(.35+.65*n.y)+uL2*max(n.x*.75+.45,0.); vec3 c=alb*(E*m.b*1.25+vec3(.62,.74,1.)*m.g*.21+vec3(.006,.010,.022)*m.b);
  float f=1.-exp(-dist*.000055),mist=exp(-max(a.y,0.)*dist*.012)*smoothstep(500.,4200.,dist)*.55; vec3 fog=back*.30+uL1*.05+vec3(.004,.008,.018); c=mix(c,fog,f*.75); c=mix(c,uL1*.17+vec3(.010,.016,.032),mist); return vec4(c,g.a); }
`;
export default class Aurora {
  constructor(env) {
    this.env = env; const T = env.tier; this.maxPixels = [0.7e6, 1.7e6, 4.2e6][T]; this.pw = [1792, 3584, 4608][T]; this.pm = [256, 384, 512][T];
    this.hprog = env.program(HEIGHT); this.trace = env.program(TRACE([420, 760, 1000][T]));
    this.mark = env.program(HEAD + `uniform sampler2D uP,uNoise; uniform float uDt,uT; uniform vec4 uSeg; uniform vec2 uInk; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/vec2(textureSize(uP,0)),q=(u*2.-1.)*9.; vec2 w=vec2(texture(uNoise,q*.09+uT*.006).r,texture(uNoise,q*.09-uT*.005+.4).g)-.5,x=vec2(texture(uNoise,q*.33-uT*.01).b,texture(uNoise,q*.33+uT*.012).r)-.5; vec2 s=u-(w*.55+x*.16)*uDt*.055*(.4+length(q)*.25);
      float c=texture(uP,s).r*exp(-uDt*.075); c=max(c-uDt*.002,0.); if(uInk.x>0.){ vec2 a=uSeg.xy,e=uSeg.zw-a; float t=clamp(dot(q-a,e)/max(dot(e,e),1e-7),0.,1.); vec2 d=q-a-e*t; c+=uInk.x*exp(-dot(d,d)/(uInk.y*uInk.y)); } o=vec4(min(c,1.5),0.,0.,1.); }`);
    // The curtains depend only on where they hang, and everything one pixel looks through lies on
    // one compass bearing. So they are drawn once per frame as bearing by distance (kept as the
    // tangent of the angle above the horizon), and the sky below reads that map once per slice.
    this.fold = env.program(HEAD + COMMON + `uniform sampler2D uP,uNoise; uniform vec2 uR; uniform vec4 uWin; uniform float uT,uPow,uNear,uTop; out vec4 o;
      // three curtains hang across the sky; folds travel along them, and folds within folds
      float hem(float f,float w){ return f>0.?exp(-f/w):exp(-f*f/(w*w*.10)); }
      float sheet(vec2 q,float lod){ vec2 w=vec2(textureLod(uNoise,q*.020+uT*.0010,0.).r,textureLod(uNoise,q*.020-uT*.0012+.37,0.).g)-.5,y=vec2(textureLod(uNoise,q*.085+vec2(uT*.0035,0.),0.).b,textureLod(uNoise,q*.085-vec2(uT*.0040,.2),0.).a)-.5,z=vec2(textureLod(uNoise,q*.29+vec2(uT*.007,.1),0.).r,textureLod(uNoise,q*.29-vec2(uT*.006,.6),0.).g)-.5; 
        vec2 k=q+w*vec2(5.5,4.2)+y*vec2(2.3,1.5)+z*vec2(1.05,.62); float a=k.y+2.25+.95*sin(k.x*.62+.7+uT*.013)-.10*k.x,b=k.y+5.3+1.5*sin(k.x*.34-1.1-uT*.010)+.25*k.x,c=k.y+.62-.55*sin(k.x*.8+2.+uT*.011)-.42*k.x; 
        float la=textureLod(uNoise,vec2(k.x*.045+uT*.0032,.13),0.).b,lb=textureLod(uNoise,vec2(k.x*.036-uT*.0028,.47),0.).g,lc=textureLod(uNoise,vec2(k.x*.050+uT*.0040,.81),0.).r; float t=.075+.03*lod; return hem(a,t)*1.5*smoothstep(.22,.58,la)+hem(b,t*1.7)*1.15*smoothstep(.30,.62,lb)+hem(c,t*.8)*.62*smoothstep(.36,.66,lc); }
      void main(){ float T=gl_FragCoord.y/uR.y*uTop,az=uWin.x+gl_FragCoord.x/uR.x*uWin.z; o=vec4(0.); if(T<.0126)return; float far=1./T,l=log2(max(far*.27,1.)); vec2 q=vec2(sin(az),-cos(az))*far;
        float s=sheet(q*uNear,l)*uPow; if(far<8.9)s+=textureLod(uP,q/18.+.5,0.).r*1.35; if(s<.004)return;
        o.r=s*(.16+2.1*pow(textureLod(uNoise,q*.50+vec2(uT*.011,-uT*.007),l*.5).g,2.4)*(.35+1.3*textureLod(uNoise,q*1.7-uT*.015,l).r)); }`);
    // slices sit further apart high up, so there they read a copy smoothed along the bearing (green)
    this.comb = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uR; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; float c=texelFetch(uT,ivec2(gl_FragCoord.xy),0).r,s=c*3.; for(int i=1;i<3;i++){ float k=float(i)*${(0.36 / [24, 40, 64][T]).toFixed(4)}; s+=(texture(uT,vec2(u.x,u.y*(1.+k))).r+texture(uT,vec2(u.x,u.y*(1.-k))).r)*float(3-i); } o=vec4(c,s/9.,0.,1.); }`);
    // the sky's light, integrated upwards through slices of altitude; uK holds what each slice glows
    const N = this.slices = [24, 40, 64][T];
    this.sky = env.program(HEAD + COMMON + `uniform sampler2D uFold,uOld; uniform vec2 uR; uniform vec4 uWin,uWin0; uniform float uJ,uKeep,uPow,uTop; uniform vec3 uK[${N}]; out vec4 o;
      void main(){ vec2 u=gl_FragCoord.xy/uR,a=uWin.xy+u*uWin.zw; float T=tan(max(a.y,.02)); vec3 c=vec3(0.); float j=fract(ign(gl_FragCoord.xy)+uJ*.61803);
        if(a.y>.03)for(int i=0;i<${N};i++){ float x=(float(i)+j)/${N}.; vec2 m=textureLod(uFold,vec2(u.x,T/(uTop*(1.+1.35*x*x))),0.).rg; c+=uK[i]*mix(m.r,m.g,smoothstep(.12,.35,x)); }
        c*=19.*smoothstep(.03,.20,a.y)*min(1.,2.6*T+.12); c+=vec3(.001,.009,.008)*uPow*smoothstep(1.2,.1,abs(a.y-.30));
        vec2 h=(a-uWin0.xy)/uWin0.zw; if(uKeep>0.&&h.x>0.&&h.x<1.&&h.y>0.&&h.y<1.)c=mix(c,texture(uOld,h).rgb,uKeep); o=vec4(sane(vec4(c,1.),3e4).rgb,1.); }`);
    // green at the hem, blue behind it, violet above, a red edge underneath
    this.glow = new Float32Array(N * 3); const sm = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N) ** 2, d = 2 * Math.sqrt(x) / N * sm(0, 0.03, x), g = Math.exp(-x * 3.6), b = Math.exp(-(((x - 0.26) / 0.2) ** 2)) * 0.26, v = sm(0.08, 0.45, x) * Math.exp(-x * 1.6) * sm(1, 0.45, x) * 0.8, r = Math.exp(-((x / 0.026) ** 2)) * 0.8;
      this.glow.set([(0.07 * g + 0.05 * b + 0.6 * v + r) * d, (g + 0.55 * b + 0.1 * v + 0.1 * r) * d, (0.36 * g + 0.75 * b + v + 0.45 * r) * d], i * 3);
    }
    const W = [3, 4, 6][T];
    this.draw = env.program(HEAD + COMMON + LOOK + STARS + `uniform vec2 uR; uniform mat3 uView; uniform float uF,uJ; uniform vec4 uRing[4],uShoot[2]; out vec4 o;
      vec3 above(vec3 d,vec2 a,float lod,float px){ vec3 A=aur(a,lod); vec3 c=A+mix(vec3(.0045,.010,.026),vec3(.0012,.0025,.010),smoothstep(0.,.9,a.y)); vec4 L=land(a,A,lod*.8); if(L.a<.995){ float dim=exp(-dot(A,vec3(.8))); if(lod<.5)c+=stars(d,px)*dim*.85*smoothstep(-.02,.16,a.y); float m=dot(d,uMoon); c+=vec3(.75,.85,1.)*(smoothstep(.99994,.99997,m)*3.2+pow(max(m,0.),5000.)*.20+pow(max(m,0.),180.)*.035);
          for(int i=0;i<2;i++){ vec4 s=uShoot[i]; if(s.w<=0.)continue; vec2 q=a-s.xy,k=vec2(cos(s.z),sin(s.z)); float t=dot(q,k),n=dot(q,vec2(-k.y,k.x)); float head=(1.-s.w)*.55; float tail=smoothstep(head-.22,head,t)*smoothstep(head+.003,head,t); c+=vec3(1.,.96,.88)*tail*tail*exp(-n*n/(px*px*2.2))*2.6*sin(s.w*3.14); } }
        return mix(c,L.rgb,L.a); }
      void main(){ lights(); vec2 uv=(gl_FragCoord.xy*2.-uR)/uR.y; float px=2.*uF/uR.y; vec3 d=normalize(uView*vec3(uv*uF,1.)); vec2 a=ang(d); vec3 c; vec4 L=vec4(0.); if(a.y<0.)L=land(a,vec3(0.),0.);
        if(a.y>=0.||L.a>.99)c=above(d,a,0.,px); else { float t=2.2/max(-d.y,1e-4); vec2 p=d.xz*t; float fade=1./(1.+t*.020); vec2 g=(texture(uNoise,p*.085+vec2(uT*.012,uT*.007)).rg-.5)*.060+(texture(uNoise,p*.31-vec2(uT*.021,-uT*.016)).gb-.5)*.050+(texture(uNoise,p*vec2(1.3,1.1)+uT*.03).br-.5)*.022*fade; g*=.30+.70*texture(uNoise,p*.004+uT*.001).a; g*=mix(.42,1.,fade);
          for(int i=0;i<4;i++){ vec4 r=uRing[i]; if(r.w<=0.)continue; vec2 q=p-r.xy; float l=length(q),x=l-r.z*1.25; float w=sin(x*7.5)*exp(-x*x*1.1)*exp(-l*.10)*r.w; g+=q/(l+.05)*w*.17; }
          vec3 n=normalize(vec3(-g.x,1.,-g.y)); vec3 v=reflect(d,n); v.y=abs(v.y); float fr=.03+.97*pow(1.-max(dot(-d,n),0.),5.); fr=mix(fr,1.,.62); float st=.010+.030*(1.-fade)+length(g)*.10; vec2 b=ang(v); vec3 s=vec3(0.); for(int i=0;i<${W};i++){ float k=(float(i)+fract(ign(gl_FragCoord.xy)+uJ*.61803))/${W}.-.5; vec2 e=vec2(b.x,abs(b.y+k*st*2.)); vec3 w=vec3(sin(e.x)*cos(e.y),sin(e.y),-cos(e.x)*cos(e.y)); s+=above(w,e,1.2,px*2.2); } s/=${W}.;
          c=s*fr*.92+(uL1*.030+vec3(.001,.004,.010))*(1.-fr); float ms=texture(uNoise,p*.0018+uT*.0006).r; c+=(uL1*.10+vec3(.006,.010,.020))*smoothstep(.45,.8,ms)*smoothstep(60.,900.,t)*.5; c=mix(c,L.rgb,L.a); }
        o=vec4(c,1.); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR,v=u-.5; vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.085; c*=1.-dot(v,v)*.8; c=max(mix(vec3(dot(c,vec3(.25,.6,.15))),c,1.18),0.); c=pow(c,vec3(1.18)); o=vec4(dither(toSRGB(aces(c*1.75)),gl_FragCoord.xy),1.); }`);
    this.bloom = new Bloom(env, 7); this.noise = env.noise(512, 4, 7, 97); this.paint = env.pair(this.pm, this.pm, 'rgba16');
    this.yaw = 0; this.vy = 0; this.rings = []; this.shoot = []; this.next = 5; this.f = 0; this.ink = 0; this.moon = V.norm([0.66, 0.60, -0.74]);
  }
  *start() {
    const { env } = this, gl = env.gl, n = env.tier ? 2048 : 1024, w = this.pw, h = Math.round(w * (E1 - E0) / (2 * AZ)), S = 32, o = { mip: true };
    const hm = env.target(n, n, 'rgba16'); env.pass(this.hprog, hm, { uN: n }); this.g = env.target(w, h, ['rgba8', 'rgba8'], o);
    for (let i = 0; i < S; i++) { gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.floor(w * i / S), 0, Math.ceil(w / S) + 1, h); env.pass(this.trace, this.g, { uH: hm.tex, uS: [w, h], uRange: [E0, E1], uMoon: this.moon }); gl.disable(gl.SCISSOR_TEST); gl.flush(); yield; }
    for (const t of this.g.all) { gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); } env.free(hm);
  }
  resize(w, h) {
    const { env } = this, q = env.tier === 2 ? 0.6 : 0.5; env.free(this.hdr, this.sk, this.map); this.hdr = env.target(w, h, 'rgba16'); this.bloom.resize(w, h); this.sk = env.pair(Math.round(w * q), Math.round(h * q), 'rgba16', { mip: true }); this.map = env.pair(this.sk.w, Math.round(this.sk.h * 1.5), 'rgba16'); this.win = null;
  }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, gl = env.gl, asp = w / h, nar = asp < 0.8, D = Math.max(dt, 0.004), uF = nar ? 0.90 : Math.min(0.78, 1.6 / asp), pitch = nar ? 0.20 : 0.155;
    const dirAt = (x, y, view) => V.norm(V.m3(view, [(x * 2 - 1) * asp * uF, (y * 2 - 1) * uF, 1])), eye = (yw) => V.look([0, 0, 0], [Math.sin(yw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yw) * Math.cos(pitch)]);
    let view = eye(this.yaw); const at = dirAt(input.x, input.y, view), q0 = [at[0] / Math.max(at[1], 0.06), at[2] / Math.max(at[1], 0.06)], up = at[1] > 0.06;
    if (input.down && this.held === undefined) this.held = up ? 'sky' : 'lake'; if (!input.down) this.held = undefined;
    // the lake turns the view, the sky takes the light
    if (this.held === 'lake') this.vy = lerp(this.vy, -input.dx * 2 * asp * uF / D, 0.4); else this.vy = lerp(this.vy, input.idle > 6 ? (0.30 * Math.sin(t * 0.045) - this.yaw) * 0.06 : 0, ease(1.8, dt));
    const lim = Math.max(0, AZ - Math.atan(asp * uF / Math.cos(pitch)) - 0.09); this.yaw = clamp(this.yaw + clamp(this.vy, -2, 2) * dt, -lim, lim); view = eye(this.yaw);
    let seg = [0, 0, 0, 0], ink = [0, 1]; const tap = input.taps[0], hover = input.present && !input.down && up && Math.hypot(input.dx, input.dy) > 0.0005;
    if (((this.held === 'sky' && up) || hover) && dt > 0) { const p = this.last || q0, r = Math.hypot(...q0); seg = [...p, ...q0]; ink = [(hover ? 1.3 : 4.4) * D * clamp(0.4 + Math.hypot(q0[0] - p[0], q0[1] - p[1]) / (0.05 * r + 0.02), 0.4, 1.4), 0.024 * (1 + r) + 0.010]; this.last = q0; sound.level = clamp(sound.level + dt * 2, 0, 1); if (!hover && Math.random() < dt * 3) sound.hit(input.x, 0.5); } else { this.last = null; sound.level *= Math.exp(-dt * 2); }
    for (const p of input.taps) { const d = dirAt(p.x, p.y, view); if (d[1] < -0.01) { const k = 2.2 / -d[1]; this.rings.push({ x: d[0] * k, y: d[2] * k, r: 0, a: 1 }); this.rings = this.rings.slice(-4); } else { this.shoot.push({ az: Math.atan2(d[0], -d[2]), el: Math.asin(d[1]), an: (p.x < 0.5 ? -0.35 : Math.PI + 0.35) + (Math.random() - 0.5) * 0.3, l: 1 }); this.shoot = this.shoot.slice(-2); } sound.hit(p.x); }
    this.next -= dt; if (this.next < 0) { this.next = 6 + Math.random() * 9; const s = Math.random() < 0.5; this.shoot.push({ az: this.yaw + (s ? -0.5 : 0.5) * Math.min(asp, 1.4), el: 0.45 + Math.random() * 0.3, an: s ? -0.3 : Math.PI + 0.3, l: 1 }); this.shoot = this.shoot.slice(-2); }
    const R = new Float32Array(16), Sh = new Float32Array(8); this.rings.forEach((r, i) => { r.r += dt; r.a *= Math.exp(-dt * 0.55); R.set([r.x, r.y, r.r, r.a > 0.02 ? r.a : 0], i * 4); }); this.shoot = this.shoot.filter((s) => (s.l -= dt * 1.1) > 0); this.shoot.forEach((s, i) => Sh.set([s.az, s.el, s.an, s.l], i * 4));
    if (dt > 0) { env.pass(this.mark, this.paint.b, { uP: this.paint.a.tex, uNoise: this.noise, uDt: Math.min(dt, 0.05), uT: t, uSeg: seg, uInk: ink }); this.paint.swap(); }
    // the part of the sky in view, and its mirror image, in angles
    const wide = Math.atan(asp * uF / Math.cos(pitch + Math.atan(uF) * 0.6)) * 1.12 + 0.05, top = Math.min(pitch + Math.atan(uF) + 0.04, 1.5), win = [this.yaw - wide, 0, wide * 2, top], P = { uWin: win, uTop: Math.tan(top), uJ: this.f++ % 64, uPow: 0.85 + 0.35 * Math.sin(t * 0.07) };
    env.pass(this.fold, this.map.a, { ...P, uP: this.paint.a.tex, uNoise: this.noise, uT: t, uR: [this.map.w, this.map.h], uNear: nar ? 1.55 : 1.12 });
    env.pass(this.comb, this.map.b, { uT: this.map.a.tex, uR: [this.map.w, this.map.h] });
    env.pass(this.sky, this.sk.b, { ...P, uFold: this.map.b.tex, uK: this.glow, uOld: this.sk.a.tex, uR: [this.sk.w, this.sk.h], uWin0: this.win || win, uKeep: this.win ? 0.72 : 0 }); this.sk.swap(); this.win = win;
    gl.bindTexture(gl.TEXTURE_2D, this.sk.a.tex); gl.generateMipmap(gl.TEXTURE_2D);
    env.pass(this.draw, this.hdr, { uAur: this.sk.a.tex, uGa: this.g.all[0], uGb: this.g.all[1], uNoise: this.noise, uWin: win, uRange: [E0, E1], uT: t, uMoon: this.moon, uR: [w, h], uView: view, uF, uJ: P.uJ, uRing: R, uShoot: Sh });
    env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr), uR: [w, h] });
  }
}
