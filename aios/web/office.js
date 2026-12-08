// Isometric office renderer. Everything here is local vector drawing driven by
// the state the server pushes: no images, no model calls, no fabricated work.
import { nameOf, t } from './i18n.js';

const TW = 72, TH = 36;                 // tile width / height
const DEPT_COLOR = {
  exec: '#8c6b1f', assistant: '#2f6d63', academic: '#3c5f93', business: '#7a4b6e',
  research: '#2e6a86', creative: '#9a5230', tech: '#44618a', finance: '#4a6b3c',
  operations: '#5c5f74', security: '#8a3f3f', lab: '#5b4b86', ai: '#2f7f8c',
};
const STATE_COLOR = {
  idle: '#8b9199', working: '#3f8f6d', researching: '#3b7fa8', designing: '#b2703a',
  analyzing: '#6f63b5', collaborating: '#2f8d8a', scheduled: '#7c8591',
  waiting_approval: '#c08a1e', completed: '#3f8f6d', error: '#b14a46',
  offline: '#6b7076', paused: '#6b7076',
};
const MOVING = new Set(['working', 'researching', 'designing', 'analyzing', 'collaborating']);

export class Office {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.departments = [];
    this.employees = [];
    this.selected = null;
    this.hover = null;
    this.quiet = localStorage.getItem('aios_quiet') === '1';
    this.t0 = performance.now();
    this.pulses = new Map();            // employee_id -> pulse start (real event)
    this.offset = { x: 0, y: 0 };
    this.scale = 1;
    this._onPick = null;
    this._resize();
    addEventListener('resize', () => this._resize());
    canvas.addEventListener('pointermove', (e) => { this.hover = this._pick(e); canvas.style.cursor = this.hover ? 'pointer' : 'default'; });
    canvas.addEventListener('pointerleave', () => { this.hover = null; });
    canvas.addEventListener('click', (e) => {
      const hit = this._pick(e);
      if (hit && this._onPick) this._onPick(hit.id);
    });
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  onPick(fn) { this._onPick = fn; }
  setQuiet(v) { this.quiet = v; localStorage.setItem('aios_quiet', v ? '1' : '0'); }

  setData({ departments, employees }) {
    if (departments) this.departments = departments;
    if (employees) this.employees = employees;
    this._layout();
  }
  /** A real event happened for this employee — flash their station once. */
  pulse(id) { this.pulses.set(id, performance.now()); }

  _resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const r = this.c.getBoundingClientRect();
    this.c.width = Math.max(320, r.width) * dpr;
    this.c.height = Math.max(260, r.height) * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = this.c.width / dpr; this.h = this.c.height / dpr;
    this._layout();
  }
  _layout() {
    const cols = Math.max(1, ...this.departments.map((d) => d.x + d.w));
    const rows = Math.max(1, ...this.departments.map((d) => d.y + d.h));
    this.grid = { cols, rows };
    const pw = (cols + rows) * TW / 2, ph = (cols + rows) * TH / 2;
    this.scale = Math.min(this.w / (pw + 40), this.h / (ph + 70), 1.6);
    this.offset = { x: this.w / 2, y: (this.h - ph * this.scale) / 2 + 24 };
    for (const e of this.employees) {
      const d = this.departments.find((x) => x.id === e.dept);
      if (!d) continue;
      const seats = this.employees.filter((x) => x.dept === d.id).length;
      const perRow = Math.max(1, Math.min(seats, Math.floor(d.w / 1.5)));
      const step = Math.min(2.6, (d.w - 1.1) / Math.max(1, perRow - 1) || 1.45);
      const gx = d.x + 0.55 + (e.seat % perRow) * (perRow > 1 ? step : 0);
      const gy = d.y + 0.75 + Math.floor(e.seat / perRow) * 1.25;
      e._g = { x: Math.min(gx, d.x + d.w - 0.5), y: Math.min(gy, d.y + d.h - 0.4) };
    }
  }
  iso(gx, gy) {
    return {
      x: this.offset.x + (gx - gy) * (TW / 2) * this.scale,
      y: this.offset.y + (gx + gy) * (TH / 2) * this.scale,
    };
  }
  _pick(ev) {
    const r = this.c.getBoundingClientRect();
    const mx = ev.clientX - r.left, my = ev.clientY - r.top;
    let best = null, bd = 26 * this.scale;
    for (const e of this.employees) {
      if (!e._g) continue;
      const p = this.iso(e._g.x, e._g.y);
      const d = Math.hypot(mx - p.x, my - (p.y - 20 * this.scale));
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  // ---- drawing -------------------------------------------------------------
  frame(now) {
    const ctx = this.ctx;
    const time = (now - this.t0) / 1000;
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.save();
    this._floor();
    for (const d of this.departments) this._room(d);
    const sorted = [...this.employees].filter((e) => e._g).sort((a, b) => (a._g.x + a._g.y) - (b._g.x + b._g.y));
    for (const e of sorted) this._station(e, time, now);
    // labels last, on an opaque chip, so a desk never swallows a room name
    for (const d of this.departments) this._roomLabel(d);
    ctx.restore();
  }
  _quad(gx, gy, w, h) {
    const ctx = this.ctx;
    const a = this.iso(gx, gy), b = this.iso(gx + w, gy), c = this.iso(gx + w, gy + h), d = this.iso(gx, gy + h);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath();
  }
  /** The whole floor plate, with a faint tile grid. Drawn once, behind everything. */
  _floor() {
    const ctx = this.ctx, s = this.scale;
    const { cols, rows } = this.grid || { cols: 12, rows: 8 };
    this._quad(-0.3, -0.3, cols + 0.6, rows + 0.6);
    const top = this.iso(0, 0), bot = this.iso(cols, rows);
    const g = ctx.createLinearGradient(0, top.y, 0, bot.y);
    g.addColorStop(0, '#18212c'); g.addColorStop(1, '#0f161e');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#263241'; ctx.lineWidth = 1.5 * s; ctx.stroke();
    ctx.strokeStyle = '#1e2835'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= cols; x++) { const a = this.iso(x, 0), b = this.iso(x, rows); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    for (let y = 0; y <= rows; y++) { const a = this.iso(0, y), b = this.iso(cols, y); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    ctx.stroke();
  }

  /** A solid box in the iso projection: top face plus the two visible sides. */
  _box(gx, gy, w, h, z, top, side) {
    const ctx = this.ctx, s = this.scale, dz = z * TH * s;
    const P = (x, y, lift = 0) => { const p = this.iso(x, y); return { x: p.x, y: p.y - lift }; };
    const a = P(gx, gy, dz), b = P(gx + w, gy, dz), c = P(gx + w, gy + h, dz), d = P(gx, gy + h, dz);
    const c0 = P(gx + w, gy + h), d0 = P(gx, gy + h), b0 = P(gx + w, gy);
    ctx.fillStyle = side;
    ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(c.x, c.y); ctx.lineTo(c0.x, c0.y); ctx.lineTo(d0.x, d0.y); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b0.x, b0.y); ctx.lineTo(c0.x, c0.y); ctx.closePath();
    ctx.fillStyle = side + 'cc'; ctx.fill();
    ctx.fillStyle = top;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill();
  }

  _room(d) {
    const ctx = this.ctx, s = this.scale;
    const col = DEPT_COLOR[d.id] || '#555';
    // a low raised platform per department: reads as a room without walls
    // getting in the way of the desks behind it
    this._box(d.x + 0.07, d.y + 0.07, d.w - 0.14, d.h - 0.14, 0.14, col + '1f', col + '3a');
    this._quad(d.x + 0.07, d.y + 0.07, d.w - 0.14, d.h - 0.14);
    ctx.save();
    ctx.translate(0, -0.14 * TH * s);
    ctx.strokeStyle = col + '70'; ctx.lineWidth = 1.1 * s;
    this._quad(d.x + 0.07, d.y + 0.07, d.w - 0.14, d.h - 0.14); ctx.stroke();
    ctx.restore();
  }

  _roomLabel(d) {
    const ctx = this.ctx, s = this.scale;
    const col = DEPT_COLOR[d.id] || '#555';
    const p = this.iso(d.x + 0.3, d.y + 0.18);
    ctx.font = `600 ${Math.round(10.5 * s)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const label = nameOf(d.name).toUpperCase();
    const w = ctx.measureText(label).width + 12 * s;
    ctx.fillStyle = '#0b1016f2';
    ctx.beginPath();
    ctx.roundRect(p.x - w / 2, p.y - 9 * s, w, 15 * s, 7 * s);
    ctx.fill();
    ctx.strokeStyle = col + '66'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillText(label, p.x, p.y + 2 * s);
  }
  _station(e, time, now) {
    const ctx = this.ctx;
    const p = this.iso(e._g.x, e._g.y);
    const s = this.scale;
    const state = e.enabled ? (e.state || 'idle') : 'offline';
    const col = STATE_COLOR[state] || '#888';
    const animate = !this.quiet && !this.reduced && MOVING.has(state);
    const phase = time * (state === 'working' ? 6 : 2.2) + (e.seat * 1.7);

    ctx.save();
    // shadow, then the desk as a solid box
    ctx.fillStyle = '#00000055';
    ctx.beginPath(); ctx.ellipse(p.x, p.y + 2 * s, 14 * s, 6 * s, 0, 0, Math.PI * 2); ctx.fill();
    this._box(e._g.x - 0.12, e._g.y - 0.34, 0.62, 0.5, 0.42, '#323a44', '#1f252c');
    // monitor standing on the desk, lit only when the employee is busy
    const mTop = this.iso(e._g.x + 0.19, e._g.y - 0.09);
    const mY = mTop.y - 0.42 * TH * s;
    ctx.fillStyle = '#1b2026';
    ctx.fillRect(mTop.x - 1.6 * s, mY - 5 * s, 3.2 * s, 5 * s);
    ctx.fillStyle = '#0f141a';
    ctx.fillRect(mTop.x - 9 * s, mY - 16 * s, 18 * s, 11.5 * s);
    const lit = state !== 'idle' && state !== 'offline' && state !== 'paused';
    ctx.fillStyle = lit ? col + (animate ? 'cc' : '99') : '#232a32';
    ctx.fillRect(mTop.x - 7.8 * s, mY - 15 * s, 15.6 * s, 9.5 * s);
    if (lit && animate) {
      ctx.fillStyle = '#ffffff22';
      const lines = 3;
      for (let i = 0; i < lines; i++) {
        const w = (6 + ((Math.sin(phase * 0.7 + i * 2) + 1) / 2) * 8) * s;
        ctx.fillRect(mTop.x - 6.5 * s, mY - 13 * s + i * 2.8 * s, w, 1.4 * s);
      }
    }
    // monitor glow when actually busy
    if (state !== 'idle' && state !== 'offline' && state !== 'paused') {
      const flick = animate ? 0.55 + 0.25 * Math.sin(phase * 2) : 0.5;
      ctx.fillStyle = col + Math.round(flick * 120).toString(16).padStart(2, '0');
      ctx.beginPath();
      ctx.ellipse(p.x + 6 * s, p.y - 14 * s, 16 * s, 7 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // selection / pulse ring
    const pulseAt = this.pulses.get(e.id);
    const pulseAge = pulseAt ? (now - pulseAt) / 900 : 2;
    if (this.selected === e.id || this.hover?.id === e.id || pulseAge < 1) {
      ctx.strokeStyle = this.selected === e.id ? '#e8d9a8' : col;
      ctx.globalAlpha = pulseAge < 1 ? 1 - pulseAge : 0.8;
      ctx.lineWidth = 1.6 * s;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, (26 + (pulseAge < 1 ? pulseAge * 10 : 0)) * s, (13 + (pulseAge < 1 ? pulseAge * 5 : 0)) * s, 0, 0, Math.PI * 2);
      ctx.stroke(); ctx.globalAlpha = 1;
    }

    // character: body, head, arms
    const bob = animate ? Math.sin(phase * 0.8) * 1.2 * s : 0;
    const bx = p.x, by = p.y - 12 * s + bob;
    ctx.fillStyle = state === 'offline' || state === 'paused' ? '#555b63' : DEPT_COLOR[e.dept] || '#667';
    ctx.beginPath();
    ctx.moveTo(bx - 7 * s, by + 12 * s);
    ctx.quadraticCurveTo(bx - 8 * s, by - 2 * s, bx, by - 3 * s);
    ctx.quadraticCurveTo(bx + 8 * s, by - 2 * s, bx + 7 * s, by + 12 * s);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d8c7a6';
    ctx.beginPath(); ctx.arc(bx, by - 9 * s, 5.2 * s, 0, Math.PI * 2); ctx.fill();
    // hands: typing when working, raised when collaborating, still otherwise
    const hand = animate
      ? (state === 'working' ? Math.abs(Math.sin(phase)) * 3 * s
        : state === 'designing' ? Math.sin(phase) * 4 * s
        : Math.sin(phase * 0.6) * 1.5 * s)
      : 0;
    ctx.strokeStyle = '#d8c7a6'; ctx.lineWidth = 2 * s; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx - 6 * s, by + 3 * s); ctx.lineTo(bx - 9 * s, by + 7 * s - hand);
    ctx.moveTo(bx + 6 * s, by + 3 * s); ctx.lineTo(bx + 9 * s, by + 7 * s + hand);
    ctx.stroke();

    // state badge above the head
    const badge = { researching: '?', designing: '✦', analyzing: '▤', collaborating: '◌', waiting_approval: '!', error: '×', scheduled: '◔' }[state];
    if (badge) {
      const lift = animate ? Math.sin(time * 3 + e.seat) * 2 * s : 0;
      ctx.fillStyle = col;
      ctx.font = `bold ${Math.round(12 * s)}px ui-sans-serif, system-ui`;
      ctx.textAlign = 'center';
      ctx.fillText(badge, bx, by - 17 * s + lift);
    }
    // name plate
    ctx.font = `${Math.round(9.5 * s)}px ui-sans-serif, system-ui`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9aa2ab';
    ctx.fillText(nameOf(e.name), bx, p.y + 16 * s);
    if (this.selected === e.id || this.hover?.id === e.id) {
      ctx.fillStyle = col;
      ctx.fillText(t(state), bx, p.y + 27 * s);
    }
    ctx.restore();
  }

  start() {
    let last = 0;
    const loop = (now) => {
      // Low-resource view drops to ~6 fps; the normal view is capped at 30.
      const minGap = this.quiet || this.reduced ? 160 : 33;
      if (now - last >= minGap) { this.frame(now); last = now; }
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }
  stop() { cancelAnimationFrame(this._raf); }
}
