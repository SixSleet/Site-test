import { HEAD, COMMON, Env, clamp, ease, lerp } from './gl.js';

// Stands in for a piece until the real one is running: a still that the piece itself
// drew. Stills flow into each other, and dissolve when the live picture is ready.
export class Wall {
  constructor(G) {
    this.G = G; const env = this.env = new Env(G, { tier: 1 });
    this.mix = env.program(HEAD + COMMON + `
      uniform sampler2D uOld,uPic,uNoise; uniform vec2 uR,uMove; uniform float uM,uT,uAsp,uZoom; uniform vec4 uPush; uniform vec3 uGlow; out vec4 o;
      void main(){ vec2 u=gl_FragCoord.xy/uR,p=u*vec2(uR.x/uR.y,1.); vec4 n=texture(uNoise,p*.31+uT*.004),k=texture(uNoise,p*1.3-uT*.006); float a=uR.x/uR.y;
        float at=n.b*.6+k.r*.25+.15*u.x,e=smoothstep(at-.10,at+.10,uM*1.2-.10); vec2 f=n.rg-.5+(k.gb-.5)*.35; vec2 d=p-uPush.xy; vec2 w=uPush.zw*exp(-dot(d,d)*14.);
        vec2 s=a>uAsp?vec2(1.,uAsp/a):vec2(a/uAsp,1.); vec2 q=(u-.5-w-f*(1.-e)*.30)*s*uZoom+.5+uMove; vec3 b=texture(uPic,vec2(q.x,1.-q.y)).rgb;
        vec3 c=uM<1.?mix(texture(uOld,u+f*e*.30).rgb,b,e):b; c+=uGlow*e*(1.-e)*.55*step(uM,.9999); o=vec4(c,1.); }`);
    this.over = env.program(HEAD + `uniform sampler2D uT,uNoise; uniform vec2 uR; uniform float uA; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR,p=u*vec2(uR.x/uR.y,1.); float n=texture(uNoise,p*.37+.2).r*.7+texture(uNoise,p*1.7).g*.3; float a=smoothstep(n-.22,n+.22,uA*1.44-.22); o=vec4(texture(uT,u).rgb*a,a); }`);
    this.noise = env.noise(256, 3, 6, 29); this.files = {}; this.alpha = 1; this.m = 1; this.push = [0, 0, 0, 0]; this.mx = this.my = 0; this.z = 0;
  }
  get tall() { return innerWidth < innerHeight * 0.8; }
  file(id) {
    const key = id + (this.tall ? '-tall' : '');
    return this.files[key] ||= fetch(`stills/${key}.webp`).then((r) => (r.ok ? r.blob() : Promise.reject(r.status))).catch(() => { delete this.files[key]; });
  }
  // the rest arrive one after another, once the page is up
  async gather(ids) { if (navigator.connection?.saveData) return; for (const id of ids) await this.file(id); }
  async show(id, glow = this.glow) {
    this.glow = glow; if (id === this.id) return;
    this.id = id;
    const blob = await this.file(id), img = blob && this.id === id && await createImageBitmap(blob).catch(() => null);
    if (this.id !== id || !img) return;
    const { gl } = this.env, tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const s of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, s, gl.MIRRORED_REPEAT);
    // what is on screen now becomes the picture we leave behind
    if (this.pic) { gl.deleteTexture(this.pic.tex); const s = this.old; this.old = this.now; this.now = s; this.m = 0; }
    this.pic = { tex, asp: img.width / img.height }; this.z = 0; img.close();
  }
  // Sized after the canvas, not after the piece: pieces change size as they load, and a
  // transition under way must not notice.
  resize(w, h) {
    const k = Math.min(1, Math.sqrt(2e6 / (w * h))); w = Math.round(w * k); h = Math.round(h * k);
    if (this.now && this.now.w === w && this.now.h === h) return;
    this.env.free(this.now, this.old); this.now = this.env.target(w, h, 'rgba8'); this.old = this.env.target(w, h, 'rgba8'); this.m = 1;
    if (this.id && this.wasTall !== this.tall) { const id = this.id; this.id = null; this.show(id, this.glow); } this.wasTall = this.tall;
  }
  frame({ t, dt, w, h, input, open }) {
    this.alpha = clamp(this.alpha + (open ? -dt / 1.1 : dt / 0.35), 0, 1);
    if (!this.pic || this.alpha <= 0) return;
    const { env } = this, a = w / h, D = Math.max(dt, 0.004); this.m = Math.min(1, this.m + dt / 1.15); this.z += dt;
    this.mx = lerp(this.mx, input.present ? input.x - 0.5 : 0, ease(2, dt)); this.my = lerp(this.my, input.present ? input.y - 0.5 : 0, ease(2, dt));
    const P = this.push, k = ease(5, dt); this.push = [input.x * a, input.y, lerp(P[2], clamp(input.dx / D * 0.03, -0.06, 0.06), k), lerp(P[3], clamp(input.dy / D * 0.03, -0.06, 0.06), k)];
    const u = this.m, e = u * u * (3 - 2 * u);
    env.pass(this.mix, this.now, { uOld: this.old.tex, uPic: this.pic.tex, uNoise: this.noise, uR: [this.now.w, this.now.h], uM: e, uT: t, uAsp: this.pic.asp, uZoom: 0.93 - 0.03 * (1 - Math.exp(-this.z * 0.12)), uMove: [this.mx * 0.022, -this.my * 0.022], uPush: this.push, uGlow: this.glow || [0, 0, 0] });
    env.blend('over'); env.pass(this.over, null, { uT: this.now.tex, uNoise: this.noise, uR: [w, h], uA: this.alpha }); env.blend(null);
  }
}
