// 2D canvas renderer: the fallback when WebGL is missing or too slow (tier '2d'), and the `?debug=physics` overlay.
// Draws the same sim and lamp states as the 3D view, top-down.
import { K, BALL_R } from '../sim/physics.js';
import { chaseStates, chasePath, thermal, springHeat } from '../sim/lamps.js';
import { allLabels, labelScale } from '../sim/labels.js';
import { shape, paintLabels } from './playfield.js';

export { shape };

const RIM_LIT = 0.55;   // S2-10: a lamp at this brightness or more counts as lit for the white rim
// W2-S1-05: lower-field darkening under Ball highlight (matching view3d HIGHLIGHT.floorDark / floorTo)
export const FLOOR_DARK = 0.40;
export const FLOOR_TO = 0.6;
// W2-S1-05: muted brass/slate static hardware palette so only the chrome ball and lit inserts claim peak luminance
export const PALETTE_2D = {
  wall: '#627082',
  rubber: '#7c6538',
  sling: '#b8634d',
  target: '#a68e58',
  gate: '#627082',
  rampRail: '#7c6538',
  rampRailUpper: 'rgba(124,101,56,0.85)',
  wireRail: 'rgba(98,112,130,0.82)',
  rampBed: 'rgba(124,101,56,0.18)',
  wireBed: 'rgba(98,112,130,0.14)',
  post: '#8a7342',
  bumperInner: '#3fe0c5',
  bumperOuter: '#2a9d8f',
  bumperBrass: '#ffd877',
  plunger: '#7a8494',
  scoopRim: '#b8634d',
  saucerRim: '#7c6538',
};
// W3-S1-01: a flat flipper is the 3D one seen from above: its crimson rubber (toys.py flipper_rubber), the cream body `inset` mm inside it, a gold line
export const FLIPPER_2D = { rubber: '#c8202a', body: '#f4f1ea', gold: '#c9a050', inset: 1.7 };

export function createView2D(canvas, T, lamps) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, s = 1, ox = 0, oy = 0, dpr = 1;
  // The playfield painting the 3D table wears, drawn under the flat parts so the light tier is the same place (S4-09). It is
  // painted once into a canvas at the current size, with the 3D table's night grade, and that canvas is what each frame draws.
  let paint = null, paintImg = null, paintFor = '';
  const labelList = allLabels(lamps);
  let labels = null, labelsFor = '', floorGrad = null;
  let lastHl = { rims: 0, ghosts: 0, floorDark: 0 };
  const outlinePath = () => {
    const X = (x) => ox + x * s, Y = (y) => oy + (T.height - y) * s;
    ctx.beginPath(); ctx.moveTo(X(10), Y(0)); ctx.lineTo(X(10), Y(830));
    ctx.arc(X(264), Y(830), 254 * s, Math.PI, 0); ctx.lineTo(X(518), Y(0)); ctx.closePath();
  };
  const buildFloorGrad = () => {
    if (T.height * s < 2) return null;
    const yTop = oy + (T.height - T.height * FLOOR_TO) * s, yBot = oy + T.height * s;
    const fg = ctx.createLinearGradient(0, yTop, 0, yBot);
    for (let i = 0; i <= 8; i++) {
      const u = i / 8, v = FLOOR_TO * (1 - u);
      const x = Math.max(0, Math.min(1, (v - 0.03) / (FLOOR_TO - 0.03)));
      const a = FLOOR_DARK * (1 - x * x * (3 - 2 * x));
      fg.addColorStop(u, `rgba(0,0,0,${a.toFixed(4)})`);
    }
    return fg;
  };
  // W1-S5-03 / W2-S1-05: composite the shared playfield labels layer in 2D so bathhouse/feature callouts match 3D
  const ensureLabels = () => {
    const w = Math.round(T.width * s), h = Math.round(T.height * s), key = w + 'x' + h + '@' + dpr;
    if (w < 2 || h < 2) return null;
    if (labels && labelsFor === key) return labels;
    const cssPerMm = s / dpr;
    labels = paintLabels(T, lamps, s, (l) => labelScale(cssPerMm, l.size, l.cap), labelList);
    labelsFor = key;
    return labels;
  };
  const ensurePaint = () => {
    const uri = typeof window !== 'undefined' && window.__PB_ART && window.__PB_ART['pf-full'];
    if (!uri) return null;
    if (!paintImg) { paintImg = new Image(); paintImg.onload = () => { paintFor = ''; }; paintImg.src = uri; }
    if (!paintImg.complete || !paintImg.naturalWidth) return null;
    const w = Math.round(T.width * s), h = Math.round(T.height * s), key = w + 'x' + h;
    if (w < 2 || h < 2) return null;
    if (paint && paintFor === key) return paint;
    paint = document.createElement('canvas'); paint.width = w; paint.height = h; paintFor = key;
    const g = paint.getContext('2d'), k = s;
    g.beginPath(); g.moveTo(10 * k, h); g.lineTo(10 * k, h - 830 * k); g.arc(264 * k, h - 830 * k, 254 * k, Math.PI, 0); g.lineTo(518 * k, h); g.closePath(); g.clip();
    g.drawImage(paintImg, 0, 0, w, h);
    g.globalCompositeOperation = 'multiply'; g.fillStyle = '#b3a9cc'; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over';   // the night grade of gfx/playfield.js
    const dk = g.createLinearGradient(0, 0, 0, h);
    dk.addColorStop(0, 'rgba(10,8,20,0.12)'); dk.addColorStop(0.5, 'rgba(10,8,20,0.17)'); dk.addColorStop(1, 'rgba(10,8,20,0.32)');   // the painting is already graded: a light shade for the flat parts to read against
    g.fillStyle = dk; g.fillRect(0, 0, w, h);
    return paint;
  };
  const view = {
    kind: '2d',
    resize(w, h, ratio = 1) {
      dpr = ratio; W = w; H = h;
      canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
      s = Math.min(w / T.width, h / T.height) * ratio;
      ox = (canvas.width - T.width * s) / 2; oy = (canvas.height - T.height * s) / 2;
      floorGrad = buildFloorGrad();
    },
    hasArt() { return !!ensurePaint(); },
    labelInfo() { const cssPerMm = s / dpr; return labelList.map((l) => { const sc = labelScale(cssPerMm, l.size, l.cap); return { text: l.text, size: l.size, scale: sc, px: l.size * sc * cssPerMm }; }); },
    highlightInfo() { return { ...lastHl }; },
    toScreen(x, y) { return [(ox + x * s) / dpr, (oy + (T.height - y) * s) / dpr]; },
    draw(G, alpha, lampOn, interp, opts = {}) {
      const X = (x) => ox + x * s, Y = (y) => oy + (T.height - y) * s;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#0b0a12'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      // playfield
      const g = ctx.createLinearGradient(0, Y(T.height), 0, Y(0));
      g.addColorStop(0, '#1d2a3a'); g.addColorStop(0.45, '#2a2437'); g.addColorStop(1, '#3a2a22');
      ctx.fillStyle = g;
      outlinePath(); ctx.fill();
      const art = ensurePaint();
      if (art) ctx.drawImage(art, ox, oy);
      // W2-S1-05: lower-field floorDark under Ball highlight (matches view3d HIGHLIGHT.floorDark)
      if (opts.highlight && floorGrad) {
        ctx.save();
        outlinePath(); ctx.clip();
        ctx.fillStyle = floorGrad;
        ctx.fillRect(ox, oy + (T.height - T.height * FLOOR_TO) * s, T.width * s, T.height * FLOOR_TO * s);
        ctx.restore();
      }
      // lamps
      for (const l of lamps) {
        const v = lampOn[l.name] || 0;
        ctx.save(); ctx.translate(X(l.x), Y(l.y)); ctx.rotate(-l.angle);
        ctx.globalAlpha = 0.25 + 0.75 * v;
        ctx.fillStyle = v > 0.05 ? l.color : '#3a3442';
        if (v > 0.5) { ctx.shadowColor = l.color; ctx.shadowBlur = 10 * s; }
        shape(ctx, l.shape, l.size * s);
        const rv = opts.rimOn ? (opts.rimOn[l.name] || 0) : v;
        if (opts.rim && rv > RIM_LIT) { ctx.globalAlpha = 1; ctx.lineWidth = Math.max(1.5, 2 * s); ctx.strokeStyle = '#ffffff'; ctx.shadowBlur = 0; ctx.stroke(); }   // S2-10 / W5-S5-03: steady white rim on active/lit inserts
        ctx.restore();
      }
      ctx.shadowBlur = 0;
      const run = chaseStates(G, opts.reduced);   // the light from the tower to the lock a ramp lit
      if (run) chasePath(lamps).forEach(([x, y], i) => { if (!run[i]) return; ctx.globalAlpha = run[i]; ctx.fillStyle = '#ffc94a'; ctx.beginPath(); ctx.arc(X(x), Y(y), 5 * s, 0, Math.PI * 2); ctx.fill(); });
      ctx.globalAlpha = 1;
      const lbl = ensureLabels();
      if (lbl) ctx.drawImage(lbl, ox, oy);
      // ramps (translucent, muted brass/slate — W2-S1-05)
      for (const r of T.ramps) {
        ctx.strokeStyle = r.layer === 2 ? PALETTE_2D.rampBed : PALETTE_2D.wireBed;
        ctx.lineWidth = (r.layer === 2 ? 36 : 30) * s; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); r.pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])))); ctx.stroke();
      }
      // walls (W2-S1-05: muted brass/slate strokes so only the ball and lit inserts claim peak luminance)
      ctx.lineCap = 'round';
      for (let i = 0; i < T.segs.length; i++) {
        const sg = T.segs[i];
        if (sg.vis === 'none' || G.w.drops[i]) continue;   // W1-S5-03 / W2-S1-05: skip invisible collision walls (arlingtonBlock)
        const col = sg.mask === 1 ? ({ [K.RUBBER]: PALETTE_2D.rubber, [K.SLING]: PALETTE_2D.sling, [K.TARGET]: PALETTE_2D.target, [K.GATE]: PALETTE_2D.gate }[sg.kind] || PALETTE_2D.wall)
          : sg.mask === 2 ? PALETTE_2D.rampRailUpper
          : (sg.mask & 2) ? PALETTE_2D.rampRail
          : sg.mask === 4 ? PALETTE_2D.wireRail
          : PALETTE_2D.wall;
        ctx.strokeStyle = col; ctx.lineWidth = Math.max(1, sg.r * 2 * s);
        ctx.beginPath(); ctx.moveTo(X(sg.ax), Y(sg.ay)); ctx.lineTo(X(sg.bx), Y(sg.by)); ctx.stroke();
      }
      const th = thermal(springHeat(G));   // W3-S2-02: the springs' colour, teal at 100 F to white-gold at 143 F, as on the 3D table
      for (const c of T.circles) {
        const cx = X(c.x), cy = Y(c.y), cr = c.r * s;
        if (c.kind === K.BUMPER) {
          // W1-S5-03 / W2-S1-05: thermal spring teal (#3fe0c5 -> #2a9d8f) & brass (#ffd877) bumper caps; W3-S2-02: warming with the springs (at 100 F those colours)
          const bg = ctx.createRadialGradient(cx, cy, cr * 0.35, cx, cy, cr);
          bg.addColorStop(0, th.glow);
          bg.addColorStop(0.68, th.glow);
          bg.addColorStop(1, th.edge);
          ctx.fillStyle = bg;
          ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = PALETTE_2D.bumperBrass; ctx.lineWidth = Math.max(1.5, 2.5 * s); ctx.stroke();
          ctx.fillStyle = PALETTE_2D.bumperBrass; ctx.beginPath(); ctx.arc(cx, cy, cr * 0.45, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = PALETTE_2D.post;
          ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.fill();
        }
      }
      for (const h of T.holes) {
        ctx.fillStyle = '#05040a'; ctx.beginPath(); ctx.arc(X(h.x), Y(h.y), h.r * s, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = h.vis === 'scoop' ? PALETTE_2D.scoopRim : PALETTE_2D.saucerRim; ctx.lineWidth = Math.max(1, 1.5 * s); ctx.stroke();
      }
      if (opts.debug) for (const t of T.triggers) { ctx.strokeStyle = t.layer ? '#fff' : '#2ec4b6'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(X(t.ax), Y(t.ay)); ctx.lineTo(X(t.bx), Y(t.by)); ctx.stroke(); ctx.setLineDash([]); }
      // plunger
      const p = G.w.plunger;
      ctx.fillStyle = PALETTE_2D.plunger; ctx.fillRect(X(p.x0), Y(p.y - p.pull), (p.x1 - p.x0) * s, 40 * s);
      // flippers (W3-S1-01): the bat the ball meets, tapered from its pivot to its tip, in its crimson rubber, the body inside it with a gold line,
      // as the 3D bats are (they were a capsule as wide at the tip as at the pivot, and wider than the bat)
      for (const f of interp.flippers) {
        const c = Math.cos(f.angle), sn = Math.sin(f.angle), b = Math.PI / 2 - Math.asin((f.r0 - f.r1) / f.len);
        const outline = (off) => {
          ctx.beginPath();
          for (let i = 0; i <= 26; i++) {
            const tip = i <= 8, a = tip ? -b + (2 * b * i) / 8 : b + ((2 * Math.PI - 2 * b) * (i - 9)) / 17, rr = (tip ? f.r1 : f.r0) + off, u = (tip ? f.len : 0) + rr * Math.cos(a), v = rr * Math.sin(a);
            const x = X(f.x + u * c - v * sn), y = Y(f.y + u * sn + v * c);
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.closePath();
        };
        outline(0); ctx.fillStyle = FLIPPER_2D.rubber; ctx.fill();
        outline(-FLIPPER_2D.inset); ctx.fillStyle = FLIPPER_2D.body; ctx.fill();
        outline(-FLIPPER_2D.inset - 1.6); ctx.strokeStyle = FLIPPER_2D.gold; ctx.lineWidth = Math.max(1, 0.9 * s); ctx.stroke();
      }
      // balls
      let rims = 0, ghosts = 0;
      for (const b of interp.balls) {
        const r = BALL_R * s * (1 + b.z / 400);
        if (opts.highlight) {   // the Ball highlight setting: a rim glow, and a short trail that grows with speed (none under reduced motion)
          rims++;
          const sp = Math.hypot(b.vx || 0, b.vy || 0), tk = opts.reduced ? 0 : Math.min(1, Math.max(0, (sp - 400) / 2600));
          for (let k = 4; k >= 1 && tk > 0; k--) { ghosts++; ctx.globalAlpha = 0.34 * tk * (1 - k / 4.6); ctx.fillStyle = '#dfe8ff'; ctx.beginPath(); ctx.arc(X(b.x - b.vx * 0.006 * k), Y(b.y - b.vy * 0.006 * k), r * (1.1 - k * 0.14), 0, Math.PI * 2); ctx.fill(); }
          ctx.globalAlpha = 0.55; ctx.strokeStyle = '#fff1d0'; ctx.lineWidth = r * 0.35; ctx.beginPath(); ctx.arc(X(b.x), Y(b.y), r * 1.3, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
        }
        const gg = ctx.createRadialGradient(X(b.x) - r * 0.35, Y(b.y) - r * 0.35, r * 0.1, X(b.x), Y(b.y), r);
        gg.addColorStop(0, '#ffffff'); gg.addColorStop(0.5, '#b9c2cc'); gg.addColorStop(1, '#5b6270');
        ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(X(b.x), Y(b.y), r, 0, Math.PI * 2); ctx.fill();
      }
      lastHl = { rims, ghosts, floorDark: opts.highlight ? FLOOR_DARK : 0 };
    },
  };
  return view;
}
