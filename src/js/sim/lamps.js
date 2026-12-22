// Playfield inserts (lamps): where each one sits, its shape and colour, and its brightness from the rules state.
// Shape carries meaning as well as colour (colourblind-safe): arrows = shots, circles = progress, stars = awards,
// rectangles = targets, triangles = multiplier. Pure function of the game state, so tests can read lamp states.
import { VAP, RAMP, CX, BATHHOUSES, BANKS, BANK_PTS } from './table-spa-city.js';
import { MODES, nextModeIndex, kickbacksLeft, SOAK, lockCounts, valleyCollectArmed, multiballRescueActive } from './rules.js';

const C = { gold: '#ffc94a', red: '#ff4a3d', blue: '#4fc3ff', teal: '#3fe0c5', coral: '#ff7a5c', white: '#fff4dc', green: '#7dde7a', violet: '#c48cff' };

function vapAxis() {
  const fx = 2 * CX - 147.5 - 30, fy = 110;
  let ux = fx - VAP.x, uy = fy - VAP.y; const L = Math.hypot(ux, uy); return [ux / L, uy / L];
}

export function buildLamps() {
  const L = [];
  const add = (name, x, y, shape, color, o = {}) => L.push({ name, x, y, shape, color: C[color] || color, size: o.size || 9, angle: o.angle || 0, group: o.group || name, label: o.label || '' });
  // shot arrows
  const [dx, dy] = RAMP.d;
  add('arrowRamp', RAMP.E0[0] - dx * 52, RAMP.E0[1] - dy * 52, 'arrow', 'gold', { angle: Math.atan2(dy, dx), size: 22 });
  add('arrowOrbit', 92, 506, 'arrow', 'blue', { angle: Math.atan2(0.85, -0.53), size: 22 });
  add('arrowReserve', 400, 700, 'arrow', 'teal', { angle: Math.atan2(1, 0.1), size: 17 });
  const [ux, uy] = vapAxis();
  add('arrowVapors', VAP.x + ux * 48, VAP.y + uy * 48, 'arrow', 'coral', { angle: Math.atan2(-uy, -ux), size: 21 });
  add('arrowLock', CX, 652, 'arrow', 'red', { angle: Math.PI / 2, size: 18 });
  // progress lamps beside the arrows
  for (let i = 0; i < 3; i++) add('tower' + i, RAMP.E0[0] - dx * (78 + i * 15) + 14, RAMP.E0[1] - dy * (78 + i * 15) - 6, 'circle', 'gold', { size: 5, group: 'tower' });
  for (let i = 0; i < 3; i++) add('lockLamp' + i, CX - 14 + i * 14, 628, 'circle', 'red', { size: 4.5, group: 'locks' });
  for (let i = 0; i < 3; i++) add('fifth' + i, 36, 612 + i * 18, 'circle', 'blue', { size: 4.5, group: 'fifth' });
  // bathhouse target inserts: in front of each target face along the bank normal (Superior sits below its foot micro-plate)
  BANKS.forEach(([a, b, off], k) => {
    const pts = BANK_PTS[k], Lc = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let nx = -(b[1] - a[1]) / Lc, ny = (b[0] - a[0]) / Lc; if (ny > 0) { nx = -nx; ny = -ny; }
    for (let i = 0; i < 4; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      const d = off + i === 0 ? 27 : off + i === 1 ? 21 : 18;
      const frac = off + i === 1 ? 0.58 : off + i === 3 ? 0.62 : 0.5;
      add('bh' + BATHHOUSES[off + i], p0[0] + (p1[0] - p0[0]) * frac + nx * d, p0[1] + (p1[1] - p0[1]) * frac + ny * d, 'rect', '#ffcf8a', { size: 7, angle: Math.atan2(p1[1] - p0[1], p1[0] - p0[0]), group: 'row' });
    }
  });
  // S·P·A lane lamps
  [['laneS', 356], ['laneP', 396], ['laneA', 436]].forEach(([n, x]) => add(n, x, 935, 'circle', 'gold', { size: 7, group: 'spa' }));
  // bonus multiplier (triangles) and shoot again
  ['2', '3', '4', '5'].forEach((k, i) => add('bonus' + k + 'x', CX - 45 + i * 30, 262, 'triangle', 'gold', { size: 8, group: 'bonusx', label: k + 'X' }));
  add('shootAgain', CX, 178, 'star', 'red', { size: 11 });
  // mode lamps: an arc in the middle of the field
  MODES.forEach((m, i) => { const a = Math.PI * (0.16 + 0.68 * (i / 5)); add('mode' + i, CX - Math.cos(a) * 92, 380 + Math.sin(a) * 52, 'circle', 'violet', { size: 9, group: 'modes', label: m.short }); });
  add('wizard', CX, 470, 'star', 'white', { size: 17 });
  add('extraBall', VAP.x + ux * 170 + 10, VAP.y + uy * 170, 'star', 'green', { size: 8 });
  add('grandSoak', VAP.x + ux * 166 - 16, VAP.y + uy * 166 + 4, 'circle', 'teal', { size: 6 });
  // spring temperature: 5 segments rising beside the bumpers (clear above moved Vapors marquee)
  for (let i = 0; i < 5; i++) add('temp' + i, 92, 848 + i * 19, 'rect', i < 3 ? 'coral' : 'red', { size: 6, group: 'temp' });
  // the kickbacks (W2-S3-03): a star in each outlane under its switch, lit while this side still gives the ball back (a star, like Shoot Again)
  [['kickL', 31], ['kickR', 2 * CX - 31]].forEach(([n, x]) => add(n, x, 260, 'star', 'green', { size: 8, group: 'kick' }));
  return L;
}

// An armed kickback's lamp (W2-S3-03): a state to know, under the shots and awards it must not outshine.
export const KICK = 0.6;

// Reduced motion: nothing blinks or sweeps. A lamp that would blink is steady at full, one with nothing to say sits at `idle`. Where a
// blink was all that set "the one now" apart from "already done", the done one steps back (`won`, `done`) or the next one waits at `next`.
export const CALM = { idle: 0.12, next: 0.5, won: 0.5, done: 0.25 };
// An idle shot arrow (W2-S1-01): every shot stays readable at this floor, the same in both motions. It was 0.35 in full motion, which the
// 3D table drew at 1.1 (HDR), just under the bloom, so five idle arrows competed with the lit ones and the Row's inserts.
export const IDLE_ARROW = CALM.idle;

// A light show in play (W2-P-N05) is a flourish under the live inserts: for SHOW_SECS (rules.js) the pattern sweeps, at `max` at most, over
// the groups that name neither a shot to make nor an award. Every insert the rules light is never dimmer than without the show, and a lit
// shot or target is steady at full while it runs. (It used to take over every insert for 1.5 to 3 s.)
export const SHOW = { max: 0.45, groups: ['tower', 'fifth', 'spa', 'row', 'temp'] };
/** Whether a show may sweep over this insert now: the Row and the S, P, A lanes are left alone while they are what to aim at. */
function swept(G, l) {
  if (!SHOW.groups.includes(l.group)) return false;
  if (l.group === 'row') return !(G.mb && G.mb.kind === 'soak') && !(G.mode && (G.mode.id === 'soak' || (G.mode.id === 'raid' && G.mode.phase === 1)));
  return l.group !== 'spa' || !offeringSkill(G);
}
const offeringSkill = (G) => G.ball.inLane || G.ball.skillUntil > G.t;

// W6-S4-01: a Row house a mode or Grand Soak wants (rowWanted) blinks between 1 and `lo` at the strobe ceiling (3 Hz, as every 'fast' lamp), never
// down into the dark the houses it does not want sit in: it blinked 1 to 0.15, so in the trough a wanted 7 mm insert could not be told from an
// unwanted one at 0 for half of every cycle. Under reduced motion it is steady at 1, and Bathhouse Soak's last-second warning holds it at `lo`
// (it stepped back to CALM.next) instead of blinking. While a mode asks for houses, a house it does not want that the Row has already counted
// steps back to CALM.done in both motions (it stayed at 1 in full motion, beside the wanted ones). The views draw a steady dark rest pad and a
// warm-gold under-ring behind each wanted house while it is wanted (view3d.js / view2d.js ROW_PAD). The painted Row band is not touched (CD-WF6-13).
export const ROW_WANT = { lo: 0.55 };
/** The Row houses (indices into BATHHOUSES) a mode or Grand Soak asks for now: Soak's pair, the Raid's lit targets in Phase 1, and the houses a
 * Grand Soak has not had yet. A paused mode asks for none. */
export function rowWanted(G) {
  const m = G.mode && G.mode.paused == null ? G.mode : null, mb = G.mb, out = [];
  if (G.scene !== 'game') return out;
  const modeWants = m && (m.id === 'soak' || (m.id === 'raid' && m.phase === 1));
  for (let i = 0; i < BATHHOUSES.length; i++) if ((modeWants && m.lit.includes(i)) || (mb && mb.kind === 'soak' && !mb.hit[i])) out.push(i);
  return out;
}

/** W6-S4-03: the Row houses that are live targets now, as a bit mask over BATHHOUSES (bit i is house i): every house rowWanted names (Soak's
 * pair, the Raid's lit targets in Phase 1, the houses a Grand Soak has not had) and, in the Valley of the Vapors, every house not yet hit, which
 * the Valley lights as a shot. The views name each of them in a readable tag while it stays live. */
export function rowLiveMask(G) {
  if (G.scene !== 'game') return 0;
  let mask = 0;
  for (const i of rowWanted(G)) mask |= 1 << i;
  if (G.mb && G.mb.kind === 'valley' && !G.mb.cooldown) for (let i = 0; i < BATHHOUSES.length; i++) if (!G.f.row[i]) mask |= 1 << i;
  return mask;
}

// The last houses of the Row (W2-S2-10): in open play, with no more than `houses` still to hit, their inserts breathe; until then an unhit one is dark (CD-WF2-07).
export const ROW_HINT = { houses: 2, level: 0.12, hz: 1.2 };
// W2-S5-01: quiet open-play plaque & outline keyed to the Row insert (#ffcf8a), kept separate from active-mode gold priority.
export const ROW_HINT_TAG = { fill: 'rgba(10,8,18,0.88)', border: '#c9a672', line: 4, text: '#f4ecd8', ring: '#ffcf8a', ringOpacity: 0.65 };
/** W2-S5-01: open-play tag mask for the final ROW_HINT.houses (1 or 2) missing Bathhouse Row houses.
 * Separate from rowLiveMask so active modes, Grand Soak and Valley keep their own masks and award priority. */
export function rowOpenHintMask(G) {
  if (!G || G.scene !== 'game' || (G.mode && G.mode.paused == null) || G.mb) return 0;
  let mask = 0, unhit = 0;
  for (let i = 0; i < BATHHOUSES.length; i++) if (!G.f.row[i]) { mask |= 1 << i; unhit++; }
  return unhit >= 1 && unhit <= ROW_HINT.houses ? mask : 0;
}
// A ramp that lights the lock sends a golden light from the tower's top lamp to the lock arrow (W2-S2-10): `dots` soft lights along the way,
// the two inserts at its ends. One pass, `secs` long, `tail` of the way bright at once.
export const CHASE = { from: 'tower2', to: 'arrowLock', dots: 9, secs: 0.7, tail: 0.35 };
// W1-S2-02: in a mode the Vapors pays a Mystery award; its arrow breathes slowly between `lo` and `hi` (`hz` a second) under the mode's own
// shots, and is steady at `calm` under reduced motion. An award the Vapors would give instead (extra ball, Grand Soak, the wizard) flashes.
export const MYSTERY_PULSE = { lo: 0.35, hi: 0.6, hz: 0.5, calm: 0.5 };
// W2-S4-01: while a first-game tip spotlights Bathhouse Row ('goal') or The Vapors ('vapors') in open play,
// gently lift the taught inserts and dim unrelated idle arrows (steady under reduced motion, <= 1.5 Hz in full motion).
export const COACH_SPOT = { rowLo: 0.25, rowHi: 0.7, rowCalm: 0.5, hz: 1.25, dimArrow: 0.04 };
/** How bright the chase is at each of its dots, first to last, or null when there is none (never under reduced motion). */
export function chaseStates(G, reduced = false) {
  const u = G.lockChase == null ? -1 : (G.t - G.lockChase) / CHASE.secs;
  if (reduced || G.scene !== 'game' || u < 0 || u > 1) return null;
  const head = u * (1 + CHASE.tail);
  return Array.from({ length: CHASE.dots }, (_, i) => { const d = (head - i / (CHASE.dots - 1)) / CHASE.tail; return d < 0 || d > 1 ? 0 : 1 - d; });
}
/** Where the chase's dots lie on the table. */
export function chasePath(lamps) {
  const a = lamps.find((l) => l.name === CHASE.from), b = lamps.find((l) => l.name === CHASE.to);
  return Array.from({ length: CHASE.dots }, (_, i) => { const s = i / (CHASE.dots - 1); return [a.x + (b.x - a.x) * s, a.y + (b.y - a.y) * s]; });
}

/** 0..1 brightness for every lamp. t is the render time (s) for blinking; with `reduced` (reduced motion) no lamp depends on t. */
export function lampStates(G, lamps, t, reduced = false, coachStep = null) {
  if (G.scene === 'attract' || G.scene === 'over') return reduced ? Object.fromEntries(lamps.map((l) => [l.name, CALM.idle])) : showStates(G.lampShow ? G : { lampShow: { name: 'attract' } }, lamps, t);
  if (!G.lampShow || reduced) return liveStates(G, lamps, t, reduced, false, coachStep);   // under reduced motion nothing sweeps
  const out = liveStates(G, lamps, t, false, true, coachStep), show = showStates(G, lamps, t);
  for (const l of lamps) if (swept(G, l)) out[l.name] = Math.max(out[l.name], SHOW.max * show[l.name]);
  return out;
}

// W2-S5-02: steady dark-backed scoop throat contour drawn in both renderers while valleyCollectArmed(G) holds.
export const VALLEY_COLLECT_RING = { dark: '#0b0a12', light: '#fff4dc', rIn: -0.5, rMid: 0.8, rMid2: 3.4, rOut: 4.6, z: 2.65 };
// W2-P-N02: steady dark-backed nested arrow detail drawn on arrowLock and arrowVapors while multiballRescueActive(G) holds.
export const RESCUE_MARK = { dark: '#0b0a12', light: '#fff4dc', innerKey: [0.18, 0.30], band: [0.30, 0.56], outerKey: [0.56, 0.70], z: 0.44 };

/** What the rules light. With `hold` (a light show is running) what would blink is steady at full instead. */
function liveStates(G, lamps, t, reduced, hold = false, coachStep = null) {
  const f = G.f, paused = G.mode && G.mode.paused != null ? G.mode : null, m = paused ? null : G.mode, mb = G.mb, out = {}, steady = reduced || hold;
  const fast = steady || (Math.floor(t * 6) % 2) ? 1 : 0.15, slow = steady || (Math.floor(t * 2.5) % 2) ? 1 : 0.2;  // ≤ 3 Hz
  const set = (n, v) => { out[n] = v; };
  const lift = (n, v) => { out[n] = Math.max(out[n], v); };   // W1-S2-02: a mode and a multiball at once both light their shots; neither overwrites the other
  for (const l of lamps) out[l.name] = 0;
  // arrows
  const modeShots = m ? { derby: ['arrowRamp', 'arrowOrbit', 'arrowReserve'], tower: ['arrowRamp'], tub: m.data.want === 'L' ? ['arrowOrbit'] : m.data.want === 'R' ? ['arrowRamp', 'arrowReserve'] : ['arrowRamp', 'arrowOrbit', 'arrowReserve'], coaster: ['arrowOrbit'], raid: m.phase === 2 ? ['arrowVapors'] : [], soak: [] }[m.id] : [];
  for (const n of modeShots) lift(n, fast);
  if (lockCounts(m)) lift('arrowLock', slow);   // W6-S2-05: the Arlington counts in this mode (double in Derby), so its arrow says so, at a lit lock's level
  if (m && m.id === 'coaster') lift('arrowRamp', slow);   // W1-S5-01: Mountain Tower ramp scores a bonus coaster drop
  if (mb && mb.kind === 'arlington') { lift('arrowRamp', mb.jackpotLit ? fast : 0.2); if (!mb.jackpotLit) { lift('arrowOrbit', slow); lift('arrowReserve', slow); } }
  const valleyArmed = valleyCollectArmed(G);
  if (mb && mb.kind === 'valley' && !mb.cooldown) {
    // W1-S5-02 / W1-S4-04 / W2-S5-02: once 6 wizard shots or a Row Super Collect arm the Vapors finale collect, elevate arrowVapors above the other 4 arrows
    for (const n of ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowLock']) lift(n, valleyArmed ? (reduced ? CALM.next : slow * 0.65) : fast);
    lift('arrowVapors', fast);
  }
  if (mb && mb.kind === 'soak' && mb.superLit) lift('arrowVapors', fast);
  if (f.lockLit && !mb) lift('arrowLock', slow);
  const vaporsReady = !m && !mb;
  if (vaporsReady && (f.wizardLit || f.grandSoakLit || f.ebLit)) set('arrowVapors', fast);
  else if (vaporsReady) set('arrowVapors', slow);
  else if ((m || (mb && mb.kind !== 'valley')) && !(m && m.id === 'raid' && m.phase === 2)) {
    // W1-S2-02 / W6-S3-02: in a mode or multiball, a collectable award flashes arrowVapors; an earned Mystery breathes slowly under the mode's shots
    const P = MYSTERY_PULSE;
    const canAward = f.ebLit || (!mb && (f.wizardLit || f.grandSoakLit));
    if (canAward) lift('arrowVapors', fast);
    else if (f.mysteryLit) lift('arrowVapors', reduced ? P.calm : hold ? P.hi : P.lo + (P.hi - P.lo) * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI * P.hz)));
  }
  for (const n of ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowVapors', 'arrowLock']) if (out[n] < IDLE_ARROW) out[n] = IDLE_ARROW;   // every shot stays readable (the open-play ramp's 0.25 is gone: the 0.35 floor hid it, and it would now stand over the other idle shots)
  // progress
  for (let i = 0; i < 3; i++) set('tower' + i, i < f.towerLevel ? 1 : i === f.towerLevel ? ((f.ramps % 3) ? slow * 0.6 : 0) : 0);
  for (let i = 0; i < 3; i++) set('lockLamp' + i, i < f.locks ? 1 : (i < f.locks + (f.locksLit ?? (f.lockLit ? 1 : 0))) ? (reduced ? CALM.next : slow) : 0);
  for (let i = 0; i < 3; i++) set('fifth' + i, f.ebLit ? fast : (f.fifth >= (i + 1) * 100 ? 1 : 0));
  // W1-S2-06: Bathhouse Soak's pair is steady while it stays and blinks for the last SOAK.warn seconds before it steps on (under reduced motion it steps back to CALM.next instead)
  const want = steady || (Math.floor(t * 6) % 2) ? 1 : ROW_WANT.lo;   // W6-S4-01: a wanted house's blink, <= 3 Hz, never under ROW_WANT.lo
  const soakWarn = m && m.id === 'soak' && G.t >= m.data.nextMove - SOAK.warn, soakLevel = soakWarn ? (reduced ? ROW_WANT.lo : want) : 1;
  const unhit = f.row.filter((v) => !v).length, hint = !m && !mb && unhit <= ROW_HINT.houses ? ROW_HINT.level * (reduced ? 1 : 0.5 + 0.5 * Math.sin(t * 2 * Math.PI * ROW_HINT.hz)) : 0;
  BATHHOUSES.forEach((b, i) => {
    let v = f.row[i] ? 1 : hint;
    const wanted = m && (m.id === 'soak' || (m.id === 'raid' && m.phase === 1)) && m.lit.includes(i);
    if (m && (m.id === 'soak' || (m.id === 'raid' && m.phase === 1))) { if (wanted) v = m.id === 'soak' ? soakLevel : want; else if (v) v = CALM.done; }   // W6-S4-01: a counted house steps back in both motions
    if (mb && mb.kind === 'soak') v = Math.max(mb.hit[i] ? 0.25 : want, wanted ? want : 0);   // W1-S2-02: a house the mode wants stays lit under Grand Soak; W6-S4-01: Grand Soak's wanted houses blink 1 to ROW_WANT.lo
    if (mb && mb.kind === 'valley' && !mb.cooldown && !f.row[i]) v = Math.max(v, reduced ? CALM.next : slow);   // W1-S4-04: Bathhouse Row targets feed Valley & light Row Super Collect
    set('bh' + b, v);
  });
  // the skill lane flashes at full strength (3 Hz, the strobe ceiling); other lanes sit dim while it is offered
  const offering = offeringSkill(G);
  ['S', 'P', 'A'].forEach((k, i) => set('lane' + k, offering && G.ball.skillLane === i ? 0.55 + 0.45 * fast : f.spa[i] ? (offering ? 0.12 : 1) : 0));
  for (let k = 2; k <= 5; k++) set('bonus' + k + 'x', G.player.bonusX >= k ? 1 : 0);
  for (const s of ['L', 'R']) set('kick' + s, !G.player.tilted && kickbacksLeft(G, 'out' + s) > 0 ? KICK : 0);   // a tilted table gives nothing back
  set('shootAgain', G.player.extraBalls > 0 ? 1 : (G.t < G.ball.saveUntil ? slow : 0));
  MODES.forEach((_, i) => set('mode' + i, mb && mb.kind === 'valley' && !mb.cooldown ? (reduced || Math.floor(t * 2.5 + i * 0.5) % 2 ? 1 : 0.3) : m && m.i === i ? fast : paused && paused.i === i ? CALM.next : f.modesWon[i] ? (reduced && m ? CALM.won : 1) : f.modesPlayed[i] ? (reduced ? CALM.done : 0.45) : (!m && !mb && i === nextModeIndex(f)) ? slow * 0.5 : 0));
  set('wizard', f.wizardLit || valleyArmed ? fast : (mb && mb.kind === 'valley' && !mb.cooldown) ? 1 : 0);
  set('extraBall', f.ebLit ? fast : 0);
  set('grandSoak', f.grandSoakLit ? fast : (mb && mb.kind === 'soak') ? 1 : 0);
  const temp = Math.round(((f.springTemp - 100) / 43) * 5);
  for (let i = 0; i < 5; i++) set('temp' + i, f.boilUntil > G.t ? fast : i < temp ? 1 : 0);
  const chase = chaseStates(G, reduced);
  if (chase) { set(CHASE.from, Math.max(out[CHASE.from], chase[0])); set(CHASE.to, Math.max(out[CHASE.to], chase[CHASE.dots - 1])); }
  const mr = multiballRescueActive(G);
  const hasLock = f.locksLit != null ? f.locksLit > 0 : !!f.lockLit;
  const coachSpot = coachStep === 'goal' || coachStep === 'row' || coachStep === 'vapors' || (coachStep === 'lock' && hasLock);
  // W2-S4-01 / W1-S4-03 / W1-S5-02: first-game onboarding lamp spotlight in open play (never overrides active modes, multiballs, earned awards, or a spent lock)
  if (!m && !mb && !mr && coachSpot) {
    const dimIdle = () => {
      for (const n of ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowLock']) {
        if (n === 'arrowLock' && hasLock) continue;
        out[n] = COACH_SPOT.dimArrow;
      }
    };
    if (coachStep === 'goal' || coachStep === 'row') {
      const spot = reduced ? COACH_SPOT.rowCalm : hold ? COACH_SPOT.rowHi : COACH_SPOT.rowLo + (COACH_SPOT.rowHi - COACH_SPOT.rowLo) * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI * COACH_SPOT.hz));
      BATHHOUSES.forEach((b) => lift('bh' + b, spot));
      dimIdle();
      if (!(f.wizardLit || f.grandSoakLit || f.ebLit)) out.arrowVapors = COACH_SPOT.dimArrow;
    } else if (coachStep === 'vapors') {
      set('arrowVapors', fast);
      dimIdle();
    } else if (coachStep === 'lock' && hasLock) {
      set('arrowLock', fast);
      dimIdle();
      if (!(f.wizardLit || f.grandSoakLit || f.ebLit)) out.arrowVapors = COACH_SPOT.dimArrow;
    }
  }
  // W2-P-N02: resolve an active two-hole Multiball Restart rescue AFTER ordinary scoop/lock/coach priorities so neither arrow is overwritten
  if (mr) { set('arrowLock', fast); set('arrowVapors', fast); }
  return out;
}


/** Light show patterns over all lamps by position (sweeps, chases), none faster than 3 Hz per lamp: as they are on the title and after a game; in play see SHOW. */
export function showStates(G, lamps, t) {
  const out = {}, name = G.lampShow.name;
  for (const l of lamps) {
    let v = 0;
    if (name === 'attract') v = 0.5 + 0.5 * Math.sin(t * 2.2 - l.y / 120);
    else if (name === 'multiball' || name === 'wizard') v = name === 'wizard' && (l.shape === 'arrow' || l.group === 'modes' || l.name === 'wizard') ? 1 : (Math.sin(t * 9 - l.y / 60) > 0.2) ? 1 : 0.1;   // the wizard keeps every shot arrow lit
    else if (name === 'jackpot' || name === 'skill' || name === 'eb') v = (Math.floor(t * 5) % 2) ? 1 : 0.2;
    else if (name === 'mode' || name === 'row' || name === 'spa') v = Math.max(0, Math.sin(t * 7 - Math.abs(l.x - 242) / 40));
    else if (name === 'boil') v = Math.max(0.1, Math.sin(t * 6 - (1100 - l.y) / 90));
    else v = 0.5;
    out[l.name] = Math.max(0, Math.min(1, v));
  }
  return out;
}

// W3-S2-02: the Thermal Springs warm with their water. A bumper's light (`glow`), its translucent body (`body`, 3D) and the flat table's bumper rim
// (`edge`, 2D) and the cap's ground (`cap`: its middle, two thirds out, its rim; the play camera sees the caps more than anything else of a bumper)
// run from the cool teal they always had at 100 F through amber to white-gold at 143 F and through a boil; `at` is how far from 100 F
// to 143 F a stop is. The pool's light (view3d.js AMBIENT.lake) goes `POOL_WARM` of the way from its own colour to the bumpers' glow. Steam already
// followed the heat (S4-08); the bumpers stayed teal from 100 F to the boil.
export const THERMAL = [
  { at: 0, glow: '#3fe0c5', body: '#1f7f78', edge: '#2a9d8f', cap: ['#2fbfae', '#1f7f78', '#0f3f44'] },
  // W6-S1-05 (CD-WF6-08: this stop's hue and value only): a warm sand / pale gold between, hue 42-46, so warming water reads as steaming, not as
  // pond water. It was an olive khaki (glow #d9e08a, body #5f6a34, edge #9aa85a, cap #b4c46a / #5f6a34 / #2c3318, hue 71-76). The cap's middle keeps
  // about the olive's value (L 0.56, was 0.59), so the gold 143°F on it is no harder to read than before (2.41:1 at its middle, was 2.10).
  { at: 0.35, glow: '#f2dc96', body: '#7d6428', edge: '#b8954a', cap: ['#c4a45a', '#7d6428', '#3a2c10'] },
  { at: 0.7, glow: '#ffb347', body: '#8a5418', edge: '#b8732a', cap: ['#f29a3a', '#8a5418', '#40220a'] },
  { at: 1, glow: '#fff2c8', body: '#9a8650', edge: '#d6b25c', cap: ['#ffe6a6', '#b8913e', '#5a3e14'] },
];
export const POOL_WARM = 0.6;
/** How warm the springs are, 0 at 100 F to 1 at 143 F; 1 while they boil. */
export function springHeat(G) {
  const f = G && G.f;
  if (!f) return 0;
  if (f.boilUntil > G.t) return 1;
  return Math.max(0, Math.min(1, ((f.springTemp || 100) - 100) / 43));
}
/** Two '#rrggbb' colours mixed, k of the way from a to b (sRGB). */
export function mixHex(a, b, k) {
  const c = [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) + (parseInt(b.slice(i, i + 2), 16) - parseInt(a.slice(i, i + 2), 16)) * k));
  return '#' + c.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
}
/** The springs' colours at heat k (0..1): { glow, body, edge, cap: [middle, two thirds, rim] }. */
export function thermal(k) {
  k = Math.max(0, Math.min(1, k || 0));
  let i = 0;
  while (i < THERMAL.length - 2 && k > THERMAL[i + 1].at) i++;
  const a = THERMAL[i], b = THERMAL[i + 1], u = (k - a.at) / (b.at - a.at);
  return { glow: mixHex(a.glow, b.glow, u), body: mixHex(a.body, b.body, u), edge: mixHex(a.edge, b.edge, u), cap: a.cap.map((c, j) => mixHex(c, b.cap[j], u)) };
}
