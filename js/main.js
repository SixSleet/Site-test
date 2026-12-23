import { GL, Env, clamp } from './gl.js';
import { Input } from './input.js';
import { pieces } from './catalog.js';
import { Wall } from './wall.js';
import { Sound } from './sound.js';
import { Screen, measure } from './screen.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search), stepping = params.has('step');
const root = document.documentElement, canvas = $('#stage'), veil = $('#veil');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const find = (id) => pieces.find((p) => p.id === id);

let G, input, env, piece, wall, lens, sound = new Sound();
let current;             // id of the open piece, null on the index, undefined before the first page
let selected = pieces[0].id, auto = true, dwell = 0;
let live = null;         // id of the piece that is running; on the index it runs behind the names
let wanted = null, loading = null, token = 0;
const failed = new Set();
let t = 0, last = 0, paused = false, shot = null, raf = 0;
let css = { w: 0, h: 0 }, size = { w: 2, h: 2 };

/* ---------- quality ---------- */
const coarse = matchMedia('(pointer: coarse)').matches;
function firstTier() {
  const r = G.renderer.toLowerCase();
  if (/swiftshader|llvmpipe|software/.test(r)) return 0;
  if (coarse && Math.min(screen.width, screen.height) < 1100) return /adreno.*[ (][3-5]\d\d\b|mali-[t4]|mali-g[357]\d\b|powervr/.test(r) ? 0 : 1;
  if (/intel/.test(r) && !/arc/.test(r)) return 1;
  return 2;
}
async function rate() {
  if (params.has('q')) { gov.tier = clamp(+params.get('q') || 0, 0, 2); return; }
  const saved = sessionStorage.getItem('speed');
  gov.tier = firstTier();
  if (!saved && /swiftshader|llvmpipe|software/i.test(G.renderer)) return;
  const [tf, tier] = saved ? saved.split(',').map(Number) : [await measure(G)];
  if (tf > 0) gov.tier = tier ?? (tf < 0.12 ? 0 : tf < 1 || coarse ? 1 : 2);
  gov.speed = tf; gov.keep();
}
// Watches real frame times. Lowers resolution first, then detail; notices when
// the display itself is capped (battery saver) and stops fighting it.
const gov = {
  tier: 1, boost: 1, speed: 0, scale: 1, known: {}, sum: 0, n: 0, warm: 0, fails: 0, before: 0, locked: false, since: 0, worst: 0,
  // Pieces differ widely in cost (teraflops for 60 frames a second at normal size, by tier, in
  // the catalogue). Each gets the pixels that leave this chip some room to spare.
  fit(id) {
    if (params.has('b') || !this.speed || !this.tier) return clamp(+params.get('b') || 1, 0.5, 4);
    return clamp(this.speed * 0.6 / find(id).cost[this.tier - 1], 0.5, this.tier === 2 ? 3.5 : 2.4);
  },
  // a piece seen before starts where it settled; a new one starts where the others did
  begin(id) {
    this.sum = this.n = this.worst = this.fails = this.before = this.since = 0; this.warm = 30; this.locked = this.raised = false; this.boost = this.fit(id);
    const all = Object.values(this.known); this.scale = this.known[id] ?? (all.length ? all.reduce((a, b) => a + b) / all.length : 1);
  },
  keep() { sessionStorage.setItem('speed', this.speed + ',' + this.tier); },
  lower() { this.tier--; this.speed *= 0.6; this.known = {}; this.keep(); reload(); },
  tick(ms) {
    if (params.has('q') || this.locked || document.hidden || ms > 900 || live !== selected || wall.alpha > 0) return;
    if (this.warm > 0) { this.warm -= Math.max(1, ms / 20); return; } // counted in frames, or in time when frames are slow
    this.sum += ms; this.n++; this.since += ms; this.worst = Math.max(this.worst, ms);
    if (this.n < 30 && !(this.n > 5 && this.sum - this.worst > 900)) return;
    const avg = (this.sum - this.worst) / (this.n - 1); this.sum = this.n = this.worst = 0; // one hitch does not count
    if (avg > 21.5) {
      if (this.before && avg > this.before * 0.92) {
        if (++this.fails >= 2) {
          if (Math.abs(avg - 33.4) < 1.2 && Math.abs(this.before - 33.4) < 1.6) { this.locked = true; this.scale = 1; resize(); return; }
          if (this.tier > 0) { this.lower(); return; }
        }
      }
      this.before = avg; this.since = 0;
      if (this.scale > 0.45) { this.scale = Math.max(0.45, this.scale * clamp(Math.sqrt(16.6 / avg), avg > 45 ? 0.5 : 0.7, 0.92)); this.known[live] = this.scale; this.warm = 10; resize(); }
      else if (this.tier > 0) this.lower();
      else this.locked = true;
    } else if (avg < 17.4 && this.scale < 1 && this.since > 9000 && !this.raised) {
      this.raised = true; this.scale = this.known[live] = Math.min(1, this.scale * 1.15); this.warm = 10; this.before = 0; resize();
    }
  },
};

function resize() {
  if (!wall) return;
  css = { w: innerWidth, h: innerHeight };
  // the canvas always matches the screen; what the piece draws may be smaller, or larger to smooth edges
  const dpr = Math.min(devicePixelRatio || 1, 2.5), full = css.w * dpr * css.h * dpr, o = Math.min(1, Math.sqrt([1.6e6, 4e6, 8.4e6][gov.tier] / full)) * dpr;
  const W = Math.max(2, Math.round(css.w * o)), H = Math.max(2, Math.round(css.h * o));
  const max = ((piece && piece.maxPixels) || 2e6) * gov.boost; let k = Math.min(gov.tier === 2 && dpr < 1.6 ? 1.5 : 1, Math.sqrt(max / (W * H))) * gov.scale;
  if (Math.abs(k - 1) < 0.08) k = 1;
  const w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k));
  if (size.w !== w || size.h !== h || canvas.width !== W || canvas.height !== H || (piece && !piece.sized)) {
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    size = { w, h }; lens.size(w, h, W, H); wall.resize(W, H);
    if (piece) { piece.resize(w, h); piece.sized = true; }
    if (raf) draw(0);
  }
}

/* ---------- frame ---------- */
function draw(dt) {
  if (!wall?.now) return;
  const slow = calm.matches ? 0.4 : 1;
  t += dt * slow;
  const open = !!piece?.sized && live === selected;
  if (piece?.sized && (open || wall.alpha < 1)) piece.frame({ t, dt: dt * slow, w: size.w, h: size.h, input, css, sound, calm: calm.matches });
  wall.frame({ t, dt: dt * slow, w: size.w, h: size.h, input, open });
  lens.show();
  if (shot) { const f = shot; shot = null; canvas.toBlob(f, 'image/png'); }
}
function step(dt) {
  if (current === null) {
    dwell += dt;
    // rest on a name and the world behind it wakes up
    if (live !== selected && !loading && gov.tier > 0 && !failed.has(selected) && dwell > (live ? 0.9 : 0.3)) want(selected);
    if (auto && !loading && !calm.matches && dwell > (gov.tier ? 14 : 7)) select(pieces[(pieces.findIndex((p) => p.id === selected) + 1) % pieces.length].id, true);
  }
  draw(dt);
  sound.tick(dt, input);
  document.body.classList.toggle('quiet', !!current && !paused && input.idle > 4 && input.touched && $('#about').hidden && !document.activeElement?.closest?.('.chrome :focus-visible'));
  input.endFrame(dt);
}
function loop(now) {
  raf = requestAnimationFrame(loop);
  const ms = now - last; last = now;
  if (paused) { if (shot) draw(0); return; }
  gov.tick(ms);
  step(Math.min(ms / 1000, 1 / 24));
}

/* ---------- navigation ---------- */
const wait = (ms) => new Promise((r) => setTimeout(r, calm.matches ? Math.min(ms, 120) : ms));
function paint(p) {
  root.style.setProperty('--ground', p.ground); root.style.setProperty('--ink', p.ink);
  $('meta[name=theme-color]').content = p.ground;
}
function select(id, byItself) {
  const p = find(id);
  if (id !== selected || byItself) dwell = 0;
  selected = id; if (!byItself) auto = false;
  if (loading && loading !== id) { token++; wanted = null; } // stop waking something nobody asked for
  paint(p);
  document.querySelectorAll('#list a').forEach((a) => a.classList.toggle('on', a.dataset.id === id));
  $('#line').textContent = p.line;
  wall.show(id, [1, 3, 5].map((i) => parseInt(p.ink.slice(i, i + 2), 16) / 255));
}

/* One loader runs at a time. It gives up as soon as something else is wanted and
   always ends on the last thing asked for. The still covers the change. */
async function want(id) {
  wanted = id; if (loading && loading !== id) token++;
  if (loading) return;
  veil.classList.add('on');
  while (wanted && live !== wanted) {
    loading = wanted; const ok = await load(loading), was = loading; loading = null;
    if (!ok && wanted === was) break;
  }
  wanted = null; veil.classList.remove('on');
}
function drop() { if (piece) env.dispose(); piece = null; live = null; }
const breath = () => new Promise((r) => (stepping || document.hidden ? setTimeout(r) : requestAnimationFrame(r)));
async function load(id) {
  const mine = ++token, gone = () => mine !== token;
  if (piece) { // the still goes up before the old piece comes down
    if (live === selected) live = null;
    if (stepping) wall.alpha = 1; else await wait(400);
    if (gone()) return false;
  }
  drop(); wall.alpha = 1;
  gov.begin(id);
  const e = new Env(G, { tier: gov.tier, boost: gov.boost, calm: calm.matches });
  let next;
  try {
    const mod = await import(`./pieces/${id}.js`); if (gone()) return false;
    next = new mod.default(e); await e.ready(); if (gone()) return false;
    env = e; piece = next; piece.sized = false; resize();
    // long preparations hand control back between slices, so the still keeps moving
    const job = piece.start?.();
    if (job?.next) while (!job.next().done) { await breath(); if (gone()) return false; }
    input.reset(); failed.delete(id);
    live = id; draw(1 / 60); sound.scene(id);
    return true;
  } catch (err) {
    if (!gone() && !G.gl.isContextLost()) { console.error(err); failed.add(id); if (current) fail(id); }
    return false;
  } finally {
    if (live !== id || piece !== next) { if (piece === next) drop(); else e.dispose(); }
  }
}
// after a change of quality
function reload() { live = null; if (current || gov.tier > 0) want(current ?? selected); else { drop(); wall.alpha = 1; } }

// neighbours follow the address at once, so pressing next twice moves two
function neighbours() {
  const i = pieces.findIndex((x) => x.id === location.hash.slice(1)), n = pieces.length;
  if (i >= 0) {
    const prev = pieces[(i + n - 1) % n], next = pieces[(i + 1) % n];
    $('#prev').href = '#' + prev.id; $('#prev').setAttribute('aria-label', 'Previous: ' + prev.name);
    $('#next').href = '#' + next.id; $('#next').setAttribute('aria-label', 'Next: ' + next.name);
  }
}
function go() {
  neighbours();
  const p = find(location.hash.slice(1)), id = p?.id ?? null;
  if (id === current) return;
  current = id; paused = false; syncPause();
  $('#fail').hidden = true; document.body.classList.remove('quiet', 'failed');
  $('#about').hidden = true; $('#more').setAttribute('aria-expanded', 'false');
  if (p) { $('#name').textContent = p.name; $('#hint').textContent = p.hint; $('#note').textContent = p.note; }
  $('#index').hidden = !!p; $('#piece').hidden = !p;
  document.title = p ? `${p.name} · Phenomena` : 'Phenomena';
  root.classList.toggle('solid', !!p?.solid);
  input.reset();
  if (p) { select(id); want(id); } else { auto = true; select(selected, true); }
}
function fail(id) {
  document.body.classList.add('failed');
  $('#fail').hidden = false;
  $('#fail p').textContent = id
    ? 'This one could not start on your graphics chip. The others may still work.'
    : 'Phenomena needs WebGL 2 with floating-point textures. Update your browser, or turn on hardware acceleration in its settings.';
  $('#fail a').hidden = !id;
}

/* ---------- controls ---------- */
function syncPause() { const b = $('#pause'); b.textContent = paused ? 'Play' : 'Pause'; }
function togglePause() { paused = !paused; syncPause(); sound.hush(paused); if (paused) document.body.classList.remove('quiet'); }
function save() {
  shot = (blob) => {
    if (!blob) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `phenomena-${current}.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
}
function toggleSound() {
  const on = sound.toggle();
  document.querySelectorAll('.sound').forEach((b) => { b.textContent = on ? 'Sound on' : 'Sound off'; b.setAttribute('aria-pressed', on); });
}
function wire() {
  const list = $('#list');
  for (const p of pieces) {
    const li = document.createElement('li'), a = document.createElement('a');
    a.href = '#' + p.id; a.dataset.id = p.id; a.textContent = p.name;
    a.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') select(p.id); });
    a.addEventListener('focus', () => { if (a.matches(':focus-visible')) select(p.id); });
    li.append(a); list.append(li);
  }
  // hashchange arrives late, so quick presses must not wait for it
  for (const b of [$('#prev'), $('#next')]) b.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); location.hash = b.hash; neighbours(); });
  addEventListener('resize', () => { clearTimeout(wire.r); wire.r = setTimeout(resize, 120); });
  $('#pause').onclick = togglePause; $('#save').onclick = save;
  document.querySelectorAll('.sound').forEach((b) => { b.onclick = toggleSound; });
  $('#more').onclick = () => { const a = $('#about'); a.hidden = !a.hidden; $('#more').setAttribute('aria-expanded', String(!a.hidden)); };
  $('#fail a').onclick = () => { $('#fail').hidden = true; };
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (current) {
      if (e.key === 'Escape') { if (!$('#about').hidden) $('#more').click(); else location.hash = ''; }
      else if (e.key === 'ArrowRight') $('#next').click();
      else if (e.key === 'ArrowLeft') $('#prev').click();
      else if (e.key === ' ' && !e.target.closest('button,a')) { e.preventDefault(); togglePause(); }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const i = pieces.findIndex((p) => p.id === selected), n = pieces.length, j = (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      select(pieces[j].id); list.children[j].firstChild.focus();
    }
  });
  document.addEventListener('visibilitychange', () => { last = performance.now(); gov.warm = 30; sound.hush(document.hidden || paused); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); token++; wanted = null; piece = null; live = null; });
  canvas.addEventListener('webglcontextrestored', async () => { G = new GL(canvas); await prepare(); reload(); });
}

/* ---------- start ---------- */
async function prepare() {
  lens = new Screen(G); wall = new Wall(G);
  await Promise.all([lens.env.ready(), wall.env.ready()]); resize();
  await Promise.race([wall.show(find(location.hash.slice(1))?.id ?? selected), new Promise((r) => setTimeout(r, 4000))]);
}
wire();
try {
  G = new GL(canvas);
  input = new Input(canvas);
  // On the index the names sit above the canvas; let the picture feel the pointer through them.
  $('#index').addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { input.x = e.clientX / innerWidth; input.y = 1 - e.clientY / innerHeight; input.present = true; } });
  rate().then(prepare).then(() => {
    addEventListener('hashchange', go); go();
    document.body.classList.add('ready'); wall.gather(pieces.map((p) => p.id));
    if (stepping) {
      window.__step = (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) step(dt); G.gl.finish(); };
      window.__app = { get piece() { return piece; }, get input() { return input; }, gl: G.gl, gov, select, get wall() { return wall; }, get live() { return live; }, get selected() { return selected; }, get size() { return size; } };
    } else { last = performance.now(); raf = requestAnimationFrame(loop); }
  }).catch((err) => { console.error(err); fail(null); });
} catch (err) { console.error(err); fail(null); }
