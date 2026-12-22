// One pointer model for mouse, pen and touch. Coordinates are 0..1, y up.
export class Input {
  constructor(el) {
    this.el = el;
    this.x = this.y = 0.5; this.dx = this.dy = 0;
    this.down = false; this.present = false; this.held = 0;
    this.wheel = 0; this.pinch = 0; this.taps = []; this.idle = 999; this.touched = false;
    this.pts = new Map();
    const at = (e) => { const r = el.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height]; };
    el.addEventListener('pointerdown', (e) => {
      try { el.setPointerCapture(e.pointerId); } catch {}
      const [x, y] = at(e);
      this.pts.set(e.pointerId, { x, y, t: performance.now(), move: 0, sx: e.clientX, sy: e.clientY });
      if (this.pts.size === 1) { this.x = x; this.y = y; this.down = true; this.held = 0; this.lead = e.pointerId; } else { this.down = false; this.multi = true; }
      this.present = true; this.idle = 0; this.touched = true;
    });
    el.addEventListener('pointermove', (e) => {
      const [x, y] = at(e), p = this.pts.get(e.pointerId);
      if (p) {
        const before = this.spread();
        p.move = Math.max(p.move, Math.hypot(e.clientX - p.sx, e.clientY - p.sy));
        p.x = x; p.y = y;
        if (this.pts.size === 2) { this.pinch += this.spread() - before; this.idle = 0; return; }
        if (e.pointerId !== this.lead) return;
      } else if (e.pointerType === 'touch') return;
      this.dx += x - this.x; this.dy += y - this.y; this.x = x; this.y = y;
      this.present = true; this.idle = 0;
    });
    const up = (e) => {
      const p = this.pts.get(e.pointerId); this.pts.delete(e.pointerId);
      if (p && e.type === 'pointerup' && !this.multi && p.move < 9 && performance.now() - p.t < 350) this.taps.push({ x: p.x, y: p.y });
      this.down = false;
      if (!this.pts.size) { this.multi = false; if (e.pointerType !== 'mouse') this.present = false; }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { if (!this.pts.size) this.present = false; });
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.wheel += e.deltaY * (e.deltaMode ? 16 : 1); this.idle = 0; this.touched = true; }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  spread() { const [a, b] = [...this.pts.values()]; return a && b ? Math.hypot((a.x - b.x) * this.el.clientWidth, (a.y - b.y) * this.el.clientHeight) / this.el.clientHeight : 0; }
  // Positive = zoom in. Merges wheel and pinch.
  get zoom() { return -this.wheel * 0.0012 + this.pinch * 2.2; }
  reset() { this.down = false; this.held = 0; this.idle = 999; this.touched = false; this.pts.clear(); this.multi = false; this.endFrame(0); }
  endFrame(dt) { this.dx = this.dy = this.wheel = this.pinch = 0; this.taps.length = 0; this.idle += dt; this.held = this.down ? this.held + dt : 0; }
}
