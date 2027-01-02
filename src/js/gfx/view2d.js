// 2D canvas renderer: the fallback when WebGL is missing or too slow (tier '2d'), and the `?debug=physics` overlay.
// Draws the same sim and lamp states as the 3D view, top-down.
import { K, BALL_R, LAYER } from '../sim/physics.js';
import { valleyCollectArmed, multiballRescueActive } from '../sim/rules.js';
import { chaseStates, chasePath, thermal, springHeat, rowWanted, rowLiveMask, rowOpenHintMask, ROW_HINT_TAG, VALLEY_COLLECT_RING, RESCUE_MARK, IDLE_ARROW } from '../sim/lamps.js';
import { allLabels, labelScale, NAME_TAG, nameTagLayout } from '../sim/labels.js';
import { shape, shapePath, paintLabels, paintPlayfield, paintInsert, DISPLAY_FONT } from './playfield.js';
import { kickerAt, KICKER, TOYS, ROW_CURB, TOWER_ROCK, vaporsAt, APRON, apronParts, drainDropZ, PLUNGER, plungerSpan, rampMouth, rampFloorStrip, wireTies, GATE, LIP, pathZ, gateOpen, CAP_EMBLEMS, CAP_COMPACT_PX, CAP_STYLE, drawCapEmblem, switchCenters, visualOrigin, arbitrateAccents } from './hardware.js';
import { CX, VAP, BATHHOUSES } from '../sim/table-spa-city.js';

export { shape, CAP_EMBLEMS };
// W1-S5-03 / CD-WF2-10: two short separated exterior corner glass catches + displaced shadow edge,
// wholly outside the swept playfield (arch r=254 around (264,830) and shooter inner wall x=514).
export const GLASS_CORNERS = {
  z: 42, shadowZ: 35.8, width: 2.2, shadowW: 2.6,
  ul: { segs: [[[12, 976], [34, 1030]], [[44, 1044], [68, 1064]]], off: [3.2, -3.2] },
  lr: { segs: [[[519.4, 24], [519.4, 84]], [[519.4, 102], [519.4, 136]]], off: [-2.0, -2.6] },
};
export function glassCornerLayers() {
  const GC = GLASS_CORNERS, sh = [], ba = [], hi = [];
  for (const c of [GC.ul, GC.lr]) for (const [a, b] of c.segs) {
    sh.push([[a[0] + c.off[0], a[1] + c.off[1]], [b[0] + c.off[0], b[1] + c.off[1]]]);
    ba.push([a, b]);
    hi.push([[a[0] + (b[0] - a[0]) * 0.22, a[1] + (b[1] - a[1]) * 0.22], [a[0] + (b[0] - a[0]) * 0.78, a[1] + (b[1] - a[1]) * 0.78]]);
  }
  return [[GC.shadowZ, GC.shadowW, 1.5, '#04030a7a', [0.016, 0.012, 0.039, 0.44], sh], [GC.z, GC.width, 1.1, '#e2eeff57', [0.886, 0.933, 1, 0.34], ba], [GC.z + 0.15, 0.9, 0.7, '#fffcf475', [1, 0.99, 0.96, 0.46], hi]];
}
// W1-S5-03 / W3-S2-04: shared impact duration/color lookup & cached nearest static metal rails for localized 2D/3D hardware spill
export function impactSpec(e, th) {
  const k = e.k, n = e.name || '';
  if (e.heldLight || e.coalesced || (e.still && k === 'flash' && /^bumper/.test(n))) return null;
  if (k === 'climax' || k === 'burst') return [0.26, n === 'boil' ? th.glow : n === 'wizard' ? '#d4a6ff' : n === 'extraBall' ? '#7dde7a' : '#ffd877', 1];
  if (k === 'kickback') return [0.3, '#7dde7a', 2];
  return k === 'flash' ? [n[0] === 'b' && n[1] === 'h' ? 0.25 : n[0] === 'b' ? 0.18 : 0.2, n.startsWith('bumper') ? th.glow : n === 'slingL' ? '#ff7a5c' : n === 'slingR' ? '#3fe0c5' : '#ffd877', 0] : null;
}
export function makeNearRails(T, lim = 3) {
  const ms = T.segs.filter((s) => s.vis !== 'none' && s.kind === K.WALL && s.group !== 'rail' && (s.mask & 7)).map((sg) => {
    const dx = sg.bx - sg.ax, dy = sg.by - sg.ay, len = Math.hypot(dx, dy) || 1;
    return { sg, dx, dy, len, ang: Math.atan2(dy, dx), z: sg.mask === 4 ? 46 : (sg.mask & 2) ? 26 : 14 };
  }), ca = new Map();
  return (x, y) => {
    const k = Math.round(x / 6) * 997 + Math.round(y / 6);
    let h = ca.get(k);
    if (!h) {
      const sc = [];
      for (const m of ms) {
        const s = m.sg, u = Math.max(0, Math.min(1, ((x - s.ax) * m.dx + (y - s.ay) * m.dy) / (m.len * m.len)));
        const mx = s.ax + m.dx * u, my = s.ay + m.dy * u, d = Math.hypot(x - mx, y - my);
        if (d < 98) {
          const half = Math.min(0.5, 18 / m.len), u0 = Math.max(0, u - half), u1 = Math.min(1, u + half);
          sc.push([d, { sg: s, mx, my, ax: s.ax + m.dx * u0, ay: s.ay + m.dy * u0, bx: s.ax + m.dx * u1, by: s.ay + m.dy * u1, len: m.len * (u1 - u0), ang: m.ang, z: m.z, d }]);
        }
      }
      sc.sort((a, b) => a[0] - b[0]);
      ca.set(k, h = sc.slice(0, lim).map((q) => q[1]));
    }
    return h;
  };
}
// W2-S2-02: cached flat ramp mouth taper, entry flap, amber lip, raised mouth bevels, height-tapered wire underside, drop collars & gate pivot
export function flatRampGeom(T) {
  const s = rampFloorStrip(T), mo = s.length ? rampMouth(T) : null;
  const rEL = s.length ? [[...s[0].L0, s[0].z0], ...s.map((q) => [...q.L1, q.z1])] : [];
  const rER = s.length ? [[...s[0].R0, s[0].z0], ...s.map((q) => [...q.R1, q.z1])] : [];
  const rPoly = [...rEL, ...rER.slice().reverse()], sh = (x, y, z) => [Math.min(516.5, x + z * 0.08), y - z * 0.075];
  const rShad = rPoly.map((p) => sh(...p));
  let n = 0;
  if (mo) for (const q of s) if (q.s0 < mo.taperLen - 0.5) n++;
  const rMouthL = n ? rEL.slice(0, n + 1) : [], rMouthR = n ? rER.slice(0, n + 1) : [];
  const rMouthShL = rMouthL.map(([x, y]) => [x - 3.2, y - 2.2]), rMouthShR = rMouthR.map(([x, y]) => [x + 3, y - 2]);
  let rFlap = null, rLip = null, rLipEdge = null;
  if (mo) {
    const [ax, ay] = mo.at, [dx, dy] = mo.dir, pt = (u, v) => [ax + dx * u + dy * v, ay + dy * u - dx * v];
    const hF = mo.width * 0.5 - 2, h0 = (mo.width + ((mo.endWidth - mo.width) * LIP.from) / mo.taperLen) * 0.5 - 3, h1 = mo.lipWidth * 0.5;
    rFlap = [pt(-14, -hF), pt(-14, hF), pt(LIP.from, hF), pt(LIP.from, -hF)];
    rLip = [pt(LIP.from, -h0), pt(LIP.from, h0), pt(LIP.to, h1), pt(LIP.to, -h1)];
    rLipEdge = [rLip[0], rLip[1]];
  }
  const wR0 = T.ramps.find((r) => r.layer === 4), wireSegs = [], rampUpSegs = [];
  for (const sg of T.segs) {
    if (sg.vis === 'none') continue;
    if (sg.mask === 4 && wR0) {
      const za = pathZ(wR0, sg.ax, sg.ay), zb = pathZ(wR0, sg.bx, sg.by);
      wireSegs.push({ sg, za, zb, sa: sh(sg.ax, sg.ay, za), sb: sh(sg.bx, sg.by, zb) });
    } else if (sg.mask === 2) rampUpSegs.push(sg);
  }
  const wDrop = ['wireL', 'wireR'].map((k) => T.spec.walls.find((w) => w.name === k)?.pts.at(-1)).filter(Boolean);
  const wTies = wireTies(T).map((r) => ({ a: r.a, b: r.b, sa: sh(...r.a), sb: sh(...r.b) }));
  const [ga, gb] = [GATE.a, GATE.b], gL = Math.hypot(gb[0] - ga[0], gb[1] - ga[1]) || 1, gAt = (u) => [ga[0] + (gb[0] - ga[0]) * u, ga[1] + (gb[1] - ga[1]) * u];
  return { mo, rPoly, rShad, rMouthL, rMouthR, rMouthShL, rMouthShR, rFlap, rLip, rLipEdge, wireSegs, rampUpSegs, wDrop, wTies, gate: { a: ga, b: gb, f0: gAt(GATE.from), f1: gAt(GATE.to), n: [(ga[1] - gb[1]) / gL, (gb[0] - ga[0]) / gL] } };
}
// W3-S3-03 / W3-S5-09: shared hardware.js plunger geometry (3 mm plate, 5 mm collar, 8 mm tip, 9-turn spring; simplifies coils only when phone-scale compression merges adjacent turns)
export function flatPlungerGeom(pl, visPull = 0, pxPerMm = 1) {
  const pull = Math.max(0, Math.min(pl.maxPull, visPull));
  const sp = plungerSpan(pl, pull), P = PLUNGER, PP = P.plate, PC = P.collar, PS = P.spring;
  const wirePx = Math.max(0.9, PS.wire * 2 * pxPerMm);
  const maxTurns = Math.max(3, Math.floor((sp.len * pxPerMm) / (wirePx * 2.1)));
  return {
    cx: (pl.x0 + pl.x1) / 2,
    plate: [PP.y, PP.y + PP.t],
    collar: [sp.from, sp.from + PC.len],
    rod: [sp.from, sp.to],
    spring: [sp.from, sp.to],
    tip: [sp.to, pl.y - pull],
    len: sp.len,
    squeeze: +sp.squeeze.toFixed(3),
    turns: Math.min(PS.turns, maxTurns),
  };
}

// W4-S3-02: shared non-linear impact curves (G07-P04) — rapid 25-35 ms snap-out to 90% peak (first 16% of duration),
// followed by a cubic decelerating hang-settle to 1.0; snapFade gives instant Frame-1 peak with smooth power decay.
export function snapOut(u) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < 0.16) { const s = u / 0.16; return 0.9 * (1 - (1 - s) * (1 - s)); }
  const r = (u - 0.16) / 0.84;
  return 0.9 + 0.1 * (1 - Math.pow(1 - r, 3));
}
export function snapFade(u) {
  if (u <= 0) return 1;
  if (u >= 1) return 0;
  return Math.pow(1 - u, 2.2);
}

// W6-S5-07: the Central Ave spinner's plate is a pendulum: a hit sets it turning, gravity pulls it back upright and the low-speed flutter is
// damped, so it always settles hanging straight. W4-S1-03: shared here so the flat table's spinner turns as the 3D one does (view3d re-exports it).
export const SPINNER_PENDULUM = { gravity: 48, damp: 2.2, flutterDamp: 4.5, settleAngle: 0.015, settleVel: 0.08 };
/** Advance a spinner `st` ({ angle, vel }, rad and rad/s) by `vdt` seconds of view time. */
export function spinnerStep(st, vdt) {
  if (!(vdt > 0) || (st.vel === 0 && st.angle === 0)) return st;
  const SP = SPINNER_PENDULUM, steps = Math.max(1, Math.ceil(vdt / 0.01)), h = vdt / steps;
  for (let i = 0; i < steps; i++) {
    const damp = SP.damp + (Math.abs(st.vel) < 6 ? SP.flutterDamp : 0);
    st.vel += (-SP.gravity * Math.sin(st.angle) - damp * st.vel) * h;
    st.angle += st.vel * h;
  }
  const rem = Math.atan2(Math.sin(st.angle), Math.cos(st.angle));
  if (Math.abs(st.vel) < SP.settleVel && Math.abs(rem) < SP.settleAngle) { st.vel = 0; st.angle = 0; }
  return st;
}
// W4-S1-03: the flat spinner: its plate (mm) seen from above, edge-on while it hangs, its depth growing with |sin| of its turn
export const SPINNER_2D = { plate: 14, color: '#c9ced6', edge: '#c9a050' };
// W4-S4-12 / W6-S5-07: shared plunger visual animation constants & 90 ms damped cancel return curve (re-exported by view3d.js)
export const PLUNGER_ANIM = { autoDur: 0.18, reboundDur: 0.12, reboundAmp: 6.5, cancelDur: 0.09 };
/** Damped 90 ms visual return pull (mm) `age` s after cancelling a plunger held at `from` mm (0 under reduced motion). */
export function plungerCancelPull(from, age, reduced = false) {
  if (reduced || !(from > 0) || !(age >= 0) || age >= PLUNGER_ANIM.cancelDur) return 0;
  const u = age / PLUNGER_ANIM.cancelDur;
  return from * (1 - u) * (1 - u);
}
// W6-S5-07 / W4-S1-04: shared saucer capture ease-in, drop, kickPrep rattle, and 70 ms launch pop constants (re-exported by view3d.js)
export const SAUCER_ANIM = { easeDur: 0.085, drop: 5.5, rattle: 1.1, popDur: 0.07, popZ: 3.5 };
/** W4-S1-04: match the newest live kickPrep cue strictly to a non-drained ball currently held in `holeName`, omitting preps < 60 ms. */
export function activeKickPrep(G, fx, holeName, ageFn) {
  if (!G || !G.w || !fx || !fx.length) return null;
  const held = G.w.balls.filter((b) => b.held && !b.held.drained && G.T.swName[b.held.sw] === holeName);
  if (!held.length) return null;
  for (let i = fx.length - 1; i >= 0; i--) {
    const e = fx[i];
    if (e.k !== 'kickPrep' || e.sw !== holeName) continue;
    const dur = e.dur ?? 0.16;
    if (dur < 0.06) continue;
    if (e.ball != null && !held.some((b) => b.id === e.ball)) continue;
    const age = ageFn(e);
    if (age >= 0 && age < dur) return e;
  }
  return null;
}
// W4-S2-05: age-anchored directional canvas shake offset [dx, dy] in table mm (screen X right, screen Y down) matching view3d.js recoil signs; [0, 0] under reduced motion.
export function shakeOffset2D(fx, t, reduced = false) {
  if (reduced || !fx || !fx.length) return [0, 0];
  let dx = 0, dy = 0, sh = null, kb = null, bp = null, cl = null;
  for (let i = fx.length - 1; i >= 0; i--) {
    const e = fx[i], age = t - e.t;
    if (age < 0) continue;
    if (!sh && ((e.k === 'shake' && age < 0.25) || (e.k === 'tilt' && age < 0.34))) sh = e;
    if (!kb && e.k === 'kickback' && age < 0.16) kb = e;
    if (!bp && !e.still && !e.heldLight && e.k === 'flash' && /^bumper/.test(e.name || '') && age < 0.08) bp = e;
    if (!cl && e.k === 'climax' && age < 0.18) cl = e;
  }
  if (bp) dy -= 1.0 * (1 - (t - bp.t) / 0.08);
  if (kb) { const u = 1 - (t - kb.t) / 0.16, k = u * u; dx += (kb.side === 'L' ? -1.4 : 1.4) * k; dy -= 2.0 * k; }
  if (cl) dy -= 1.6 * snapFade((t - cl.t) / 0.18);
  if (sh) {
    const dur = sh.k === 'tilt' ? 0.34 : 0.25, age = Math.max(0, t - sh.t), u = 1 - age / dur, env = u * u;
    if (sh.k === 'tilt') {
      dx += Math.cos(age * 52) * 5.0 * env;
      dy += Math.cos(age * 39 + 0.5) * 4.0 * env;
    } else {
      const recoil = Math.cos(age * 36) * env, d = sh.dir;
      if (d === 'nudgeL' || d === 'left') dx -= 4.5 * recoil;
      else if (d === 'nudgeR' || d === 'right') dx += 4.5 * recoil;
      else dy -= 4.5 * recoil;
    }
  }
  return [dx, dy];
}

// W3-S1-05: a ball's rim glow on the flat table, as bright on every ball (view3d HIGHLIGHT.rim)
export const RIM_2D = 0.55;

// W1-S3-11: rank the steel at its drawn position. The serve pocket ends well
// before the shooter exit. A captive companion still counts for multiball.
export function exposedReturn(balls, exit) {
  if (balls.length < 2) return null;
  let best = null;
  for (const b of balls) {
    if (b.held || b.layer !== LAYER.FIELD || b.z > 0 || drainDropZ(b.x, b.y)) continue;
    if (b.x >= exit.ax && b.x <= exit.bx && b.y < exit.ay) continue;
    if (!best || b.y < best.y || (b.y === best.y && b.id < best.id)) best = b;
  }
  return best;
}

// Leave the contact edges open. Draw below every ball, including at crossings.
export function returnArcs(ctx, x, y, r) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let a = 0; a <= Math.PI; a += Math.PI) {
    ctx.moveTo(x + Math.cos(a - 0.67) * r * 1.72, y + Math.sin(a - 0.67) * r * 1.72);
    ctx.arc(x, y, r * 1.72, a - 0.67, a + 0.67);
  }
  ctx.lineWidth = r * 0.72; ctx.strokeStyle = '#100e1c'; ctx.stroke();
  ctx.lineWidth = r * 0.32; ctx.strokeStyle = '#fff1d0'; ctx.stroke();
  ctx.restore();
}
// W6-S4-01: behind each Row house a mode or Grand Soak wants (lamps.js rowWanted), and only then, a steady dark rest pad and a thin warm-gold
// under-ring, so a wanted house stands apart from the houses it does not want at every phase of its blink (Tier 2, a secondary state; CD-WF2-07).
// The pad is view3d.js MODE_ART.rest's recipe (the cabinet's near-black `dark` at `alpha` in the middle, 0.7 of that at 0.55 of the way out,
// nothing at the edge), `pad` insert sizes out along the insert and across it; the ring lies `ring` mm (inner, outer) outside the insert's edge.
// The 3D table (view3d.js) and this flat one draw the same. The painted Row band is not touched (CD-WF6-13).
export const ROW_PAD = { dark: '#08060e', alpha: 0.6, pad: [1.7, 1.2], ring: [1.0, 2.2], gold: '#e3b558', ringOpacity: 0.92, lit: [0.65, 0.35] };   // lit: the flat table's opacity of a wanted insert, lit[0] + lit[1] x its level
const RIM_LIT = 0.55;   // S2-10: a lamp at this brightness or more counts as lit for the white rim
// W6-S4-04: how strongly a lamp's colour is laid over its plastic on the flat table: its level `v`, and never under the 3D table's LDR mapping
// (view3d.js LIGHTING_SPEC.lamp.ldr, `ldr`: floor + v x (top - floor)), so an idle shot arrow (lamps.js IDLE_ARROW, 0.12) is drawn at 0.18 as the Low
// tier draws it; an unlit insert (v = 0) is its plastic alone. view3d.js is not imported here (it brings three.js); a test holds the two equal.
export const LAMP_2D = { ldr: [0.08, 0.95] };
// W6-S4-04: an unlit insert's plastic on the flat table. paintPlayfield gives every insert its colour at 0.28 (`base`), which the 3D table lights and
// a flat, unlit picture does not: against the night-graded painting an unlit insert was 1.0 to 1.4:1 against the floor 6 mm round it, so a player
// could not see what the table can light. Once, when the floor is painted, each insert's plastic is set from what lies `ring` mm round it (the floor
// and the lettering over it): kept at `base` where it already stands `want`:1 or more apart, else made darker (down to `dark`) on a light floor or
// lighter (up to `light`; `row` for the Row, so a wanted house keeps its 3:1 over the others, W6-S4-01) on a dark one, the least change that gets
// there; `want` is above the 1.5:1 asked for, for what each frame draws over the floor (walls, rails, the toys' marks). A shot arrow, never
// unlit, is set for its idle floor and for 0.2 (a slow blink's low); every other insert for unlit. Its light rim stays. Nothing of this is drawn per frame.
export const PLASTIC_2D = { base: 0.28, dark: 0.06, light: 0.62, row: 0.42, ring: 6, want: 1.75, rim: 'rgba(255,240,210,0.55)' };
const lin8 = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lumHex = (hex, f) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * lin8(((n >> 16) & 255) * f) + 0.7152 * lin8(((n >> 8) & 255) * f) + 0.0722 * lin8((n & 255) * f); };
const ratio2D = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const LIN8 = Float64Array.from({ length: 256 }, (_, i) => lin8(i));
/** Post-wave-6 H1: the relative luminance of a pixel whose floor is `b` ([r, g, b], 0-255) with colour `col` laid over it at strength `a` (its
 * alpha times its shape's coverage there) and the layer `ov` (RGBA, or null: what the frame draws over the lamps, the lettering and the
 * hardware at rest; its pixel at byte `qo`) over that, both source-over and rounded to 8 bits as the canvas stores them: what a frame draws
 * there, worked out instead of drawn and read back. */
export function compositeRGB(b, ov, qo, col, a) {
  const oa = ov ? ov[qo + 3] / 255 : 0;
  let sum = 0;
  for (let c = 0; c < 3; c++) {
    let v = a > 0 ? Math.round(col[c] * a + b[c] * (1 - a)) : b[c];
    if (oa) v = Math.round(ov[qo + c] * oa + v * (1 - oa));
    sum += (c === 0 ? 0.2126 : c === 1 ? 0.7152 : 0.0722) * LIN8[v];
  }
  return sum;
}
/** The plastic shade for an insert of colour `hex` whose surround is `ring` (relative luminance), PLASTIC_2D's rule; `top` its lightest. `alphas`:
 * the strengths its colour is laid over the plastic at in its dimmest states (0, unlit; a shot arrow is never under IDLE_ARROW, so it has no 0):
 * the plastic is set so each of them stands `want`:1 apart, or, where no shade can, as far apart as it can. */
export function plasticShade(hex, ring, top = PLASTIC_2D.light, alphas = [0]) {
  const P = PLASTIC_2D, worst = (f) => Math.min(...alphas.map((a) => ratio2D(lumHex(hex, f * (1 - a) + a), ring)));
  if (worst(P.base) >= P.want) return P.base;
  let best = P.base, bestR = worst(P.base);
  for (let i = 1; i <= 40; i++) for (const f of [P.base - ((P.base - P.dark) * i) / 40, P.base + ((top - P.base) * i) / 40]) {
    const r = worst(f);
    if (r >= P.want) return f;   // the nearest to the 3D floor's 0.28 that gets there
    if (r > bestR) { best = f; bestR = r; }
  }
  return best;
}
/** W3-S2-06: coarse tint candidates walking from `from` in direction `first` then opposite, always including exact `lo` and `hi` endpoints. */
export function plasticCandidates(from, lo, hi, step = 0.04, first = -1, includeFrom = false) {
  const out = [], seen = new Set(), add = (v) => { const x = Math.round(Math.max(lo, Math.min(hi, v)) * 1e4) / 1e4; if (!seen.has(x)) { seen.add(x); out.push(x); } };
  for (const [dir, inc] of [[first, includeFrom], [-first, false]]) {
    if (inc) add(from);
    for (let g = from + dir * step; dir < 0 ? g > lo + 1e-9 : g < hi - 1e-9; g += dir * step) add(g);
    add(dir < 0 ? lo : hi);
  }
  return out;
}
/** W3-S2-06: local interval refinement around the best coarse candidate within `[lo, hi]`. */
export function plasticRefine(center, lo, hi, span = 0.04, step = 0.01) {
  const out = [], a = Math.max(lo, center - span), b = Math.min(hi, center + span);
  for (let v = a; v <= b + 1e-9; v += step) { const x = Math.round(Math.min(hi, v) * 1e4) / 1e4; if (Math.abs(x - center) > 1e-6) out.push(x); }
  return out;
}
export const lampAlpha2D = (v) => (v > 0 ? Math.min(1, Math.max(v, LAMP_2D.ldr[0] + v * (LAMP_2D.ldr[1] - LAMP_2D.ldr[0]))) : 0);
// W6-S4-04 (wave-6 follow-up): a lit insert's colour laid at strength `a` over a plastic set apart from its surround passes, as `a` rises, through
// a range where its middle reads as light as the floor round it (a slow blink's 0.2 low, a lamp held at 0.5 or 0.6 on a light floor: 1.2 to
// 1.4:1). `zone` is [lo, hi] for one insert: the strengths either side of that range that stand PLASTIC_2D.want:1 apart (lo 0 when only unlit
// does, hi over 1 when even full strength does not), measured when the floor or its lettering is painted, or null. A strength between them is
// drawn at hi, brighter than the floor round it, so a lit lamp is never drawn dimmer than its level; only where no strength up to full reaches
// want:1 is it drawn at lo, dimmer than its surround. Every lit level of every insert then stands want:1 from its surround. A slow blink whose low
// falls in the range blinks between hi and its top (on a light floor, 0.8 and 1 rather than 0.25 and 1): narrower, and told by its light.
export function litAlpha2D(a, zone) {
  if (!zone || !(a > 0) || a <= zone[0] || a >= zone[1]) return a;
  return zone[1] <= 1 ? zone[1] : zone[0] > 0.02 ? zone[0] : a;
}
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
// W3-S1-03: the flat table marks where the 3D table's landmarks stand, seen from above and kept compact: each bathhouse as its own roof (the hook
// CD-WF3-02 keeps on its model: coping, hip, mansard, end pavilions, dome, towers, the Buckstaff's dark deck and brass attic), the Arlington's
// block under its twin tower caps, the Vapors' stone wedge with its canopy and neon, the Mountain Tower's rock, deck and beacon (the spinner turns
// there since W4-S1-03). No lettering (the name plates wait on the art workstation, CD-WF0-11). Each is a few paths drawn with the frame, over
// the walls as the 3D toys stand over their rails, not a canvas of its own (CD-WF3-03). Sizes are the models' (toys.py, mm) at the scale the 3D table places them;
// the colours are theirs under the painting's night grade, so none is brighter than the ball (W2-S1-05).
export const LANDMARKS_2D = {
  edge: 'rgba(10,8,18,0.72)', shadow: 'rgba(4,3,10,0.42)', drop: 1.3,
  row: {
    scale: 0.9,   // the Row's houses are placed at 900 (view3d), their models in mm at 1000
    houses: {
      Superior: { hw: 10.9, d: 13.1, roof: '#645b66', hook: 'coping', trim: '#375349' },
      Hale: { hw: 10.4, d: 15.0, roof: '#772c23', hook: 'hip', trim: '#4f1d17' },
      Maurice: { hw: 10.8, d: 14.8, roof: '#375349', hook: 'mansard', trim: '#645b66' },
      Fordyce: { hw: 10.8, d: 15.4, roof: '#645b66', hook: 'pavilions', trim: '#772c23', glass: '#986b2e' },
      Quapaw: { hw: 11.1, d: 15.3, roof: '#9a8ea6', hook: 'dome', trim: '#2c6f80', glass: '#814c29' },
      Ozark: { hw: 11.3, d: 15.0, roof: '#9a8ea6', hook: 'towers', trim: '#772c23' },
      Buckstaff: { hw: 10.8, d: 14.0, roof: '#343444', hook: 'attic', trim: '#988995', glass: '#8d6b32' },
      Lamar: { hw: 10.6, d: 13.0, roof: '#645b66', hook: 'coping', trim: '#772c23' },
    },
  },
  arlington: { x: CX, y: 766, hw: 29, d: 20, wall: '#a38d7d', cap: '#772c23', ridge: '#4f1d17', towers: [-10.5, 10.5], tw: 6.3 },
  vapors: { hw: 24.75, d: 18.4, stone: '#98878d', canopy: '#9a8ea6', neon: ['#2d94a6', '#b34a4e'] },
  tower: { rock: ['#61555a', '#6b6058', '#374629'], deck: 15, floor: '#4d4c60', rim: '#9890ab', beacon: '#986e33', post: 1.2 },
};
/** The flat table's landmark marks, made once for a table: [{ name, kind, at: [x, y], u: across, n: back (unit vectors), hw, d, pts: its footprint }] (table mm). */
export function landmarks2D(T) {
  const L = LANDMARKS_2D, out = [];
  // a footprint: `hw` either side of (ox, oy) along u, and `d` back along n
  const quad = (ox, oy, u, n, hw, d) => [[ox - u[0] * hw, oy - u[1] * hw], [ox + u[0] * hw, oy + u[1] * hw], [ox + u[0] * hw + n[0] * d, oy + u[1] * hw + n[1] * d], [ox - u[0] * hw + n[0] * d, oy - u[1] * hw + n[1] * d]];
  const add = (name, kind, ox, oy, u, n, hw, d, style) => out.push({ name, kind, at: [ox, oy], u, n, hw, d, pts: quad(ox, oy, u, n, hw, d), style });
  for (const sg of T.segs) {
    if (sg.kind !== K.TARGET || !/^bh/.test(sg.name || '')) continue;
    const h = L.row.houses[sg.name.slice(2)]; if (!h) continue;
    let nx = sg.nx, ny = sg.ny; if (ny < 0) { nx = -nx; ny = -ny; }   // back: up the table, where view3d stands the house on the Row's curb
    const len = Math.hypot(sg.bx - sg.ax, sg.by - sg.ay), k = L.row.scale;
    add(sg.name, h.hook, (sg.ax + sg.bx) / 2 + nx * ROW_CURB.house, (sg.ay + sg.by) / 2 + ny * ROW_CURB.house, [(sg.bx - sg.ax) / len, (sg.by - sg.ay) / len], [nx, ny], h.hw * k, h.d * k, h);
  }
  const A = L.arlington;
  add('arlington', 'arlington', A.x, A.y, [1, 0], [0, 1], A.hw, A.d, A);
  const v = vaporsAt(CX, VAP), V = L.vapors;   // its front looks at (fx, fy): its width runs across that, its depth away from it
  add('vapors', 'vapors', v.x, v.y, [-v.fy, v.fx], [-v.fx, -v.fy], V.hw, V.d, V);
  const W = L.tower, tw = { name: 'tower', kind: 'tower', at: [TOYS.tower.x, TOYS.tower.y], style: W, rock: TOWER_ROCK.tiers.map((q) => q.pts) };
  tw.pts = Array.from({ length: 8 }, (_, i) => { const a = Math.PI / 8 + (i * Math.PI) / 4; return [TOYS.tower.x + W.deck * Math.cos(a), TOYS.tower.y + W.deck * Math.sin(a)]; });
  out.push(tw);
  return out;
}
// W3-S3-02: compact projection of live hotel locks, open-lane availability, Arlington release, tower steps 0-3 (3/3 crown), and house eaves
export const LANDMARK_PULSE_HZ = 1.4;
export function landmarkState2D(G, lampOn = {}, t = 0, reduced = false) {
  const live = !!(G && G.scene === 'game'), f = (live && G.f) || {};
  const arlington = !!(live && G.mb && G.mb.kind === 'arlington' && !G.mb.cooldown);
  const locks = live ? (arlington ? 3 : Math.max(0, Math.min(2, f.locks || 0))) : 0;
  const locksLit = live && !G.mb ? (f.locksLit != null ? Math.max(0, Math.min(3 - locks, f.locksLit)) : (f.lockLit ? 1 : 0)) : 0;
  const lockAvail = !!(live && !G.mb && locksLit > 0);
  const towerLevel = live ? Math.max(0, Math.min(3, f.towerLevel || 0)) : 0;
  const houses = {};
  for (const h of BATHHOUSES) houses['bh' + h] = live ? Math.max(0, Math.min(1, lampOn['bh' + h] || 0)) : 0;
  const pulse = !live || reduced ? 1 : 0.72 + 0.28 * Math.sin(t * 2 * Math.PI * LANDMARK_PULSE_HZ);
  return { locks, locksLit, lockAvail, arlington, bays: [arlington || locks >= 1, arlington || locks >= 2, arlington], towerLevel, towerCrown: towerLevel >= 3, houses, pulse, hz: LANDMARK_PULSE_HZ };
}

// W3-S1-01: a flat flipper is the 3D one seen from above: its crimson rubber (toys.py flipper_rubber), the cream body `inset` mm inside it, a gold line
export const FLIPPER_2D = { rubber: '#c8202a', body: '#f4f1ea', gold: '#c9a050', inset: 1.7 };

export function createView2D(canvas, T, lamps) {
  let ctx = canvas.getContext('2d');   // the shown canvas's (W6-S6-03: drawOver lends it to the band canvas while it draws)
  let W = 0, H = 0, s = 1, ox = 0, oy = 0, dpr = 1;
  // The playfield painting the 3D table wears, drawn under the flat parts so the light tier is the same place (S4-09). It is
  // painted once into a canvas at the current size, with the 3D table's night grade, and that canvas is what each frame draws.
  let paint = null, paintImg = null, paintFor = '', plastic = {}, plasticBack = {}, litZone = {}, zc = null, zg = null, paintGen = 0, labelsGen = 0;   // paintGen: counts each painting of the floor or the lettering
  const labelList = allLabels(lamps);
  const rowLamp = BATHHOUSES.map((h) => lamps.find((l) => l.name === 'bh' + h));   // W6-S4-01: the Row's inserts, in Row order
  const padRgba = (a) => { const c = [1, 3, 5].map((i) => parseInt(ROW_PAD.dark.slice(i, i + 2), 16)); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; };
  let padsDrawn = [];
  // W6-S4-03: the live houses' name tags, as the 3D table draws them (labels.js NAME_TAG): the flash's plaque, the type NAME_TAG.px CSS pixels tall,
  // laid out again only when the live houses or the size change; drawn under the balls, and only while a house is live. W6-S4-01: in their banks'
  // bands (labels.js TAG_BANDS), the plaque NAME_TAG.k type sizes tall (TAG_H px at the 84 px type, as view3d.js paints it), the type at q.px
  const tags2d = { key: '', layouts: 0, list: [] }, TAG_K = NAME_TAG.k, TAG_H = Math.round(NAME_TAG.k * 84);
  let tagsShown = [], tagsLiveMask = 0, tagsHintMask = 0, fontRev = 0;
  const drawTags = (mask, X, Y, isHint = false) => {
    const fpx = NAME_TAG.px * dpr, key = mask + ':' + s + ':' + dpr + ':' + W + 'x' + H + ':' + fontRev + ':' + (isHint ? 1 : 0);
    ctx.save();
    ctx.font = `700 ${fpx}px ${DISPLAY_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (key !== tags2d.key) {
      tags2d.key = key; tags2d.layouts++;
      tags2d.list = nameTagLayout(mask, (i) => [(ctx.measureText(BATHHOUSES[i].toUpperCase()).width + ((2 * Math.round(NAME_TAG.pad * 84) + 12) * fpx) / 84) / s, (fpx * TAG_K) / s]);
    }
    const st = isHint ? ROW_HINT_TAG : null;
    for (const q of tags2d.list) {
      if (q.dock === 'strip') continue;
      const w = q.w * s, h = q.h * s, x = X(q.x) - w / 2, y = Y(q.y) - h / 2, m = (h * 6) / TAG_H;
      ctx.fillStyle = st ? st.fill : 'rgba(10,8,18,0.86)'; ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x + m, y + m, w - 2 * m, h - 2 * m, (h * 26) / 128); else ctx.rect(x + m, y + m, w - 2 * m, h - 2 * m);
      ctx.fill(); ctx.lineWidth = st ? (h * st.line) / TAG_H : m; ctx.strokeStyle = st ? st.border : '#d4af37'; ctx.stroke();
      ctx.font = `700 ${q.px * dpr}px ${DISPLAY_FONT}`;
      ctx.fillStyle = st ? st.text : '#fff3cf'; ctx.fillText(BATHHOUSES[q.i].toUpperCase(), X(q.x), y + (h * (TAG_H / 2 + 4)) / TAG_H);
    }
    ctx.restore();
  };
  let labels = null, labelsFor = '', floorGrad = null;
  const bumpFontRev2d = () => { labelsFor = ''; fontRev++; };
  if (typeof document !== 'undefined' && document.fonts) {
    if (document.fonts.ready) document.fonts.ready.then(bumpFontRev2d, () => {});   // W5-S2-02 / W3-S5-01: repaint labels & re-measure tags once Rokkitt is in
    if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', bumpFontRev2d);
  }
  let lastHl = { rims: 0, ghosts: 0, floorDark: 0, rimColors: [], rimOpacity: [], trailPts: [] };
  const shooterExit = T.triggers.find(q => q.name === 'shooterLane');
  const emptyVfx = () => ({ active: 0, rings: 0, lastAt: null, spin: { angle: 0, vel: 0 }, plungerVisPull: 0, shake: [0, 0], bumperPulse: [0, 0, 0], slingKick: [0, 0], targetHits: [], kickback: [0, 0] });
  let lastVfx = emptyVfx();
  const spin2d = { angle: 0, vel: 0 }, spinTrig = T.triggers.find((q) => q.name === 'spinner');   // W4-S1-03
  let lastPlungerVis = 0;   // W4-S4-12
  const marks = landmarks2D(T);   // W3-S1-03
  let marksDrawn = 0, lastMarkSt = landmarkState2D(null);
  let lastT2d = null;
  // W4-S3-03: 6-sample per-ball world-position ring buffer (cleared on spawn, saucer capture, or teleport)
  const TRAIL_GHOSTS = 6, TRAIL_RING = TRAIL_GHOSTS + 1;
  const trails2d = new Map();
  const saucer2d = new Map();
  // W4-S3-02: precomputed exact impact coordinates for 2D hit rings and flashes (zero per-frame allocations)
  const bumpers2d = T.circles.filter((c) => c.kind === K.BUMPER);
  const kickers2d = kickerAt(T);
  const holeByName = Object.fromEntries(T.holes.map((h) => [h.name, h]));
  const vapHole = holeByName.vapors || null;
  const emptyHolePrep = () => Object.fromEntries(T.holes.map((h) => [h.name, { active: false, ball: null, u: 0, steady: false, angle: h.kickAngle, lipX: +(h.x + Math.cos(h.kickAngle) * (h.r + 9.5)).toFixed(2), lipY: +(h.y + Math.sin(h.kickAngle) * (h.r + 9.5)).toFixed(2) }]));
  let holePrep2d = emptyHolePrep(), holeGlow2d = Object.fromEntries(T.holes.map((h) => [h.name, 0]));
  let collectDrawn = false;
  const rescueLamps = ['arrowLock', 'arrowVapors'].map((n) => lamps.find((l) => l.name === n)).filter(Boolean);
  let rescueDrawn = false;
  const targetMid = {};
  const slingSegByName = {}, segSlingSide = new Map();
  for (let i = 0; i < T.segs.length; i++) {
    const sg = T.segs[i];
    if (sg.kind === K.TARGET && sg.name) targetMid[sg.name] = { x: (sg.ax + sg.bx) / 2, y: (sg.ay + sg.by) / 2, seg: sg };
    if (sg.kind === K.SLING && sg.sw >= 0) {
      const nm = T.swName[sg.sw];
      if (nm === 'slingL' || nm === 'slingR') {
        slingSegByName[nm] = { seg: sg, mx: (sg.ax + sg.bx) / 2, my: (sg.ay + sg.by) / 2, nx: sg.nx, ny: sg.ny, side: nm === 'slingL' ? 'L' : 'R' };
        segSlingSide.set(i, nm === 'slingL' ? 'L' : 'R');
      }
    }
  }
  const swAt = switchCenters(T);
  const posOpts = { kickers: kickers2d };
  const effectPos = (e) => visualOrigin(e, swAt, posOpts);
  const lastFx2d = (fx, fn) => { for (let i = fx.length - 1; i >= 0; i--) if (fn(fx[i])) return fx[i]; return null; };
  // W3-S1-03 / W3-S3-02: the landmarks' marks (LANDMARKS_2D) with live hotel, summit and house eave progression
  const drawMarks = (X, Y, ms) => {
    const L = LANDMARKS_2D, w = (mm) => Math.max(1, mm * s);
    const path = (pts, dx = 0, dy = 0) => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0] + dx), Y(p[1] + dy)) : ctx.moveTo(X(p[0] + dx), Y(p[1] + dy)))); ctx.closePath(); };
    const fill = (pts, c) => { path(pts); ctx.fillStyle = c; ctx.fill(); };
    const at = (m, a, b) => [m.at[0] + m.u[0] * a + m.n[0] * b, m.at[1] + m.u[1] * a + m.n[1] * b];   // `a` across and `b` back from its front's middle
    const box = (m, a0, a1, b0, b1) => [at(m, a0, b0), at(m, a1, b0), at(m, a1, b1), at(m, a0, b1)];
    const rect = (x0, y0, x1, y1, c) => fill([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], c);
    const line = (p, q, c, mm) => { ctx.strokeStyle = c; ctx.lineWidth = w(mm); ctx.beginPath(); ctx.moveTo(X(p[0]), Y(p[1])); ctx.lineTo(X(q[0]), Y(q[1])); ctx.stroke(); };
    const dot = (p, r, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), w(r), 0, Math.PI * 2); ctx.fill(); };
    const lv = ms ? ms.towerLevel : 0, arlOn = !!(ms && ms.arlington), lkAv = !!(ms && ms.lockAvail), pl = ms ? ms.pulse : 1;
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = L.shadow;   // each stands on the floor: a soft drop toward the player and the right
    for (const m of marks) { path(m.kind === 'tower' ? m.rock[0] : m.pts, L.drop, -L.drop); ctx.fill(); }
    for (const m of marks) {
      const st = m.style, hw = m.hw, d = m.d;
      if (m.kind === 'tower') {
        m.rock.forEach((r, i) => fill(r, st.rock[i]));
        path(m.pts, L.drop, -L.drop); ctx.fillStyle = L.shadow; ctx.fill();
        fill(m.pts, st.rim);
        const inner = m.pts.map(([x, y]) => [m.at[0] + (x - m.at[0]) * 0.8, m.at[1] + (y - m.at[1]) * 0.8]);
        fill(inner, st.floor);
        // W3-S3-02: up to 3 short stepped mast tiers strictly inside the summit base; crown cap reserved strictly for 3/3
        const [tx0, ty0] = m.at;
        if (lv >= 1) { rect(tx0 - 7.3, ty0 - 8.2, tx0 + 7.3, ty0 - 3.3, '#0b0a12'); rect(tx0 - 6.5, ty0 - 7.5, tx0 + 6.5, ty0 - 4.0, '#e2bf66'); }
        if (lv >= 2) { rect(tx0 - 5.7, ty0 - 3.1, tx0 + 5.7, ty0 + 1.4, '#0b0a12'); rect(tx0 - 4.9, ty0 - 2.4, tx0 + 4.9, ty0 + 0.7, '#f2d27a'); }
        if (lv >= 3) {
          rect(tx0 - 4.1, ty0 + 1.5, tx0 + 4.1, ty0 + 5.2, '#0b0a12'); rect(tx0 - 3.3, ty0 + 2.1, tx0 + 3.3, ty0 + 4.6, '#ffe699');
          // Distinct 3/3 summit crown cap + subtle warm aura (steady in reduced motion)
          const cg = ctx.createRadialGradient(X(tx0), Y(ty0 + 6.5), 0, X(tx0), Y(ty0 + 6.5), w(13));
          cg.addColorStop(0, `rgba(255,224,120,${(0.42 * pl).toFixed(3)})`); cg.addColorStop(1, 'rgba(255,224,120,0)');
          ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(X(tx0), Y(ty0 + 6.5), w(13), 0, Math.PI * 2); ctx.fill();
          const cy = ty0 + 7.6;
          dot([tx0, cy], 4.5, '#0b0a12');
          fill([[tx0 - 4.0, cy - 1.5], [tx0 - 3.4, cy + 2.1], [tx0 - 1.3, cy + 0.4], [tx0, cy + 3.6], [tx0 + 1.3, cy + 0.4], [tx0 + 3.4, cy + 2.1], [tx0 + 4.0, cy - 1.5]], '#fff7d6');
        } else if (lv === 0) {
          dot(m.at, 2.5, st.beacon);
        }
      } else if (m.kind === 'arlington') {
        fill(m.pts, st.wall);
        if (arlOn) {
          // Arlington multiball roof parapet glow (never covers dark front entrance)
          ctx.save(); ctx.globalAlpha = 0.72 * pl;
          fill(box(m, -27.5, 27.5, 17.6, 19.6), '#ffe088');
          ctx.restore();
        }
        // Paired twin tower caps with two sunlit/shaded pyramid facets
        for (const tx of [-11.5, 11.5]) {
          const cap = box(m, tx - 5.5, tx + 5.5, 7.2, 18.2), ctr = at(m, tx, 12.7);
          fill(cap, st.cap);
          fill([cap[0], cap[1], ctr], '#561e17');
          fill([cap[1], cap[2], ctr], '#561e17');
          line(cap[0], cap[2], st.ridge, 0.6); line(cap[1], cap[3], st.ridge, 0.6);
        }
        // Recessed dark hotel entrance facing the lock lane (never hidden or flooded white)
        const ent = box(m, -5.0, 5.0, 0, 6.8);
        fill(ent, '#08060e');
        line(ent[3], ent[2], '#3a2c24', 0.9);
        // Three steady rectangular window bays for held locks (distinct shape from open-lane chevrons/lanterns)
        const bays = ms ? ms.bays : [false, false, false];
        const bayRects = [[-26.0, -18.5, 6.5, 14.0], [-4.0, 4.0, 9.5, 16.5], [18.5, 26.0, 6.5, 14.0]];
        for (let bi = 0; bi < 3; bi++) {
          const [a0, a1, b0, b1] = bayRects[bi], on = bays[bi];
          ctx.save();
          if (on && arlOn) ctx.globalAlpha = 0.8 + 0.2 * pl;
          fill(box(m, a0, a1, b0, b1), '#0b0a12');
          fill(box(m, a0 + 0.8, a1 - 0.8, b0 + 0.8, b1 - 0.8), on ? (arlOn ? '#fff2bc' : '#ffd877') : '#1c1828');
          if (on) line(at(m, (a0 + a1) / 2, b0 + 0.9), at(m, (a0 + a1) / 2, b1 - 0.9), '#5a3d14', 0.45);
          ctx.restore();
        }
        // Distinct triangular/chevron open-lane guide markers flanking the entrance only while a lock is available
        if (lkAv) {
          fill([at(m, -9.2, 1.0), at(m, -5.4, 3.4), at(m, -9.2, 5.8)], '#0b0a12');
          fill([at(m, -8.5, 1.8), at(m, -6.1, 3.4), at(m, -8.5, 5.0)], '#ffe694');
          fill([at(m, 9.2, 1.0), at(m, 5.4, 3.4), at(m, 9.2, 5.8)], '#0b0a12');
          fill([at(m, 8.5, 1.8), at(m, 6.1, 3.4), at(m, 8.5, 5.0)], '#ffe694');
        }
      } else if (m.kind === 'vapors') {
        fill(m.pts, st.stone);
        fill(box(m, -hw * 0.55, hw * 0.55, 0, 3.5), st.canopy);
        line(at(m, -hw * 0.42, d * 0.5), at(m, hw * 0.42, d * 0.5), st.neon[0], 1.3);
        line(at(m, -hw * 0.3, d * 0.68), at(m, hw * 0.3, d * 0.68), st.neon[1], 1.1);
      } else {   // a bathhouse, by its roof's hook (CD-WF3-02)
        const k = m.kind;
        fill(m.pts, k === 'attic' || k === 'coping' ? st.trim : st.roof);
        if (k === 'coping') fill(box(m, -hw + 1.3, hw - 1.3, 1.3, d - 1.3), st.roof);
        else if (k === 'attic') {
          fill(box(m, -hw + 1.3, hw - 1.3, 3.0, d - 1.3), st.roof);   // the dark deck between pale parapets
          fill(box(m, -hw * 0.9, hw * 0.9, 0.4, 2.8), st.glass);       // the attic's brass
          dot(at(m, 0, 1.6), 1.6, st.glass);                           // and its medallion
        } else if (k === 'hip') {
          const r0 = at(m, -hw * 0.35, d / 2), r1 = at(m, hw * 0.35, d / 2);
          line(r0, r1, st.trim, 0.7); line(m.pts[0], r0, st.trim, 0.5); line(m.pts[3], r0, st.trim, 0.5); line(m.pts[1], r1, st.trim, 0.5); line(m.pts[2], r1, st.trim, 0.5);
        } else if (k === 'mansard') fill(box(m, -hw * 0.55, hw * 0.55, d * 0.3, d * 0.7), st.trim);
        else if (k === 'pavilions') {
          fill(box(m, -hw, -hw * 0.5, 0, d), st.trim); fill(box(m, hw * 0.5, hw, 0, d), st.trim);
          fill(box(m, -hw * 0.22, hw * 0.22, d * 0.3, d * 0.7), st.glass);   // the stained-glass skylight
        } else if (k === 'dome') { dot(at(m, 0, d * 0.5), Math.min(hw, d) * 0.42, st.trim); dot(at(m, 0, d * 0.5), 1.1, st.glass); }
        else if (k === 'towers') { fill(box(m, -hw, -hw * 0.45, 0, d * 0.6), st.trim); fill(box(m, hw * 0.45, hw, 0, d * 0.6), st.trim); }
        // W3-S3-02: responsive front eave keyed strictly to this house's own insert lamp (zero idle bank-wide light)
        const hv = ms && ms.houses ? (ms.houses[m.name] || 0) : 0;
        if (hv > 0.02) {
          ctx.save(); ctx.globalAlpha = Math.min(1, 0.4 + 0.6 * hv);
          fill(box(m, -hw + 0.6, hw - 0.6, 0, 2.6), '#0b0a12');
          fill(box(m, -hw + 1.2, hw - 1.2, 0.4, 2.2), hv >= 0.55 ? '#ffe694' : '#d4a652');
          ctx.restore();
        }
      }
      path(m.pts); ctx.strokeStyle = L.edge; ctx.lineWidth = w(0.6); ctx.stroke();
    }
    ctx.restore();
    marksDrawn = marks.length;
  };
  // The frame's hardware over the floor, the lamps and the lettering (the ramps' beds, the walls, the kicker plates), and the toys over that (the
  // marks, bumpers, posts, holes). `d`: the frame's motion (sling bows, target recoil, kickback glow, bumper pulses, reduced), the drop targets
  // down and the springs' colour; post-wave-6 H1 draws them at rest too (drawOver).
  // W1-S5-03 / W2-S2-02: cached ramp mouth, raised bevels, elevation-tapered wire underside, drop collars, gate pivot, glass corners, and nearby metal rails (zero per-frame allocs)
  const rg = flatRampGeom(T), nearRailsAt = makeNearRails(T, 3), spills2d = [], seenSw2d = [], spillRails2d = [];
  const gcLayers = glassCornerLayers(), apronBoxes = apronParts();
  let lastSpillCount = 0, gateAng = 0, lastDrainBalls = 0, lastPlungerGeom = flatPlungerGeom(T.plunger, 0, 1), lastBalls2d = [];
  const gateFall = { at: -1, from: 0 };
  const drawPoly = (X, Y, pts, cl) => {
    const g = ctx; g.beginPath();
    for (let i = 0; i < pts.length; i++) i ? g.lineTo(X(pts[i][0]), Y(pts[i][1])) : g.moveTo(X(pts[i][0]), Y(pts[i][1]));
    if (cl) g.closePath();
  };
  const drawGlassCorners = (X, Y) => {
    const g = ctx; g.save(); g.lineCap = 'round';
    for (const [, w, mn, col, , segs] of gcLayers) {
      g.strokeStyle = col; g.lineWidth = Math.max(mn, w * s); g.beginPath();
      for (const [a, b] of segs) { g.moveTo(X(a[0]), Y(a[1])); g.lineTo(X(b[0]), Y(b[1])); }
      g.stroke();
    }
    g.restore();
  };
  // W3-S3-03: recessed dark drain throat (under sinking balls) & fitted dark enamel shoulders + front sill + brass edging (over sinking balls, strictly under exposed balls)
  const drawApronThroat = (X, Y) => {
    const g = ctx, tr = APRON.trough;
    const tx = X(tr.x0), ty = Y(tr.y1), tw = (tr.x1 - tr.x0) * s, th = (tr.y1 - tr.y0) * s;
    g.save();
    g.fillStyle = '#06050c'; g.fillRect(tx, ty, tw, th);
    const sh = g.createLinearGradient(0, ty, 0, ty + Math.max(3, 12 * s));
    sh.addColorStop(0, 'rgba(0,0,0,0.68)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sh; g.fillRect(tx, ty, tw, Math.max(3, 12 * s));
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(tx, ty, Math.max(2, 4.5 * s), th);
    g.fillRect(tx + tw - Math.max(2, 4.5 * s), ty, Math.max(2, 4.5 * s), th);
    g.restore();
  };
  const drawApronCover = (X, Y) => {
    const g = ctx, M = Math.max, tr = APRON.trough;
    g.save();
    g.lineCap = 'square'; g.lineJoin = 'miter';
    for (const b of apronBoxes) {
      if (b.kind === 'trough') continue;
      const y0 = M(0, b.y0), bx = X(b.x0), by = Y(b.y1), bw = (b.x1 - b.x0) * s, bh = (b.y1 - y0) * s;
      const eg = g.createLinearGradient(0, by, 0, by + bh);
      eg.addColorStop(0, '#231f34'); eg.addColorStop(0.28, '#1b1829'); eg.addColorStop(1, '#13101e');
      g.fillStyle = eg; g.fillRect(bx, by, bw, bh);
      if (b.kind === 'sill') {
        const sl = g.createLinearGradient(X(220), 0, X(266), 0);
        sl.addColorStop(0, 'rgba(214,186,126,0)'); sl.addColorStop(0.5, 'rgba(214,186,126,0.14)'); sl.addColorStop(1, 'rgba(214,186,126,0)');
        g.fillStyle = sl; g.fillRect(X(220), Y(tr.y0 - 1.2), 46 * s, M(1.5, 5 * s));
      } else {
        const pad = 7;
        g.strokeStyle = '#92753d'; g.lineWidth = M(0.8, 1.0 * s);
        g.strokeRect(X(b.x0 + pad), Y(b.y1 - pad), (b.x1 - b.x0 - pad * 2) * s, (b.y1 - y0 - pad * 2) * s);
      }
    }
    // Crisp dark-backed antique-brass edging framing the drain throat and top shoulders (strictly <= APRON.y1)
    g.beginPath();
    g.moveTo(X(APRON.x0), Y(APRON.y1)); g.lineTo(X(tr.x0), Y(APRON.y1));
    g.lineTo(X(tr.x0), Y(tr.y0)); g.lineTo(X(tr.x1), Y(tr.y0));
    g.lineTo(X(tr.x1), Y(APRON.y1)); g.lineTo(X(APRON.x1), Y(APRON.y1));
    g.strokeStyle = '#08060e'; g.lineWidth = M(2.4, 3.6 * s); g.stroke();
    g.strokeStyle = '#c49c48'; g.lineWidth = M(1.4, 2.1 * s); g.stroke();
    g.restore();
  };
  // W3-S3-03 / W3-S5-09: machined brass strike plate, turned collar, steel rod, coil spring, 8 mm rubber tip & restrained bearing wear sheen
  const drawPlunger = (X, Y, pg) => {
    const g = ctx, M = Math.max, cx = pg.cx, PP = PLUNGER.plate, PC = PLUNGER.collar, PS = PLUNGER.spring;
    g.save();
    // Restrained polished wear sheen by the plunger bearing (y = 8..26, leaving walnut ball-rest groove >= 96 untouched)
    const wg = g.createRadialGradient(X(cx), Y(15), 1, X(cx), Y(15), 11 * s);
    wg.addColorStop(0, 'rgba(216,190,144,0.16)'); wg.addColorStop(1, 'rgba(216,190,144,0)');
    g.fillStyle = wg; g.beginPath(); g.ellipse(X(cx), Y(15), 8.5 * s, 11 * s, 0, 0, Math.PI * 2); g.fill();
    // Centered steel rod inside the coil spring
    const rodW = M(2, 7.6 * s), rodH = M(1, (pg.rod[1] - pg.rod[0]) * s);
    const rgd = g.createLinearGradient(X(cx - 3.8), 0, X(cx + 3.8), 0);
    rgd.addColorStop(0, '#464e5c'); rgd.addColorStop(0.38, '#dce3ee'); rgd.addColorStop(0.65, '#8f99aa'); rgd.addColorStop(1, '#3b4250');
    g.fillStyle = rgd; g.fillRect(X(cx) - rodW / 2, Y(pg.rod[1]), rodW, rodH);
    // Helical coil spring (9 turns normally; simplifies turns only when phone-scale compression merges coils)
    const cw = PS.r, nT = pg.turns, y0 = pg.spring[0], y1 = pg.spring[1], dy = (y1 - y0) / nT;
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(X(cx - cw), Y(y0));
    for (let k = 0; k < nT; k++) {
      g.lineTo(X(cx + cw), Y(y0 + (k + 0.5) * dy));
      g.lineTo(X(cx - cw), Y(y0 + (k + 1) * dy));
    }
    const wPx = M(1.0, PS.wire * 2 * s);
    g.strokeStyle = '#0a0912b8'; g.lineWidth = wPx + M(1.0, 1.1 * s); g.stroke();
    g.strokeStyle = '#d2dbe8'; g.lineWidth = wPx; g.stroke();
    // 5 mm turned brass collar behind the plate (hides the spring's first turn)
    const cgd = g.createLinearGradient(X(cx - PC.r0), 0, X(cx + PC.r0), 0);
    cgd.addColorStop(0, '#785a24'); cgd.addColorStop(0.35, '#e2be68'); cgd.addColorStop(0.68, '#b58d3e'); cgd.addColorStop(1, '#5e451a');
    g.fillStyle = cgd;
    g.beginPath();
    g.moveTo(X(cx - PC.r0), Y(pg.collar[0])); g.lineTo(X(cx + PC.r0), Y(pg.collar[0]));
    g.lineTo(X(cx + PC.r1), Y(pg.collar[1])); g.lineTo(X(cx - PC.r1), Y(pg.collar[1]));
    g.closePath(); g.fill();
    g.strokeStyle = '#0b0a12'; g.lineWidth = M(0.8, 0.9 * s); g.stroke();
    g.strokeStyle = '#5c4319'; g.lineWidth = M(0.6, 0.7 * s);
    g.beginPath(); g.moveTo(X(cx - 8.4), Y(pg.collar[0] + PC.len * 0.52)); g.lineTo(X(cx + 8.4), Y(pg.collar[0] + PC.len * 0.52)); g.stroke();
    // 3 mm front brass strike plate at cabinet front (y=0..3)
    const pgd = g.createLinearGradient(X(cx - PP.w / 2), 0, X(cx + PP.w / 2), 0);
    pgd.addColorStop(0, '#7c5f27'); pgd.addColorStop(0.32, '#e4c16c'); pgd.addColorStop(0.7, '#b99040'); pgd.addColorStop(1, '#684e1f');
    const plH = M(2, (pg.plate[1] - pg.plate[0]) * s);
    g.fillStyle = pgd; g.fillRect(X(cx - PP.w / 2), Y(pg.plate[1]), PP.w * s, plH);
    g.strokeStyle = '#0b0a12'; g.lineWidth = M(0.8, 0.9 * s); g.strokeRect(X(cx - PP.w / 2), Y(pg.plate[1]), PP.w * s, plH);
    g.strokeStyle = '#f5da90'; g.lineWidth = M(0.7, 0.8 * s);
    g.beginPath(); g.moveTo(X(cx - PP.w / 2 + 1), Y(pg.plate[1] - 0.5)); g.lineTo(X(cx + PP.w / 2 - 1), Y(pg.plate[1] - 0.5)); g.stroke();
    // 8 mm flat vulcanized rubber tip, top tangent to seated ball bottom
    const tipW = 18 * s, tipH = M(2, (pg.tip[1] - pg.tip[0]) * s);
    const tgd = g.createLinearGradient(X(cx - 9), 0, X(cx + 9), 0);
    tgd.addColorStop(0, '#16141c'); tgd.addColorStop(0.38, '#3d3948'); tgd.addColorStop(0.72, '#24212d'); tgd.addColorStop(1, '#121018');
    g.fillStyle = tgd; g.fillRect(X(cx) - tipW / 2, Y(pg.tip[1]), tipW, tipH);
    g.strokeStyle = '#08070d'; g.lineWidth = M(0.9, 1.0 * s); g.strokeRect(X(cx) - tipW / 2, Y(pg.tip[1]), tipW, tipH);
    g.strokeStyle = '#5c576b'; g.lineWidth = M(0.7, 0.8 * s);
    g.beginPath(); g.moveTo(X(cx - 8), Y(pg.tip[1] - 0.8)); g.lineTo(X(cx + 8), Y(pg.tip[1] - 0.8)); g.stroke();
    g.restore();
  };
  const dyn2d = {};
  const drawRails = (X, Y, d) => {
    const g = ctx, M = Math.max;
    const fl = (c, pts) => { g.fillStyle = c; drawPoly(X, Y, pts, 1); g.fill(); };
    const st = (c, lw, pts) => { g.strokeStyle = c; g.lineWidth = lw; drawPoly(X, Y, pts); g.stroke(); };
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (rg.rPoly.length) {
      fl('#04030a57', rg.rShad);
      if (rg.rFlap) { fl('#8e99a845', rg.rFlap); st('#0c0914a8', M(1.2, 2 * s), [rg.rFlap[0], rg.rFlap[1]]); st('#c8d2e078', M(0.9, 1.1 * s), [rg.rFlap[2], rg.rFlap[3]]); }
      fl(PALETTE_2D.rampBed, rg.rPoly);
      if (rg.rLip) { fl('#c4964638', rg.rLip); st('#d4be9094', M(1, 1.3 * s), rg.rLipEdge); }
      if (rg.rMouthL.length) { st('#08060ec0', M(1.4, 2.2 * s), rg.rMouthShL); st('#08060ec0', M(1.4, 2.2 * s), rg.rMouthShR); }
    }
    // walls (W2-S1-05: muted brass/slate strokes; W2-S2-02: gate, upper ramp & wire drawn in drawOverpass for crossing precedence)
    for (let i = 0; i < T.segs.length; i++) {
      const sg = T.segs[i];
      if (sg.vis === 'none' || d.drops[i] || sg.kind === K.GATE || sg.mask === 4 || sg.mask === 2) continue;
      if (sg.vis === 'bankShed') {
        // W1-S3-02 / W2-S3-02: render the rear stainless shedding blade at its true 3D blade width (~2.4 mm) instead of a chunky 6 mm slab
        g.beginPath(); g.moveTo(X(sg.ax), Y(sg.ay)); g.lineTo(X(sg.bx), Y(sg.by));
        g.strokeStyle = '#1b1e29'; g.lineWidth = M(1.6, 3.0 * s); g.stroke();
        g.strokeStyle = '#5a6375'; g.lineWidth = M(1.0, 1.8 * s); g.stroke();
        continue;
      }
      const col = sg.mask === 1 ? ({ [K.RUBBER]: PALETTE_2D.rubber, [K.SLING]: PALETTE_2D.sling, [K.TARGET]: PALETTE_2D.target }[sg.kind] || PALETTE_2D.wall)
        : (sg.mask & 2) ? PALETTE_2D.rampRail : PALETTE_2D.wall;
      const slSide = segSlingSide.get(i), bow = slSide ? d.slingBow[slSide] : 0;
      const tHit = sg.kind === K.TARGET && sg.name ? d.targetHitK[sg.name] || 0 : 0;
      g.strokeStyle = tHit > 0.15 ? '#fff4d2' : col; g.lineWidth = M(1, sg.r * 2 * s);
      if (bow > 0.05) {
        g.beginPath(); g.moveTo(X(sg.ax), Y(sg.ay)); g.quadraticCurveTo(X((sg.ax + sg.bx) / 2 + sg.nx * bow * 2), Y((sg.ay + sg.by) / 2 + sg.ny * bow * 2), X(sg.bx), Y(sg.by)); g.stroke();
      } else if (tHit && !d.reduced) {
        const rec = 2.2 * tHit, nx = sg.ny < 0 ? -sg.nx : sg.nx, ny = sg.ny < 0 ? -sg.ny : sg.ny;
        g.beginPath(); g.moveTo(X(sg.ax + nx * rec), Y(sg.ay + ny * rec)); g.lineTo(X(sg.bx + nx * rec), Y(sg.by + ny * rec)); g.stroke();
      } else {
        g.beginPath(); g.moveTo(X(sg.ax), Y(sg.ay)); g.lineTo(X(sg.bx), Y(sg.by)); g.stroke();
      }
    }
    // W2-S2-02: post-wall raised mouth bevels on both 70 mm tapered sides (separate above 128 two-tone split, below active arrow & steel)
    if (rg.rMouthL.length) { st('#cab894f0', M(2.6, 3.0 * s), rg.rMouthL); st('#cab894f0', M(2.6, 3.0 * s), rg.rMouthR); }
    // W4-S2-05: outlane brass kicker plates (matching 3D hardware.js KICKER), glowing on kickback or ball search
    for (const k of kickers2d) {
      const lv = d.kbGlow[k.side] || 0;
      g.fillStyle = lv > 0.05 ? '#7dde7a' : PALETTE_2D.post;
      g.fillRect(X(k.x - KICKER.w / 2), Y(k.y + KICKER.len / 2), KICKER.w * s, KICKER.len * s);
      if (lv > 0.05) { g.strokeStyle = '#ffd877'; g.lineWidth = M(1.2, 2 * s); g.strokeRect(X(k.x - KICKER.w / 2), Y(k.y + KICKER.len / 2), KICKER.w * s, KICKER.len * s); }
    }
  };
  // W2-S2-02 / W3-S4-03: shared elevated overpass (one-way gate, upper ramp turnaround, height-tapered wire underside, cool twin rails, sparse ties & drop collars)
  const drawOverpass = (X, Y, ga) => {
    const g = ctx, M = Math.max, gt = rg.gate, off = 3.2 + 10.5 * Math.sin(ga);
    const p0 = [gt.f0[0] + gt.n[0] * off, gt.f0[1] + gt.n[1] * off], p1 = [gt.f1[0] + gt.n[0] * off, gt.f1[1] + gt.n[1] * off];
    const ls = (arr, fn, st) => {
      g.beginPath();
      for (const q of arr) { const [a, b] = fn ? fn(q) : q; g.moveTo(X(a[0]), Y(a[1])); g.lineTo(X(b[0]), Y(b[1])); }
      for (const [c, w] of st) { g.strokeStyle = c; g.lineWidth = w; g.stroke(); }
    };
    const dot = (pts, r0, r1, c) => { for (const p of pts) for (const [f, r] of [['#0a0812', r0], [c, r1]]) { g.fillStyle = f; g.beginPath(); g.arc(X(p[0]), Y(p[1]), r, 0, 6.283); g.fill(); } };
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    ls([[gt.a, gt.f0], [gt.f1, gt.b]], 0, [[PALETTE_2D.gate, M(1.1, 1.8 * s)]]);
    ls([[gt.f0, gt.f1]], 0, [['#62708299', M(0.8, s)]]);
    ls([[gt.f0, p0], [gt.f1, p1]], 0, [['#9cb0c6cc', M(0.9, 1.1 * s)]]);
    ls([[p0, p1]], 0, [['#08060ec0', M(1.8, 2.6 * s)], ['#c8d4e2e0', M(1, 1.4 * s)]]);
    dot([gt.a, gt.b], M(2.1, 2.9 * s), M(1.4, 2 * s), PALETTE_2D.post);
    if (rg.rampUpSegs.length) {
      ls(rg.rampUpSegs, (q) => [[Math.min(516.5, q.ax + 3.5), q.ay - 3.5], [Math.min(516.5, q.bx + 3.5), q.by - 3.5]], [['#04030a66', M(1.2, 3 * s)]]);
      ls(rg.rampUpSegs, (q) => [[q.ax, q.ay], [q.bx, q.by]], [[PALETTE_2D.rampRailUpper, M(1.1, 5.2 * s)], ['#c8b69260', M(0.8, s)]]);
    }
    if (rg.wireSegs.length) {
      ls(rg.wireSegs, (w) => [w.sa, w.sb], [['#04030a78', M(1.4, 3.6 * s)]]);
      ls(rg.wTies, (r) => [r.sa, r.sb], [['#04030a60', M(0.9, 1.4 * s)]]);
      ls(rg.wireSegs, (w) => [[w.sg.ax, w.sg.ay], [w.sg.bx, w.sg.by]], [['#06050cb8', M(2, 6.8 * s)], [PALETTE_2D.wireRail, M(1.2, 5 * s)], ['#b8cce252', M(0.8, 1.15 * s)]]);
      ls(rg.wTies, (r) => [r.a, r.b], [['#9eb4cc9e', M(0.9, 1.25 * s)]]);
      dot(rg.wDrop, M(2, 3 * s), M(1.3, 2 * s), '#9eb4cc');
    }
    g.restore();
  };
  const drawToys = (X, Y, d) => {
    drawMarks(X, Y, d.marks);   // W3-S1-03 / W3-S3-02: over the walls, as the 3D toys stand over their rails; under the bumpers, holes, spinner, flippers and balls
    const th = d.th, lkAv = !!(d.marks && d.marks.lockAvail);   // W3-S2-02: the springs' colour; W3-S3-02: open-lane post lanterns
    let bumperIdx = 0;
    for (const c of T.circles) {
      const cx = X(c.x), cy = Y(c.y);
      if (c.kind === K.BUMPER) {
        const i = bumperIdx++, bp = d.bumperPulse[i] || 0;
        const fixed = d.reduced || (d.fixedCaps & (1 << i));
        const recoil = fixed ? 0 : bp;
        const cr = c.r * s * (1 + 0.16 * recoil);
        // W1-S5-03 / W2-S1-05: thermal spring teal (#3fe0c5 -> #2a9d8f) & brass (#ffd877) bumper caps; W3-S2-02: warming with the springs; W4-S2-05: expand/flash recoil
        const bg = ctx.createRadialGradient(cx, cy, cr * 0.35, cx, cy, cr);
        bg.addColorStop(0, th.glow);
        bg.addColorStop(0.68, fixed && bp > 0.2 ? '#fff4d2' : th.glow);
        bg.addColorStop(1, th.edge);
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = bp > 0.1 ? '#fff4d2' : PALETTE_2D.bumperBrass; ctx.lineWidth = Math.max(1.5, (2.5 + 1.5 * recoil) * s); ctx.stroke();
        // W3-S5-07 / W3-S1-08: shared dark-backed springs/mountain/bathhouse motif strictly within 0.48*cr so outer thermal enamel stays clear at 0.6*r
        const capCssPx = (2 * c.r * s) / Math.max(1, dpr);
        drawCapEmblem(ctx, CAP_EMBLEMS[i % CAP_EMBLEMS.length], cx, cy, cr * 0.44, { compact: capCssPx < CAP_COMPACT_PX, hit: bp > 0.2, mode: '2d' });
      } else {
        ctx.fillStyle = PALETTE_2D.post;
        ctx.beginPath(); ctx.arc(cx, cy, c.r * s, 0, Math.PI * 2); ctx.fill();
        if (c.name === 'lockPostL' || c.name === 'lockPostR') {
          ctx.fillStyle = '#0b0a12'; ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, 4.4 * s), 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = lkAv ? '#ffe694' : '#6e5c36'; ctx.beginPath(); ctx.arc(cx, cy, Math.max(1.4, (lkAv ? 3.4 : 2.6) * s), 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    for (const h of T.holes) {
      ctx.fillStyle = '#05040a'; ctx.beginPath(); ctx.arc(X(h.x), Y(h.y), h.r * s, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = h.vis === 'scoop' ? PALETTE_2D.scoopRim : PALETTE_2D.saucerRim; ctx.lineWidth = Math.max(1, 1.5 * s); ctx.stroke();
    }
  };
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
  const perf2d = { resizeMs: 0, resizeMaxMs: 0, resizeCount: 0, paintMs: 0, paintMaxMs: 0, labelsMs: 0, labelsMaxMs: 0, overMs: 0, overMaxMs: 0, buildMs: 0, buildMaxMs: 0, drawMs: 0, drawMaxMs: 0, deferredFrames: 0, deferredTotalMs: 0 };
  // W1-S5-03 / W2-S1-05: composite the shared playfield labels layer in 2D so bathhouse/feature callouts match 3D
  const ensureLabels = () => {
    const w = Math.round(T.width * s), h = Math.round(T.height * s), key = w + 'x' + h + '@' + dpr;
    if (w < 2 || h < 2) return null;
    if (labels && labelsFor === key) return labels;
    const t0 = performance.now();
    const cssPerMm = s / dpr;
    labels = paintLabels(T, lamps, s, (l) => labelScale(cssPerMm, l.size, l.cap), labelList, labels);   // repainted in its own canvas (CD-WF3-03)
    labelsFor = key; paintGen++; labelsGen++;
    const dt = performance.now() - t0; perf2d.labelsMs = dt; if (dt > perf2d.labelsMaxMs) perf2d.labelsMaxMs = dt;
    return labels;
  };
  // W6-S4-04: the flat table's floor is the 3D table's own: gfx/playfield.js paintPlayfield at this scale, so the unlit insert plastics (their tinted
  // ground and light rim) and the hardware grammar (outlane chevrons, the thermometer, rollover slots, Reserve Street's inlay, the keylines, the
  // shooter lane's wood, the spring path) are on it, and a lamp is drawn over its plastic only when it is lit (LAMP_2D). It re-implemented only the
  // painting and its grade before. One canvas, made again only when the size changes (CD-WF3-03), cut to the playfield's outline.
  const ensurePaint = () => {
    const uri = typeof window !== 'undefined' && window.__PB_ART && window.__PB_ART['pf-full'];
    if (!uri) return null;
    if (!paintImg) { paintImg = new Image(); paintImg.onload = () => { paintFor = ''; }; paintImg.src = uri; }
    if (!paintImg.complete || !paintImg.naturalWidth) return null;
    const w = Math.round(T.width * s), h = Math.round(T.height * s), key = w + 'x' + h;
    if (w < 2 || h < 2) return null;
    if (paint && paintFor === key) return paint;
    const t0 = performance.now();
    const pp = paintPlayfield(T, lamps, { 'pf-full': paintImg }, s);
    paint = pp.canvas; paintTints = pp.tints || {}; paintFor = key; paintGen++;
    const g = paint.getContext('2d'), k = s;
    g.globalCompositeOperation = 'destination-in';   // only the playfield: the arch's corners stay the cabinet's dark, as before
    g.beginPath(); g.moveTo(10 * k, h); g.lineTo(10 * k, h - 830 * k); g.arc(264 * k, h - 830 * k, 254 * k, Math.PI, 0); g.lineTo(518 * k, h); g.closePath(); g.fill();
    g.globalCompositeOperation = 'source-over';
    const dt = performance.now() - t0; perf2d.paintMs = dt; if (dt > perf2d.paintMaxMs) perf2d.paintMaxMs = dt;
    return paint;
  };
  // an insert's plastic painted on the floor `g` at tint `f` of its colour: the 3D table's own (playfield.js INSERT_ART, post-wave-6 H3)
  const paintPlastic = (g, l, cx, cy, k, f, b = 0) => paintInsert(g, l, cx, cy, k, f, b);
  let paintTints = {};   // the tints paintPlayfield gave each insert (the Row's set against the painting, the rest INSERT_ART.base)
  // Each insert's plastic (PLASTIC_2D) and lit range, set against the surround a frame really draws, its middle and ring read at the frame's own
  // pixels, where the capture reads them. W6-S4-04: an unlit insert's plastic stands want:1 apart from its surround (a shot arrow at its idle
  // floor and at 0.2): plasticShade's guess is painted and measured, and moved further the same way while it reads short (an arrow's middle
  // reaches past its shape, which the guess cannot see). W6-S4-04 follow-up: the strengths whose middle reads under want:1 are kept as the
  // passing strengths either side of them ([lo, hi]; litAlpha2D).
  // Post-wave-6 H1 (ruling 94): the surround is what a frame lays over the floor and the lamps, at rest (the lettering, the ramps' beds, the walls,
  // the kicker plates and the toys: marks, bumpers, posts, holes), drawn as a frame draws them and read; the floor is the floor's canvas as the
  // frame draws it, at its offset (resampled between its pixels where the offset is not whole).
  // Without them a lamp measured at 1.75:1 read 1.48:1 in the capture. Each strength's composite is worked out from those reads (compositeRGB),
  // not drawn and read back 50 times an insert (which froze a phone's repaint for 100-130 ms, 617-767 ms at 4x CPU), and the work is spread over
  // the frames after a repaint, at most BUILD.ms of each (a band of the reads, or an insert or two), so no frame carries it all; until it is done
  // an insert is drawn as before its range was known. A test hook that reads the result finishes it at once. Made again when the size or the
  // lettering changes, never per frame once done.
  // W6-S6-03 (round 4): both reads are made in a band canvas of their own (`bc`, made willReadFrequently like zc), one band of rows at a time:
  // the over layer is drawn into it, and the floor's canvas copied into it, and read there. Nothing is read back from the shown canvas or the
  // floor's (both on the GPU, where Chrome warned 'Multiple readback operations using getImageData are faster with the willReadFrequently
  // attribute' and may move them off the GPU), and the shown frame is no longer saved and put back around a read.
  const BUILD = { ms: 3, bands: 8 };
  let bld = null, built = '', lastG = null;
  const buildKey = () => canvas.width + 'x' + canvas.height + ':' + paintGen;
  let bc = null, bg = null;
  const bandRows = (band, h) => [Math.floor((band * h) / BUILD.bands), Math.floor(((band + 1) * h) / BUILD.bands)];
  // the band canvas, `w` x `rows`, cleared
  const bandCanvas = (w, rows) => {
    if (!bc) { bc = document.createElement('canvas'); bg = bc.getContext('2d', { willReadFrequently: true }); }
    if (bc.width !== w || bc.height !== rows) { bc.width = w; bc.height = rows; }
    bg.setTransform(1, 0, 0, 1, 0, 0); bg.globalAlpha = 1; bg.globalCompositeOperation = 'source-over'; bg.clearRect(0, 0, w, rows);
    return bg;
  };
  // frame rows r0 to r1 of the frame's hardware at rest over the floor's canvas, drawn into the band canvas; `lab` the lettering
  const drawOver = (G, lab, r0, r1) => {
    const X = (x) => ox + x * s, Y = (y) => oy + (T.height - y) * s, was = ctx;
    ctx = bandCanvas(canvas.width, r1 - r0);
    try {
      ctx.setTransform(1, 0, 0, 1, 0, -r0);
      ctx.drawImage(lab, ox, oy);
      const rest = { slingBow: { L: 0, R: 0 }, targetHitK: {}, kbGlow: { L: 0, R: 0 }, bumperPulse: [0, 0, 0], reduced: true, drops: G.w.drops, th: thermal(springHeat(G)) };
      drawRails(X, Y, rest); drawToys(X, Y, rest); drawOverpass(X, Y, 0);
      ctx.globalAlpha = 1;
    } finally { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx = was; }
  };
  // one band of the over layer, and of the floor's canvas, read into the build's arrays
  const readOver = (band) => {
    const [r0, r1] = bandRows(band, bld.oh);
    if (r1 > r0) { drawOver(lastG, bld.lab, r0, r1); bld.over.set(bg.getImageData(0, 0, bld.ow, r1 - r0).data, r0 * bld.ow * 4); }
  };
  const readFloor = (band) => {
    const [r0, r1] = bandRows(band, bld.h);
    if (r1 > r0) { bandCanvas(bld.w, r1 - r0).drawImage(bld.p, 0, -r0); bld.fl.set(bg.getImageData(0, 0, bld.w, r1 - r0).data, r0 * bld.w * 4); }
  };
  const startBuild = () => {
    let p = ensurePaint();
    if (p && p.plastics) { paintFor = ''; p = ensurePaint(); }   // plastics of a build before (the lettering was painted again since): a clean floor
    const lab = ensureLabels();
    if (!p || !lab) return null;
    plastic = {}; plasticBack = {}; litZone = {}; p.plastics = true;
    perf2d.deferredFrames = 0; perf2d.deferredTotalMs = 0;
    const ow = canvas.width, oh = canvas.height;
    return { key: buildKey(), p, lab, w: p.width, h: p.height, ow, oh, over: new Uint8ClampedArray(ow * oh * 4), fl: new Uint8ClampedArray(p.width * p.height * 4), overBand: 0, flBand: 0, i: 0, z: 0, list: [] };
  };
  // the over layer, in the frames after a repaint, a band of it a frame (`sync`: all of it now)
  const overStep = (G, sync = false) => {
    lastG = G || lastG;
    if (built === buildKey() || !lastG) return;
    if (!bld || bld.key !== buildKey()) { bld = startBuild(); if (!sync) return; }   // the repaint's own frame carries nothing more
    if (!bld || bld.overBand >= BUILD.bands) return;
    const t0 = performance.now();
    do readOver(bld.overBand++); while (sync && bld.overBand < BUILD.bands);   // a band a frame (`sync`: all of them now)
    const dt = performance.now() - t0; perf2d.overMs = dt; if (dt > perf2d.overMaxMs) perf2d.overMaxMs = dt;
    if (!sync) { perf2d.deferredFrames++; perf2d.deferredTotalMs += dt; }
  };
  // the floor's read, then each insert's plastic, then each insert's lit range, for at most BUILD.ms (`sync`: to the end)
  const buildStep = (sync = false) => {
    if (built === buildKey()) return;
    if (!bld || bld.key !== buildKey() || bld.overBand < BUILD.bands) return;
    const t0 = performance.now(), more = () => sync || performance.now() - t0 < BUILD.ms;
    const P = PLASTIC_2D, k = s, { p, w, h, fl, over: ov, ow, oh } = bld, pg = p.getContext('2d');
    while (bld.flBand < BUILD.bands && more()) readFloor(bld.flBand++);
    if (bld.flBand < BUILD.bands) { const dt = performance.now() - t0; perf2d.buildMs = dt; if (dt > perf2d.buildMaxMs) perf2d.buildMaxMs = dt; if (!sync) { perf2d.deferredFrames++; perf2d.deferredTotalMs += dt; } return; }
    if (!zc) { zc = document.createElement('canvas'); zg = zc.getContext('2d', { willReadFrequently: true }); }
    // the floor at frame pixel (fx, fy): the floor's canvas `d` (a box of it at (bx, by), bw x bh, or all of it) drawn at (ox, oy), between its
    // pixels where the offset is not whole, rounded to 8 bits as the frame stores it
    const floorAt = (d, bx, by, bw, bh, fx, fy) => {
      const u = fx - ox, v = fy - oy, i0 = Math.floor(u), j0 = Math.floor(v), tu = u - i0, tv = v - j0, o = [0, 0, 0];
      for (let n = 0; n < 4; n++) {
        const di = n & 1, dj = n >> 1, wt = (di ? tu : 1 - tu) * (dj ? tv : 1 - tv);
        if (!wt) continue;
        const i = Math.min(bw - 1, Math.max(0, i0 + di - bx)), j = Math.min(bh - 1, Math.max(0, j0 + dj - by)), q = (j * bw + i) * 4;
        o[0] += d[q] * wt; o[1] += d[q + 1] * wt; o[2] += d[q + 2] * wt;
      }
      return [Math.round(o[0]), Math.round(o[1]), Math.round(o[2])];
    };
    const base = (pt) => floorAt(fl, 0, 0, w, h, pt.fx, pt.fy);
    // points of equal pixels are worked out once: [a point, its floor, how many]
    const groups = (pts, cov, o) => {
      const m = new Map();
      for (const pt of pts) { const b = base(pt), key = b.join(',') + ',' + (cov ? pt.cov : 0) + (o ? ',' + o[pt.qo] + ',' + o[pt.qo + 1] + ',' + o[pt.qo + 2] + ',' + o[pt.qo + 3] : ''); const g = m.get(key); if (g) g[2]++; else m.set(key, [pt, b, 1]); }
      return [...m.values()];
    };
    const meanOf = (gs, fn) => { let acc = 0, n = 0; for (const g of gs) { acc += fn(g) * g[2]; n += g[2]; } return acc / n; };
    while (bld.i < lamps.length && more()) {
      const l = lamps[bld.i++];
      // the insert as the frame draws it: its middle at (cx, cy) frame px; each point read at the frame pixel the capture reads (toScreen, rounded)
      const cx = ox + l.x * k, cy = oy + (T.height - l.y) * k, R = (l.size + P.ring) * k;
      const bx = Math.floor(cx - R - 2), by = Math.floor(cy - R - 2), bw = Math.ceil(2 * R + 5), bh = bw;
      const at = (x, y) => {
        const fx = Math.round(ox + x * k), fy = Math.round(oy + (T.height - y) * k);
        if (fx < 0 || fy < 0 || fx >= ow || fy >= oh || fx - ox < 0 || fy - oy < 0 || fx - ox > w - 1 || fy - oy > h - 1) return null;
        return { fx, fy, qo: (fy * ow + fx) * 4, c: fx >= bx && fy >= by && fx < bx + bw && fy < by + bh ? ((fy - by) * bw + (fx - bx)) * 4 : -1 };
      };
      const ring = [], mid = [], nearAbv = [], nearBlw = [], nearSid = [], ca = Math.cos(l.angle), sa = Math.sin(l.angle), u0 = l.shape === 'arrow' ? 0.25 * l.size : 0, rr = (l.shape === 'rect' ? 0.3 : 0.25) * l.size;
      const T2 = (u, v) => at(l.x + ca * u - sa * v, l.y + sa * u + ca * v);
      for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8, q = at(l.x + (l.size + P.ring) * Math.cos(a), l.y + (l.size + P.ring) * Math.sin(a)); if (q) ring.push(q); }
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const q = T2(u0 + (i / 2) * rr, (j / 2) * rr * (l.shape === 'rect' ? 0.5 : 1)); if (q) mid.push(q); }
      const midB = [], row = l.group === 'row';
      if (row) {   // W6-B04 & W3-S2-06: Row insert held against full 2.5-4 mm surround plus separate above/below bands and composed neighbor glow
        const hw = l.size * 0.45;
        for (let u = -0.6; u <= 0.61; u += 0.2) for (const v of [-0.5, 0, 0.5]) { const q = T2(u * l.size, v * hw); if (q) midB.push(q); }
        for (const d of [2.5, 3.25, 4]) {
          for (let u = -1; u <= 1.001; u += 0.25) { const qa = T2(u * (l.size + d), hw + d), qb = T2(u * (l.size + d), -hw - d); if (qa) nearAbv.push(qa); if (qb) nearBlw.push(qb); }
          for (const v of [-0.5, 0, 0.5]) { const qr = T2(l.size + d, v * hw), ql = T2(-l.size - d, v * hw); if (qr) nearSid.push(qr); if (ql) nearSid.push(ql); }
        }
      }
      const nearPts = row ? [...nearAbv, ...nearBlw, ...nearSid] : [];
      if (!ring.length || !mid.length) continue;
      if (zc.width < bw || zc.height < bh) { zc.width = Math.max(zc.width, bw); zc.height = Math.max(zc.height, bh); }
      zg.setTransform(1, 0, 0, 1, 0, 0); zg.globalAlpha = 1; zg.clearRect(0, 0, zc.width, zc.height);
      zg.save(); zg.translate(cx - bx, cy - by); zg.rotate(-l.angle); zg.fillStyle = '#ffffff'; shape(zg, l.shape, l.size * k); zg.restore();
      const cv = zg.getImageData(0, 0, bw, bh).data;
      for (const pt of [...mid, ...midB]) pt.cov = pt.c < 0 ? 0 : cv[pt.c + 3] / 255;
      // the other inserts in its box at full light (for Row sockets, with composed neighbor shadowBlur glow)
      zg.clearRect(0, 0, zc.width, zc.height);
      for (const m of lamps) {
        if (m === l) continue;
        const mx = ox + m.x * k, my = oy + (T.height - m.y) * k, mr = m.size * k + (row ? 10 * k + 2 : 2);
        if (mx + mr < bx || my + mr < by || mx - mr > bx + bw || my - mr > by + bh) continue;
        zg.save(); zg.translate(mx - bx, my - by); zg.rotate(-m.angle); zg.fillStyle = m.color;
        if (row) { zg.shadowColor = m.color; zg.shadowBlur = 10 * k; }
        shape(zg, m.shape, m.size * k); zg.restore();
      }
      const nb = zg.getImageData(0, 0, bw, bh).data;
      for (const pt of row ? [...ring, ...nearPts] : ring) pt.nb = pt.c >= 0 && nb[pt.c + 3] ? [[nb[pt.c], nb[pt.c + 1], nb[pt.c + 2]], nb[pt.c + 3] / 255] : null;
      const col = [1, 3, 5].map((i) => parseInt(l.color.slice(i, i + 2), 16));
      const mov = l.group === 'kick' ? null : ov;   // a kickback's insert is drawn over its kicker plate
      bld.list.push({ l, ring, mid, col, mov });
      // its plastic: exact-endpoint search + local interval refinement + contained socket backing where art still competes
      const litMean = (pts) => pts.reduce((acc, pt) => acc + (pt.nb ? compositeRGB(base(pt), ov, pt.qo, pt.nb[0], pt.nb[1]) : compositeRGB(base(pt), ov, pt.qo, col, 0)), 0) / pts.length;
      const ringL = meanOf(groups(ring, null, ov), ([pt, b]) => compositeRGB(b, ov, pt.qo, col, 0));
      const ringLit = litMean(ring);
      const rings = [ringL, ringLit], nearRings = [];
      if (row && midB.length) {
        for (const pts of [nearPts, nearAbv, nearBlw]) if (pts.length) {
          nearRings.push(meanOf(groups(pts, null, ov), ([pt, b]) => compositeRGB(b, ov, pt.qo, col, 0)), litMean(pts));
        }
      }
      const alphas = l.shape === 'arrow' ? [lampAlpha2D(IDLE_ARROW), lampAlpha2D(0.2)] : [0];
      const coreOf = (floor, pts, a) => pts.reduce((acc, pt) => acc + compositeRGB(floor(pt), mov, pt.qo, col, a * pt.cov), 0) / pts.length;
      const worst = (floor) => Math.min(...alphas.flatMap((a) => {
        const core = coreOf(floor, mid, a);
        const coreB = nearRings.length ? coreOf(floor, midB, a) : 0;
        return [...rings.map((rg) => ratio2D(core, rg)), ...nearRings.map((rg) => ratio2D(coreB, rg))];
      }));
      const f0 = paintTints[l.name] ?? P.base;
      let f = f0, bk = 0;
      const r0 = worst(base);
      // post-wave-6 H3 & W3-S2-06: Row inserts measure afresh on the flat table (darker first to exact 0.06, then lighter to exact 0.42, refining locally and backing only the contained socket where art still competes)
      if (r0 < P.want || (row && f0 !== P.base)) {
        const top = row ? P.row : P.light, guess = plasticShade(l.color, ringL, top, alphas), from = row ? P.base : f0;
        const first = row ? -1 : guess !== P.base ? Math.sign(guess - P.base) : mid.reduce((acc, pt) => acc + compositeRGB(base(pt), mov, pt.qo, col, 0), 0) / mid.length < ringL ? -1 : 1;
        const pcx = l.x * k, pcy = h - l.y * k, px0 = Math.max(0, Math.floor(pcx - R - 3)), py0 = Math.max(0, Math.floor(pcy - R - 3)), pw = Math.min(w - px0, Math.ceil(2 * R + 7)), ph = Math.min(h - py0, Math.ceil(2 * R + 7));
        const box = new ImageData(pw, ph);
        for (let y = 0; y < ph; y++) box.data.set(fl.subarray(((py0 + y) * w + px0) * 4, ((py0 + y) * w + px0 + pw) * 4), y * pw * 4);
        if (zc.width < pw || zc.height < ph) { zc.width = Math.max(zc.width, pw); zc.height = Math.max(zc.height, ph); }
        let best = row ? { f: null, b: 0, r: -1, d: null } : { f, b: 0, r: r0, d: null };
        const tryOne = (g, b = 0) => {
          zg.setTransform(1, 0, 0, 1, 0, 0); zg.globalAlpha = 1; zg.putImageData(box, 0, 0); paintPlastic(zg, l, pcx - px0, pcy - py0, k, g, b);
          const d = zg.getImageData(0, 0, pw, ph).data, rg = worst((pt) => floorAt(d, px0, py0, pw, ph, pt.fx, pt.fy));
          if (rg > best.r) best = { f: g, b, r: rg, d };
          return rg >= P.want;
        };
        let met = false;
        for (const g of plasticCandidates(from, P.dark, top, 0.04, first, row)) if (tryOne(g, 0)) { met = true; break; }
        if (!met && best.f !== null) for (const g of plasticRefine(best.f, P.dark, top, 0.04, 0.01)) if (tryOne(g, 0)) { met = true; break; }
        if (!met && best.f !== null) {
          const fs = row && best.f > P.dark + 1e-6 ? [best.f, P.dark] : [best.f];
          backSearch: for (const g of fs) for (const b of [-0.35, -0.7, -1]) if (tryOne(g, b)) break backSearch;
        }
        f = best.f ?? f0; bk = best.b;
        if (best.d) {   // painted: the floor's copy takes the box as it now is
          pg.putImageData(box, px0, py0); paintPlastic(pg, l, pcx, pcy, k, f, bk);
          for (let y = 0; y < ph; y++) fl.set(best.d.subarray(y * pw * 4, (y + 1) * pw * 4), ((py0 + y) * w + px0) * 4);
        }
      }
      plastic[l.name] = f; plasticBack[l.name] = bk;
    }
    if (bld.i < lamps.length) return;
    // its lit range, over the floor as it now is
    while (bld.z < bld.list.length && more()) {
      const { l, ring, mid, col, mov } = bld.list[bld.z++];
      const gr = groups(ring, null, ov), gm = groups(mid, true, mov), STEP = 0.02;
      const ringL = meanOf(gr, ([pt, b]) => compositeRGB(b, ov, pt.qo, col, 0));
      const ringLit = ring.reduce((acc, pt) => acc + (pt.nb ? compositeRGB(base(pt), ov, pt.qo, pt.nb[0], pt.nb[1]) : compositeRGB(base(pt), ov, pt.qo, col, 0)), 0) / ring.length;
      // the range against its ring as the floor has it, and against its ring with its neighbours lit; the second widens the first only where full
      // strength passes it (else a lamp lit at full would be drawn dimmer for a neighbour that may not be lit)
      const scan = (rg) => {
        let lo = null, hi = null, prev = 0;
        for (let i = 1; i * STEP <= 1 + 1e-9; i++) {
          const a = Math.round(i * STEP * 100) / 100;
          if (ratio2D(meanOf(gm, ([pt, b]) => compositeRGB(b, mov, pt.qo, col, a * pt.cov)), rg) < P.want) { if (lo === null) lo = prev; hi = null; } else if (lo !== null && hi === null) hi = a;
          prev = a;
        }
        return lo === null ? null : [lo, hi === null ? 2 : hi];
      };
      const z0 = scan(ringL), z1 = ringLit !== ringL ? scan(ringLit) : null;
      const z = z1 && z1[1] <= 1 ? (z0 ? [Math.min(z0[0], z1[0]), Math.max(z0[1], z1[1])] : z1) : z0;
      if (z) litZone[l.name] = z;
    }
    const bdt = performance.now() - t0; perf2d.buildMs = bdt; if (bdt > perf2d.buildMaxMs) perf2d.buildMaxMs = bdt;
    if (!sync) { perf2d.deferredFrames++; perf2d.deferredTotalMs += bdt; }
    if (bld.z < bld.list.length) return;
    built = bld.key; bld = null;
  };
  // a test hook's read: the work done now, whole
  const finishInserts = () => { if (!ensurePaint()) return; overStep(null, true); buildStep(true); };
  const view = {
    kind: '2d',
    resize(w, h, ratio = 1) {
      const t0 = performance.now();
      dpr = ratio; W = w; H = h;
      canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
      s = Math.min(w / T.width, h / T.height) * ratio;
      ox = (canvas.width - T.width * s) / 2; oy = (canvas.height - T.height * s) / 2;
      floorGrad = buildFloorGrad();
      const dt = performance.now() - t0; perf2d.resizeMs = dt; perf2d.resizeCount++; if (dt > perf2d.resizeMaxMs) perf2d.resizeMaxMs = dt;
    },
    hasArt() { if (!ensurePaint()) return false; finishInserts(); return built === buildKey(); },   // post-wave-6 H1: with its inserts' plastics and lit ranges made
    perfInfo(reset = false) {
      const done = built === buildKey();
      const snap = {
        resizeMs: +perf2d.resizeMs.toFixed(3), resizeMaxMs: +perf2d.resizeMaxMs.toFixed(3), resizeCount: perf2d.resizeCount,
        paintMs: +perf2d.paintMs.toFixed(3), paintMaxMs: +perf2d.paintMaxMs.toFixed(3), paintGen,
        labelsMs: +perf2d.labelsMs.toFixed(3), labelsMaxMs: +perf2d.labelsMaxMs.toFixed(3), labelsGen,
        overMs: +perf2d.overMs.toFixed(3), overMaxMs: +perf2d.overMaxMs.toFixed(3),
        buildMs: +perf2d.buildMs.toFixed(3), buildMaxMs: +perf2d.buildMaxMs.toFixed(3),
        drawMs: +perf2d.drawMs.toFixed(3), drawMaxMs: +perf2d.drawMaxMs.toFixed(3),
        drawBuf: [canvas.width, canvas.height],
        deferred: {
          built: done,
          overBand: bld ? bld.overBand : (done ? BUILD.bands : 0),
          flBand: bld ? bld.flBand : (done ? BUILD.bands : 0),
          bandsTotal: BUILD.bands,
          lampsDone: bld ? bld.i : (done ? lamps.length : 0),
          zonesDone: bld ? bld.z : (done ? lamps.length : 0),
          lampsTotal: lamps.length,
          frames: perf2d.deferredFrames,
          totalMs: +perf2d.deferredTotalMs.toFixed(3),
        },
      };
      if (reset) { perf2d.resizeMaxMs = perf2d.paintMaxMs = perf2d.labelsMaxMs = perf2d.overMaxMs = perf2d.buildMaxMs = perf2d.drawMaxMs = 0; }
      return snap;
    },
    /** For tests (W6-S4-04): each insert's unlit plastic on the flat table, its shade of its colour (PLASTIC_2D). */
    plasticInfo() { finishInserts(); return { ...plastic }; },
    /** For tests (W6-S4-04 follow-up): each insert's [lo, hi], the passing strengths either side of the lit range litAlpha2D steps over, where it has one. */
    litZones() { finishInserts(); return JSON.parse(JSON.stringify(litZone)); },
    /** For tests (W2-S3-13): the flat table's painting at (x, y) table mm, the mean colour of 3x3 pixels, or null before it is painted. */
    floorAt(x, y) { const p = ensurePaint(); if (!p) return null; const k = s, d = p.getContext('2d').getImageData(Math.round(x * k) - 1, Math.round((T.height - y) * k) - 1, 3, 3).data, m = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) m[j] += d[i + j] / 9; return m.map(Math.round); },
    labelInfo() { const cssPerMm = s / dpr; return labelList.map((l) => { const sc = labelScale(cssPerMm, l.size, l.cap); return { text: l.text, size: l.size, scale: sc, px: l.size * sc * cssPerMm }; }); },
    highlightInfo() { return { ...lastHl }; },
    vfxInfo() { return { ...lastVfx }; },
    materialInfo() { return { view: '2d', glass: GLASS_CORNERS, rampTaper: rg.rPoly.length > 0, rampFlap: !!rg.rFlap, wireDrop: rg.wDrop.length === 2, wireTies: rg.wTies.length, gate: +gateAng.toFixed(3), steelHorizon: true, spillActive: lastSpillCount, spills: spillRails2d.slice() }; },
    /** For tests (W3-S1-03): the landmarks' marks drawn in the last frame, and each one's footprint's box [x0, y0, x1, y1] (table mm). */
    /** W6-S4-01: the Row houses (indices into BATHHOUSES) whose rest pad and gold under-ring the last frame drew. */
    rowPadInfo() { return { drawn: [...padsDrawn], visible: padsDrawn.length > 0, pad: ROW_PAD.pad, ring: ROW_PAD.ring, gold: ROW_PAD.gold }; },
    /** W6-S4-03 / W3-S5-01: the live houses' tags the last frame drew: name, centre (table mm), type height (CSS px), dock and box (CSS px [x0, y0, x1, y1]). */
    tagInfo() {
      return { mask: tagsShown.reduce((m, q) => m | (1 << q.i), 0), liveMask: tagsLiveMask, hintMask: tagsHintMask, layouts: tags2d.layouts, fontRev, canvas: [W, H], tags: tagsShown.map((q) => {
        if (q.dock === 'strip') return { name: BATHHOUSES[q.i].toUpperCase(), i: q.i, x: +q.x.toFixed(1), y: +q.y.toFixed(1), visible: true, px: q.px, kind: tagsHintMask ? 'hint' : 'live', dock: 'strip', side: q.side, rect: [0, 0, 0, 0] };
        const [cx, cy] = this.toScreen(q.x, q.y), hw = (q.w * s) / dpr / 2, hh = (q.h * s) / dpr / 2;
        return { name: BATHHOUSES[q.i].toUpperCase(), i: q.i, x: +q.x.toFixed(1), y: +q.y.toFixed(1), visible: true, px: q.px, kind: tagsHintMask ? 'hint' : 'live', dock: q.dock || 'band', side: q.side, rect: [cx - hw, cy - hh, cx + hw, cy + hh] };
      }) };
    },
    stripState() {
      const items = [];
      for (const q of tagsShown) if (q.dock === 'strip') items.push({ i: q.i, name: BATHHOUSES[q.i].toUpperCase(), side: q.side, flash: false });
      return { hint: !!tagsHintMask, items, flash: null };
    },
    bumpFonts() { bumpFontRev2d(); },
    collectMarkInfo() {
      const V = VALLEY_COLLECT_RING, r = vapHole ? vapHole.r + (V.rMid + V.rMid2) / 2 : 0;
      return { armed: collectDrawn, visible: collectDrawn, x: vapHole ? vapHole.x : 0, y: vapHole ? vapHole.y : 0, screen: vapHole ? this.toScreen(vapHole.x, vapHole.y) : [0, 0], rPx: vapHole ? +((r * s) / dpr).toFixed(2) : 0 };
    },
    rescueMarkInfo() {
      const R = RESCUE_MARK, mid = (R.band[0] + R.band[1]) / 2;
      return {
        active: rescueDrawn, visible: rescueDrawn,
        marks: rescueLamps.map((l) => ({ name: l.name, shape: 'arrow', visible: rescueDrawn, x: l.x, y: l.y, screen: this.toScreen(l.x, l.y), rPx: +((l.size * mid * s) / dpr).toFixed(2) })),
      };
    },
    markerInfo() { return { drawn: marksDrawn, marks: marks.map((m) => ({ name: m.name, kind: m.kind, box: [0, 1, 0, 1].map((k, i) => +(i < 2 ? Math.min : Math.max)(...m.pts.map((p) => p[k])).toFixed(1)) })) }; },
    landmarkInfo() { return { view: '2d', arlington: { locks: lastMarkSt.locks, locksLit: lastMarkSt.locksLit, lockAvail: lastMarkSt.lockAvail, active: lastMarkSt.arlington, bays: lastMarkSt.bays.slice() }, tower: { level: lastMarkSt.towerLevel, steps: lastMarkSt.towerLevel, crown: lastMarkSt.towerCrown }, houses: { ...lastMarkSt.houses }, pulse: +lastMarkSt.pulse.toFixed(3), hz: lastMarkSt.hz }; },
    hardwareInfo() { return { view: '2d', apron: { parts: apronBoxes.map((p) => p.kind), lipY: APRON.y1, trough: [APRON.trough.x0, APRON.trough.y0, APRON.trough.x1, APRON.trough.y1], drainBalls: lastDrainBalls }, plunger: { ...lastPlungerGeom } }; },
    visualInfo() { return { view: '2d', plungerVisPull: +lastPlungerVis.toFixed(2), balls: lastBalls2d.map((b) => ({ ...b })), holeGlow: { ...holeGlow2d }, holePrep: Object.fromEntries(Object.entries(holePrep2d).map(([k, v]) => [k, { ...v }])) }; },
    bumperInfo() {
      const th = dyn2d.th || thermal(0);
      return bumpers2d.map((c, i) => {
        const capCssPx = +((2 * c.r * s) / Math.max(1, dpr)).toFixed(2);
        return { emblem: CAP_EMBLEMS[i % CAP_EMBLEMS.length], capCompact: capCssPx > 0 && capCssPx < CAP_COMPACT_PX, capCssPx, capSeat: CAP_STYLE.seat, cap: th.glow, body: th.glow, r: c.r, skirt: 0 };
      });
    },
    resetVisual() { lastVfx = emptyVfx(); lastMarkSt = landmarkState2D(null); lastDrainBalls = 0; lastPlungerGeom = flatPlungerGeom(T.plunger, 0, s / Math.max(1, dpr) || 1); lastBalls2d = []; spills2d.length = 0; spillRails2d.length = 0; lastSpillCount = 0; trails2d.clear(); saucer2d.clear(); holePrep2d = emptyHolePrep(); for (const h of T.holes) holeGlow2d[h.name] = 0; spin2d.angle = spin2d.vel = 0; lastPlungerVis = 0; gateAng = 0; gateFall.at = -1; collectDrawn = false; rescueDrawn = false; },
    toScreen(x, y) { return [(ox + x * s) / dpr, (oy + (T.height - y) * s) / dpr]; },
    draw(G, alpha, lampOn, interp, opts = {}) {
      const drawT0 = performance.now();
      const X = (x) => ox + x * s, Y = (y) => oy + (T.height - y) * s;
      const fx = opts.effects || [], tNow = opts.t || 0, reduced = !!opts.reduced;
      const [shx, shy] = shakeOffset2D(fx, tNow, reduced);
      overStep(G);   // post-wave-6 H1: a band of the over layer after a repaint, before the frame paints over it
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#0b0a12'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      if (shx || shy) ctx.translate(shx * s, shy * s);
      // W4-S2-05: per-frame kinetic state from opts.effects (newest-first, reduced-motion-safe)
      const srch = lastFx2d(fx, (e) => e.k === 'search' && tNow - e.t >= 0 && tNow - e.t < 0.16);
      const srchK = srch ? (reduced ? 0.45 : 1 - (tNow - srch.t) / 0.16) : 0;
      const bumperPulse = [0, 0, 0]; let fixedCaps = 0;
      for (let bi = 0; bi < 3; bi++) {
        const hit = lastFx2d(fx, (e) => e.k === 'flash' && e.name === 'bumper' + (bi + 1) && tNow >= e.t && tNow < e.until);
        const fixed = reduced || (hit && (hit.still || hit.heldLight));
        if (fixed) fixedCaps |= 1 << bi;
        bumperPulse[bi] = Math.max(hit ? (fixed ? 0.55 : snapFade((tNow - hit.t) / 0.18)) : 0, srchK * 0.4);
      }
      const slingBow = { L: 0, R: 0 }, kbGlow = { L: 0, R: 0 };
      for (const side of ['L', 'R']) {
        const hit = lastFx2d(fx, (e) => e.k === 'flash' && e.name === 'sling' + side && tNow - e.t >= 0 && tNow - e.t < 0.12);
        const fk = reduced ? 0 : Math.max(hit ? Math.sin(((tNow - hit.t) / 0.12) * Math.PI) : 0, srchK * 0.45);
        slingBow[side] = 5.0 * fk;
        const ke = lastFx2d(fx, (e) => e.k === 'kickback' && e.side === side && tNow - e.t >= 0 && tNow - e.t < KICKER.flashS);
        kbGlow[side] = Math.max(ke ? (reduced ? 1 : snapFade((tNow - ke.t) / KICKER.flashS)) : 0, srchK * 0.55);
      }
      const targetHitK = {}, targetHitNames = [];
      for (const name of Object.keys(targetMid)) {
        const hit = lastFx2d(fx, (e) => e.k === 'flash' && e.name === name && tNow - e.t >= 0 && tNow - e.t < 0.25);
        if (hit) { targetHitK[name] = snapFade((tNow - hit.t) / 0.25); targetHitNames.push(name); }
      }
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
      // W6-S4-01: the wanted Row houses' rest pads and gold under-rings (ROW_PAD), under their inserts
      padsDrawn = rowWanted(G);
      for (const i of padsDrawn) {
        const l = rowLamp[i], r = l.size, hw = r * 0.45, [i0, i1] = ROW_PAD.ring, [pa, pc] = ROW_PAD.pad;
        ctx.save(); ctx.translate(X(l.x), Y(l.y)); ctx.rotate(-l.angle);
        ctx.save(); ctx.scale(pa, pc);
        const d = ctx.createRadialGradient(0, 0, 0, 0, 0, r * s);
        d.addColorStop(0, padRgba(ROW_PAD.alpha)); d.addColorStop(0.55, padRgba(ROW_PAD.alpha * 0.7)); d.addColorStop(1, padRgba(0));
        ctx.fillStyle = d; ctx.beginPath(); ctx.arc(0, 0, r * s, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.globalAlpha = ROW_PAD.ringOpacity; ctx.strokeStyle = ROW_PAD.gold; ctx.lineWidth = (i1 - i0) * s;
        const m = (i0 + i1) / 2; ctx.strokeRect((-r - m) * s, (-hw - m) * s, 2 * (r + m) * s, 2 * (hw + m) * s);
        ctx.restore();
      }
      // W2-S5-01: quiet steady outline keyed to the final 1-2 missing Row inserts in open play (separate from active-mode pads)
      const hintMask2d = opts.demo ? 0 : rowOpenHintMask(G);
      if (hintMask2d) {
        const [i0, i1] = ROW_PAD.ring, m = (i0 + i1) / 2;
        for (let i = 0; i < rowLamp.length; i++) if ((hintMask2d >> i) & 1) {
          const l = rowLamp[i], r = l.size, hw = r * 0.45;
          ctx.save(); ctx.translate(X(l.x), Y(l.y)); ctx.rotate(-l.angle);
          ctx.globalAlpha = ROW_HINT_TAG.ringOpacity; ctx.strokeStyle = ROW_HINT_TAG.ring; ctx.lineWidth = (i1 - i0) * s;
          ctx.strokeRect((-r - m) * s, (-hw - m) * s, 2 * (r + m) * s, 2 * (hw + m) * s);
          ctx.restore();
        }
      }
      // lamps
      buildStep();
      const wantedRow = new Set(padsDrawn.map((i) => rowLamp[i].name));
      // over: the insert is drawn over hardware that covers it on the floor (a kickback's insert under its kicker plate), so its plastic is laid too
      const drawLamp = (l, over = false) => {
        const v = lampOn[l.name] || 0;
        ctx.save(); ctx.translate(X(l.x), Y(l.y)); ctx.rotate(-l.angle);
        if (over) { ctx.globalAlpha = 1; ctx.save(); ctx.rotate(l.angle); paintInsert(ctx, l, 0, 0, s, plastic[l.name] ?? paintTints[l.name] ?? PLASTIC_2D.base, plasticBack[l.name] || 0); ctx.restore(); }   // post-wave-6 H3: its plastic as on the floor
        // W6-S4-01: a wanted Row house is lit plastic over its dark pad: at the bottom of its blink it is still 0.84 opaque (it was 0.66 at 0.55, and the pad
        // under it showed through), so it stays 3:1 over every house not wanted at every phase, as in 3D
        // W6-S4-04: an unlit insert is its plastic on the floor (paintPlayfield), nothing over it; a lit one is its colour at `v` over the plastic, and
        // a dim one never under the 3D table's LDR floor (an idle shot arrow at 0.12 is 0.18). It was a dark violet (#3a3442) at 0.25 + 0.75 v over the painting.
        // W6-S4-04 follow-up: a lit level that would read as light as the floor round it is drawn at the passing strength over that range (litAlpha2D); an
        // idle shot arrow keeps its LDR floor (its plastic is set for it) and a wanted Row house its pad
        const a = wantedRow.has(l.name) ? ROW_PAD.lit[0] + ROW_PAD.lit[1] * v : v > 0 && !(l.shape === 'arrow' && v <= IDLE_ARROW + 1e-9) ? litAlpha2D(lampAlpha2D(v), litZone[l.name]) : lampAlpha2D(v);
        const rv = opts.rimOn ? (opts.rimOn[l.name] || 0) : v;
        if (a > 0 || (opts.rim && rv > RIM_LIT)) {   // the rim strokes the insert's outline, so its path is made even when nothing is filled
          ctx.globalAlpha = a; ctx.fillStyle = l.color;
          if (v > 0.5) { ctx.shadowColor = l.color; ctx.shadowBlur = 10 * s; }
          shape(ctx, l.shape, l.size * s);
        }
        if (opts.rim && rv > RIM_LIT) { const w = Math.max(1.5, 2 * s); ctx.shadowBlur = 0; ctx.globalAlpha = 0.92; ctx.lineWidth = w + Math.max(2, 2.2 * s); ctx.strokeStyle = '#0b0a12'; ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = w; ctx.strokeStyle = '#ffffff'; ctx.stroke(); }
        ctx.restore();
        ctx.shadowBlur = 0;
      };
      for (const l of lamps) if (l.group !== 'kick') drawLamp(l);
      const run = chaseStates(G, opts.reduced);   // the light from the tower to the lock a ramp lit
      if (run) chasePath(lamps).forEach(([x, y], i) => { if (!run[i]) return; ctx.globalAlpha = run[i]; ctx.fillStyle = '#ffc94a'; ctx.beginPath(); ctx.arc(X(x), Y(y), 5 * s, 0, Math.PI * 2); ctx.fill(); });
      ctx.globalAlpha = 1;
      const lbl = ensureLabels();
      if (lbl) ctx.drawImage(lbl, ox, oy);
      const th = thermal(springHeat(G));   // W3-S2-02: the springs' colour, teal at 100 F to white-gold at 143 F, as on the 3D table (the bumpers and their hit rings)
      lastMarkSt = landmarkState2D(opts.demo ? null : G, lampOn, tNow, reduced);
      Object.assign(dyn2d, { slingBow, targetHitK, kbGlow, bumperPulse, fixedCaps, reduced, drops: G.w.drops, th: th, marks: lastMarkSt });
      drawRails(X, Y, dyn2d);
      // W6-S4-04 follow-up: a kickback's insert sits on its kicker plate, which covered it (the plate's brass read as the insert, 1.4:1 to the floor)
      for (const l of lamps) if (l.group === 'kick') drawLamp(l, true);
      ctx.globalAlpha = 1;
      drawToys(X, Y, dyn2d);
      // W2-S5-02: steady dark-backed scoop throat contour when Valley collect is armed (visible at every blink trough, rim OFF, grayscale, reduced motion)
      collectDrawn = !opts.demo && !!vapHole && valleyCollectArmed(G);
      if (collectDrawn) {
        const V = VALLEY_COLLECT_RING, cx = X(vapHole.x), cy = Y(vapHole.y);
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = V.dark; ctx.lineWidth = Math.max(3, (V.rOut - V.rIn) * s);
        ctx.beginPath(); ctx.arc(cx, cy, (vapHole.r + (V.rIn + V.rOut) / 2) * s, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = V.light; ctx.lineWidth = Math.max(1.6, (V.rMid2 - V.rMid) * s);
        ctx.beginPath(); ctx.arc(cx, cy, (vapHole.r + (V.rMid + V.rMid2) / 2) * s, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      // W4-S1-04: sim-anchored saucer anticipation on flat 2D — compute active prep per hole keyed by held ball ID (drawn over held-ball highlight rim and under free balls)
      const animT = !opts.clocked && opts.simT != null ? opts.simT : tNow;
      const kpAgeOf = (e) => (!opts.clocked && e.startT != null && opts.simT != null ? opts.simT - e.startT : tNow - e.t);
      const holeKp = {};
      for (const h of T.holes) {
        const kp = activeKickPrep(G, fx, h.name, kpAgeOf);
        holeKp[h.name] = kp;
        const dur = kp ? (kp.dur ?? 0.16) : 0.16;
        const kpU = kp ? (reduced ? 0.8 : Math.min(1, Math.max(0, kpAgeOf(kp) / dur))) : 0;
        holeGlow2d[h.name] = kp ? +(Math.min(1, 0.95 * kpU)).toFixed(3) : 0;
        const st = holePrep2d[h.name];
        st.active = !!kp; st.ball = kp ? (kp.ball ?? null) : null; st.u = +kpU.toFixed(3); st.steady = !!kp && reduced;
      }
      // W2-P-N02: steady dark-backed nested arrow detail on both rescue holes while multiballRescueActive(G) holds (independent of rim/phase/motion)
      rescueDrawn = !opts.demo && rescueLamps.length > 0 && multiballRescueActive(G);
      if (rescueDrawn) {
        const R = RESCUE_MARK;
        for (const l of rescueLamps) {
          ctx.save(); ctx.translate(X(l.x), Y(l.y)); ctx.rotate(-l.angle);
          ctx.globalAlpha = 1; ctx.lineJoin = 'round';
          shapePath(ctx, 'arrow', l.size * ((R.innerKey[0] + R.outerKey[1]) / 2) * s);
          ctx.strokeStyle = R.dark; ctx.lineWidth = Math.max(2.6, (R.outerKey[1] - R.innerKey[0]) * l.size * s); ctx.stroke();
          shapePath(ctx, 'arrow', l.size * ((R.band[0] + R.band[1]) / 2) * s);
          ctx.strokeStyle = R.light; ctx.lineWidth = Math.max(1.4, (R.band[1] - R.band[0]) * l.size * s); ctx.stroke();
          ctx.restore();
        }
      }
      // W4-S1-03: the Central Ave spinner turns when it is hit and settles hanging straight (still under reduced motion), as in 3D
      {
        const fx2 = opts.effects || [], tn = opts.t || 0, vdt2 = lastT2d == null ? 0 : Math.min(0.1, Math.max(0, tn - lastT2d)) * (opts.timeScale ?? 1);
        if (lastT2d != null && tn < lastT2d) { spin2d.angle = spin2d.vel = 0; }
        lastT2d = tn;
        for (const e of fx2) if (e.k === 'spin' && !e.used2d) { e.used2d = true; spin2d.vel += e.n * 3.5 * (e.dir || 1); }
        if (opts.reduced) spin2d.angle = spin2d.vel = 0; else spinnerStep(spin2d, vdt2);
        if (spinTrig) {
          const d = SPINNER_2D.plate * Math.sin(spin2d.angle);
          ctx.strokeStyle = PALETTE_2D.wall; ctx.lineWidth = Math.max(1, 1.2 * s);
          ctx.beginPath(); ctx.moveTo(X(spinTrig.ax), Y(spinTrig.ay)); ctx.lineTo(X(spinTrig.bx), Y(spinTrig.by)); ctx.stroke();
          if (Math.abs(d) > 0.3) {
            ctx.fillStyle = SPINNER_2D.color; ctx.strokeStyle = SPINNER_2D.edge; ctx.lineWidth = Math.max(1, 0.8 * s);
            ctx.beginPath(); ctx.moveTo(X(spinTrig.ax + 3), Y(spinTrig.ay)); ctx.lineTo(X(spinTrig.bx - 3), Y(spinTrig.by)); ctx.lineTo(X(spinTrig.bx - 3), Y(spinTrig.by + d)); ctx.lineTo(X(spinTrig.ax + 3), Y(spinTrig.ay + d)); ctx.closePath(); ctx.fill(); ctx.stroke();
          } else { ctx.strokeStyle = SPINNER_2D.edge; ctx.lineWidth = Math.max(1.5, 2 * s); ctx.beginPath(); ctx.moveTo(X(spinTrig.ax + 3), Y(spinTrig.ay)); ctx.lineTo(X(spinTrig.bx - 3), Y(spinTrig.by)); ctx.stroke(); }
        }
      }
      if (opts.debug) for (const t of T.triggers) { ctx.strokeStyle = t.layer ? '#fff' : '#2ec4b6'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(X(t.ax), Y(t.ay)); ctx.lineTo(X(t.bx), Y(t.by)); ctx.stroke(); ctx.setLineDash([]); }
      // plunger (W4-S4-12 / W3-P-N03: shared interp.plungerPull from main.js + 120 ms release rebound; compressing coil behind tip)
      const p = G.w.plunger;
      const hitPl = lastFx2d(fx, (e) => e.k === 'plungerHit' && tNow - e.t >= 0 && tNow - e.t < PLUNGER_ANIM.reboundDur);
      let visPull = interp.plungerPull != null ? interp.plungerPull : (interp.cancelPull || p.pull);
      if (visPull === 0 && p.pull === 0 && !p.holding && !reduced && hitPl) {
        const ha = tNow - hitPl.t;
        visPull = PLUNGER_ANIM.reboundAmp * Math.exp(-20 * ha) * Math.abs(Math.sin(ha * 52));
      }
      visPull = Math.max(0, Math.min(p.maxPull, visPull));
      lastPlungerVis = visPull;
      lastPlungerGeom = flatPlungerGeom(p, visPull, s / Math.max(1, dpr));
      drawPlunger(X, Y, lastPlungerGeom);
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
      // W4-S3-02 / W4-S3-04: consume single arbitrated accent list (<=2 distinct switch accents, sole expanding peak ring)
      // W1-S5-03: reflect localized impact light onto adjacent static metal rails and nearby steel balls (clipped to metal edges, settled with source)
      let vfxActive = 0, vfxRings = 0, vfxAt = null;
      spills2d.length = 0; seenSw2d.length = 0; spillRails2d.length = 0;
      const accents2d = opts.accents || arbitrateAccents(fx, tNow, reduced);
      if (accents2d.length) {
        ctx.save();
        for (let ai = 0; ai < accents2d.length; ai++) {
          const item = accents2d[ai], e = item.e, age = tNow - e.t, sp = age >= 0 && impactSpec(e, th);
          if (!sp || age >= sp[0]) continue;
          const [dur, col, kind] = sp, isClimax = kind === 1, isKb = kind === 2, isFlash = kind === 0, isPeak = item.role === 'peak';
          const pos = effectPos(e);
          if (!pos) continue;
          const u = age / dur, k = snapFade(u), ex = snapOut(u), gain = isPeak ? 1 : 0.72;
          vfxActive++;
          if (!vfxAt) vfxAt = [+pos.x.toFixed(1), +pos.y.toFixed(1)];
          if (spills2d.length < 6) {
            spills2d.push({ x: pos.x, y: pos.y, col, k: k * gain, sw: e.sw || e.name || null });
            const near = nearRailsAt(pos.x, pos.y);
            if (near.length) {
              ctx.lineCap = 'round';
              const d0 = near[0].d || 0;
              for (let ni = 0; ni < near.length; ni++) {
                const m = near[ni], att = ni === 0 ? 1 : Math.max(0.3, 0.58 - (m.d - d0) / 140);
                const a1 = (reduced ? 0.26 : 0.38) * k * gain * att, a2 = (reduced ? 0.18 : 0.28) * k * gain * att;
                ctx.beginPath(); ctx.moveTo(X(m.ax), Y(m.ay)); ctx.lineTo(X(m.bx), Y(m.by));
                ctx.strokeStyle = col; ctx.globalAlpha = a1; ctx.lineWidth = Math.max(1.2, Math.min(m.sg.r * 2, 4.4) * s); ctx.stroke();
                ctx.strokeStyle = '#fff8e6'; ctx.globalAlpha = a2; ctx.lineWidth = Math.max(0.8, 1.1 * s); ctx.stroke();
                spillRails2d.push([+m.mx.toFixed(1), +m.my.toFixed(1), +a1.toFixed(3)]);
              }
            }
          }
          // Segment flare for targets (with recoiled core) and slingshots (following bowed rubber curve)
          const tgName = isFlash ? e.name : e.sw;
          if (tgName && targetMid[tgName]) {
            const sg = targetMid[tgName].seg, rec = reduced ? 0 : 2.2 * k, nx = sg.ny < 0 ? -sg.nx : sg.nx, ny = sg.ny < 0 ? -sg.ny : sg.ny;
            const x0 = X(sg.ax + nx * rec), y0 = Y(sg.ay + ny * rec), x1 = X(sg.bx + nx * rec), y1 = Y(sg.by + ny * rec);
            ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
            ctx.strokeStyle = col; ctx.globalAlpha = 0.92 * k; ctx.lineWidth = Math.max(2.5, (sg.r * 2 + 5) * s); ctx.stroke();
            ctx.strokeStyle = '#fff8e0'; ctx.globalAlpha = 0.85 * k; ctx.lineWidth = Math.max(1.2, 2.2 * s); ctx.stroke();
          } else if (isFlash && e.name && slingSegByName[e.name]) {
            const sl = slingSegByName[e.name], sg = sl.seg, bow = slingBow[sl.side] || 0;
            const mx = sl.mx + sl.nx * bow * 2, my = sl.my + sl.ny * bow * 2;
            ctx.beginPath(); ctx.moveTo(X(sg.ax), Y(sg.ay));
            if (bow > 0.05) ctx.quadraticCurveTo(X(mx), Y(my), X(sg.bx), Y(sg.by)); else ctx.lineTo(X(sg.bx), Y(sg.by));
            ctx.strokeStyle = col; ctx.globalAlpha = 0.88 * k; ctx.lineWidth = Math.max(2.5, (sg.r * 2 + 5.5) * s); ctx.stroke();
            ctx.strokeStyle = '#fff4d2'; ctx.globalAlpha = 0.75 * k; ctx.lineWidth = Math.max(1, 2 * s); ctx.stroke();
          } else if (isKb && !reduced) {
            // W4-S2-05: upward outlane solenoid impulse streak on kickback
            ctx.strokeStyle = '#7dde7a'; ctx.globalAlpha = 0.85 * k; ctx.lineWidth = Math.max(2, 4.5 * s);
            ctx.beginPath(); ctx.moveTo(X(pos.x), Y(pos.y)); ctx.lineTo(X(pos.x), Y(pos.y + 42 * ex)); ctx.stroke();
          }
          // Soft flash glow at exact impact site (steady-only under reduced motion); keep bumper caps & dark hole mouths unwashed via outer halo (W3-S5-07 / W4-S3-03 / CD-WF3-13)
          const swKey = e.sw || e.hole || e.name || '';
          const isBump = /^bumper/.test(swKey), isHole = swKey === 'lock' || swKey === 'vapors' || !!e.hole;
          const baseR = isClimax ? (isBump ? 27 : isHole ? 24 : 38) : isKb ? 26 : isBump ? 26 : isHole ? 21 : 18;
          if (isBump || isHole) {
            ctx.strokeStyle = col; ctx.globalAlpha = (isClimax ? 0.5 : 0.42) * k * gain; ctx.lineWidth = Math.max(2, (isClimax ? 7.5 : 6.5) * s);
            ctx.beginPath(); ctx.arc(X(pos.x), Y(pos.y), baseR * (reduced ? 1.08 : 1.04 + 0.32 * ex) * s, 0, Math.PI * 2); ctx.stroke();
          } else {
            ctx.fillStyle = col; ctx.globalAlpha = (isClimax ? 0.45 : 0.35) * k * gain;
            ctx.beginPath(); ctx.arc(X(pos.x), Y(pos.y), baseR * (reduced ? 1 : 0.75 + 0.55 * ex) * s, 0, Math.PI * 2); ctx.fill();
          }
          if (!reduced && isPeak) {
            vfxRings++;
            ctx.strokeStyle = col; ctx.globalAlpha = (isClimax ? 0.9 : 0.8) * k; ctx.lineWidth = Math.max(1.5, (isClimax ? 3.2 : 2.4) * s);
            ctx.beginPath(); ctx.arc(X(pos.x), Y(pos.y), (baseR * (isBump || isHole ? 1.02 : 0.7) + baseR * 1.15 * ex) * s, 0, Math.PI * 2); ctx.stroke();
          }
        }
        ctx.restore();
      }
      lastSpillCount = spills2d.length;
      lastVfx = {
        active: vfxActive, rings: vfxRings, lastAt: vfxAt,
        peaks: spills2d.map((p) => [+p.x.toFixed(1), +p.y.toFixed(1), +p.k.toFixed(3), p.sw]),
        spin: { angle: +spin2d.angle.toFixed(4), vel: +spin2d.vel.toFixed(4) },
        plungerVisPull: +lastPlungerVis.toFixed(2),
        shake: [+shx.toFixed(3), +shy.toFixed(3)],
        bumperPulse: bumperPulse.map((v) => +v.toFixed(3)),
        slingKick: [+slingBow.L.toFixed(3), +slingBow.R.toFixed(3)],
        targetHits: targetHitNames,
        kickback: [+kbGlow.L.toFixed(3), +kbGlow.R.toFixed(3)],
      };
      // W6-S4-03 / W2-S5-01: live houses' name tags (active modes) and quiet open-play hint tags (final 1-2 missing houses), under the balls
      const liveMask = opts.demo ? 0 : rowLiveMask(G);
      const hintMask = liveMask ? 0 : hintMask2d;
      const tagMask = liveMask | hintMask;
      tagsLiveMask = liveMask; tagsHintMask = hintMask;
      if (tagMask) drawTags(tagMask, X, Y, !liveMask && !!hintMask);
      tagsShown = tagMask ? tags2d.list : [];
      // balls & split apron (W3-S3-03: recessed dark drain throat -> sinking balls (y < 63) -> enamel shoulders/front sill/brass lip -> exposed balls (y >= 63) -> overpass -> upper balls)
      let rims = 0, ghosts = 0;
      lastDrainBalls = 0;
      const nB = interp.balls.length, rimColors = opts.highlight ? new Array(nB) : [], rimOpacity = opts.highlight ? new Array(nB) : [], trailPts = new Array(nB);
      for (const id of trails2d.keys()) if (!interp.balls.some((q) => q.id === id)) trails2d.delete(id);
      for (const id of saucer2d.keys()) if (!interp.balls.some((q) => q.id === id)) saucer2d.delete(id);
      // W4-S1-04: per-ball saucer presentation (85 ms ease-in + -5.5 mm drop + centered contact shadow, Full micro-rattle + 70 ms pop)
      const ballPoses = new Array(nB);
      lastBalls2d = new Array(nB);
      for (let bi = 0; bi < nB; bi++) {
        const b = interp.balls[bi], wb = G.w.balls.find((q) => q.id === b.id);
        let st = saucer2d.get(b.id);
        if (!st) { st = { wasHeld: false, heldAt: -10, fromX: b.x, fromY: b.y, lastX: b.x, lastY: b.y, popAt: -10 }; saucer2d.set(b.id, st); }
        if (st.heldAt > animT + 0.05) st.heldAt = animT;
        if (st.popAt > animT + 0.05) st.popAt = -10;
        if (b.held && !st.wasHeld) {
          st.wasHeld = true;
          st.heldAt = !opts.clocked && wb && wb.held && wb.held.since != null ? Math.min(animT, wb.held.since) : animT;
          const near = Math.hypot(st.lastX - b.x, st.lastY - b.y) < 35;
          st.fromX = near ? st.lastX : b.x; st.fromY = near ? st.lastY : b.y;
        } else if (!b.held && st.wasHeld) {
          st.wasHeld = false; st.popAt = animT;
        }
        let rx = b.x, ry = b.y, rz = BALL_R + b.z, sinkU = 0;
        if (b.held) {
          const eu = reduced ? 1 : Math.min(1, Math.max(0, animT - st.heldAt) / SAUCER_ANIM.easeDur);
          sinkU = 1 - Math.pow(1 - eu, 3);
          rx = st.fromX + (b.x - st.fromX) * sinkU;
          ry = st.fromY + (b.y - st.fromY) * sinkU;
          rz -= SAUCER_ANIM.drop * sinkU;
          const hName = wb && wb.held ? G.T.swName[wb.held.sw] : null;
          const kp = !reduced && hName ? holeKp[hName] : null;
          if (kp && (kp.ball == null || kp.ball === b.id)) {
            const kpAge = kpAgeOf(kp), kpU = Math.min(1, Math.max(0, kpAge / (kp.dur ?? 0.16)));
            const amp = SAUCER_ANIM.rattle * (0.35 + 0.65 * kpU);
            rx += Math.sin(kpAge * 170) * amp;
            ry += Math.cos(kpAge * 145) * amp * 0.7;
            rz += 0.6 * kpU;
          }
        } else if (!reduced && animT - st.popAt >= 0 && animT - st.popAt < SAUCER_ANIM.popDur) {
          rz += SAUCER_ANIM.popZ * Math.sin(((animT - st.popAt) / SAUCER_ANIM.popDur) * Math.PI);
        }
        st.lastX = b.x; st.lastY = b.y;
        const shScale = b.held ? 1 - sinkU : 1;
        const shadowOff = +(0.2 * shScale).toFixed(4);
        ballPoses[bi] = { rx, ry, rz, sinkU, shScale };
        lastBalls2d[bi] = { id: b.id, held: !!b.held, x: +rx.toFixed(2), y: +ry.toFixed(2), z: +rz.toFixed(2), sinkU: +sinkU.toFixed(3), shadowOff };
      }
      const threat = opts.highlight && exposedReturn(interp.balls, shooterExit);
      const drawBall = (b, bi, drop = 0) => {
        const pose = ballPoses[bi], sinkU = pose.sinkU, shScale = pose.shScale;
        const depthU = drop > 0 ? Math.min(1, drop / APRON.trough.drop) : 0;
        const r = BALL_R * s * (drop > 0 ? 1 - 0.16 * depthU : b.held ? 1 - 0.08 * sinkU : 1 + (pose.rz - BALL_R) / 400), bx = X(pose.rx), by = Y(pose.ry);
        let tr = trails2d.get(b.id);
        if (!tr) { tr = { x: new Float32Array(TRAIL_RING), y: new Float32Array(TRAIL_RING), head: 0, len: 0 }; trails2d.set(b.id, tr); }
        if (b.held || b.seated) {
          tr.len = 0; tr.head = 0;
        } else if (tr.len === 0) {
          tr.x[0] = b.x; tr.y[0] = b.y; tr.head = 0; tr.len = 1;
        } else {
          const dist = Math.hypot(b.x - tr.x[tr.head], b.y - tr.y[tr.head]);
          if (dist > 120) { tr.x[0] = b.x; tr.y[0] = b.y; tr.head = 0; tr.len = 1; }
          else if (dist >= 1.5) { tr.head = (tr.head + 1) % TRAIL_RING; tr.x[tr.head] = b.x; tr.y[tr.head] = b.y; if (tr.len < TRAIL_RING) tr.len++; }
        }
        const bPts = [];
        if (opts.highlight) {   // the Ball highlight setting: threat-tinted rim glow and 6-sample position-history trail (none under reduced motion)
          rims++;
          const sp = Math.hypot(b.vx || 0, b.vy || 0), tk = opts.reduced || b.held ? 0 : Math.min(1, Math.max(0, (sp - 400) / 2600));
          const avail = tr.len > 1 ? tr.len - 1 : 0;
          for (let k = avail - 1; k >= 0 && tk > 0; k--) {
            const slot = (tr.head - (k + 1) + TRAIL_RING) % TRAIL_RING;
            const px = tr.x[slot], py = tr.y[slot];
            ghosts++;
            bPts.push([+px.toFixed(1), +py.toFixed(1)]);
            ctx.globalAlpha = 0.34 * tk * (1 - k / (TRAIL_GHOSTS + 0.6));
            ctx.fillStyle = '#dfe8ff';
            ctx.beginPath(); ctx.arc(X(px), Y(py), r * (1.0 - (k + 1) * 0.11), 0, Math.PI * 2); ctx.fill();
          }
          const rimCol = nB >= 2 && !b.held ? (b === threat ? '#ffd080' : '#cfe4ff') : '#fff1d0';
          rimColors[bi] = rimCol; rimOpacity[bi] = RIM_2D;
          ctx.globalAlpha = RIM_2D * (1 - 0.6 * depthU);
          ctx.strokeStyle = rimCol; ctx.lineWidth = r * 0.35; ctx.beginPath(); ctx.arc(bx, by, r * 1.3, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
        }
        trailPts[bi] = bPts;
        // W1-S5-03 / W3-S3-03 / W4-S1-04: grounded contact shadow matched to layer (easing toward cup center while held, fading into recessed drain throat when drop > 0) + clipped chrome steel sphere
        const g = ctx, T2 = Math.PI * 2, wL = b.layer === 4, rL = b.layer === 2;
        const sx = wL ? X(pose.rx + b.z * 0.24) : bx + r * (rL ? 0.16 : 0.12 * shScale), sy = wL ? Y(pose.ry - b.z * 0.16) : by + r * (rL ? 0.18 : 0.16 * shScale);
        const sa = wL ? Math.max(0.18, 0.52 * (1 - b.z / 110)) : rL ? 0.34 : drop > 0 ? 0.58 * Math.max(0, 1 - drop / 6) : 0.58 + 0.18 * sinkU;
        const sr = wL ? 0.92 : rL ? 1.02 : 1.06 - 0.14 * sinkU;
        const el = (c, x0, y0, rx, ry, rot = 0) => { g.fillStyle = c; g.beginPath(); g.ellipse(x0, y0, rx, ry, rot, 0, T2); g.fill(); };
        if (sa > 0.01) el(`rgba(4,3,10,${sa.toFixed(3)})`, sx, sy, r * sr, r * (sr - 0.1));
        const gg = g.createRadialGradient(bx - r * 0.22, by - r * 0.24, r * 0.08, bx, by, r);
        gg.addColorStop(0, '#fff'); gg.addColorStop(0.45, '#dde3ec'); gg.addColorStop(0.8, '#7a8394'); gg.addColorStop(1, '#333846');
        g.fillStyle = gg; g.beginPath(); g.arc(bx, by, r, 0, T2); g.fill();
        el('#0c0d16bd', bx, by + r * 0.42, r * 0.78, r * 0.2, -0.1);
        el('#d2b99438', bx + r * 0.04, by + r * 0.72, r * 0.44, r * 0.12);
        for (const sp of spills2d) {
          const d = Math.hypot(sp.x - pose.rx, sp.y - pose.ry);
          if (d > 130) continue;
          const a = Math.atan2(pose.ry - sp.y, sp.x - pose.rx);
          g.strokeStyle = sp.col; g.globalAlpha = 0.55 * (1 - d / 130) * sp.k; g.lineWidth = Math.max(1, r * 0.24);
          g.beginPath(); g.arc(bx, by, r * 0.78, a - 0.55, a + 0.55); g.stroke();
        }
        g.globalAlpha = 1;
        if (sinkU > 0 && depthU === 0) {
          g.fillStyle = `rgba(6,5,12,${(0.18 * sinkU).toFixed(3)})`;
          g.beginPath(); g.arc(bx, by, r, 0, T2); g.fill();
        }
        el('#fff', bx - r * 0.28, by - r * 0.3, r * 0.24, r * 0.16, -0.5);
        if (depthU > 0) {
          g.fillStyle = `rgba(6,5,12,${(0.62 * depthU).toFixed(3)})`;
          g.beginPath(); g.arc(bx, by, r, 0, T2); g.fill();
        }
        g.strokeStyle = '#0a0912d1'; g.lineWidth = Math.max(0.9, r * 0.12);
        g.beginPath(); g.arc(bx, by, r, 0, T2); g.stroke();
      };
      drawApronThroat(X, Y);
      for (let bi = 0; bi < nB; bi++) {
        const b = interp.balls[bi];
        if (b.layer !== 1 || b.held) continue;
        const drop = drainDropZ(b.x, b.y, T.drainY);
        if (drop > 0) { lastDrainBalls++; drawBall(b, bi, drop); }
      }
      drawApronCover(X, Y);
      if (threat) returnArcs(ctx, X(threat.x), Y(threat.y), BALL_R * s);
      for (let bi = 0; bi < nB; bi++) {
        const b = interp.balls[bi];
        if (b.layer === 1 && b.held) drawBall(b, bi, 0);
      }
      // W4-S1-04: bold dark-backed release-side lip crescent & directional chevron on ONLY the occupied about-to-release hole (over held-ball highlight rim, under free balls, dark cup & Arlington entrance untouched)
      for (const h of T.holes) {
        const kp = holeKp[h.name];
        if (!kp) continue;
        const kpU = holePrep2d[h.name].u, cx = X(h.x), cy = Y(h.y), ca = -h.kickAngle;
        const ux = Math.cos(h.kickAngle), uy = Math.sin(h.kickAngle), px = -uy, py = ux;
        const span = reduced ? 0.86 : 0.68 + 0.28 * kpU;
        const rArc = (h.r + 5.2) * s;
        const rIn = h.r + 4.4, rMid = h.r + 6.4, tipR = h.r + (reduced ? 14.0 : 11.2 + 3.6 * kpU), hw = reduced ? 7.4 : 6.4 + 1.6 * kpU;
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        if (!reduced) {
          ctx.strokeStyle = '#ffae42'; ctx.globalAlpha = 0.5 * kpU; ctx.lineWidth = Math.max(3.2, 6.4 * s);
          ctx.beginPath(); ctx.arc(cx, cy, (h.r + 6.4 + 2.6 * kpU) * s, ca - 0.96, ca + 0.96); ctx.stroke();
        }
        ctx.strokeStyle = '#08060e'; ctx.globalAlpha = 0.96; ctx.lineWidth = Math.max(3.2, 4.4 * s);
        ctx.beginPath(); ctx.arc(cx, cy, rArc, ca - span, ca + span); ctx.stroke();
        ctx.strokeStyle = '#fffbe0'; ctx.globalAlpha = reduced ? 0.98 : 0.84 + 0.16 * kpU; ctx.lineWidth = Math.max(1.8, 2.5 * s);
        ctx.beginPath(); ctx.arc(cx, cy, rArc, ca - span, ca + span); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(X(h.x + ux * rIn - px * hw), Y(h.y + uy * rIn - py * hw));
        ctx.lineTo(X(h.x + ux * tipR), Y(h.y + uy * tipR));
        ctx.lineTo(X(h.x + ux * rIn + px * hw), Y(h.y + uy * rIn + py * hw));
        ctx.lineTo(X(h.x + ux * rMid), Y(h.y + uy * rMid));
        ctx.closePath();
        ctx.strokeStyle = '#08060e'; ctx.globalAlpha = 0.98; ctx.lineWidth = Math.max(2.6, 3.6 * s); ctx.stroke();
        ctx.fillStyle = '#fffbe0'; ctx.globalAlpha = reduced ? 0.98 : 0.86 + 0.14 * kpU; ctx.fill();
        ctx.restore();
      }
      for (let bi = 0; bi < nB; bi++) {
        const b = interp.balls[bi];
        if (b.layer !== 1 || b.held) continue;
        if (drainDropZ(b.x, b.y, T.drainY) > 0) continue;
        drawBall(b, bi, 0);
      }
      if (gateOpen(interp.balls)) { gateAng = GATE.open; gateFall.at = -1; }
      else if (reduced || !gateAng) { gateAng = 0; gateFall.at = -1; }
      else { if (gateFall.at < 0 || tNow < gateFall.at) { gateFall.at = tNow; gateFall.from = gateAng; } const a = tNow - gateFall.at; gateAng = a >= 0.6 ? 0 : gateFall.from * Math.exp(-GATE.closeRate * a); }
      drawOverpass(X, Y, gateAng);
      for (let bi = 0; bi < nB; bi++) if (interp.balls[bi].layer === 2) drawBall(interp.balls[bi], bi, 0);
      for (let bi = 0; bi < nB; bi++) if (interp.balls[bi].layer > 2) drawBall(interp.balls[bi], bi, 0);
      drawGlassCorners(X, Y);
      ctx.restore();
      lastHl = { rims, ghosts, floorDark: opts.highlight ? FLOOR_DARK : 0, rimColors, rimOpacity, trailPts, returnId: threat?.id ?? null };
      const drawDt = performance.now() - drawT0; perf2d.drawMs = drawDt; if (drawDt > perf2d.drawMaxMs) perf2d.drawMaxMs = drawDt;
    },
  };
  return view;
}
