// A simple autoplay bot (attract-mode demo play, balance runs and soak tests): watches each ball's distance to a
// flipper's face, flips just before contact while the ball is over the sweet part of the bat, sometimes cradles and
// aims, and plunges at a seeded strength. `skill` (0..1) is the chance it reacts at all, and the chance it aims.
//
// Shot intent: the bot reads the game (the lit bathhouses, the mode goal, the lock, the Vapors) and, for a slow ball
// rolling down the bat, waits until the ball is at the bat position that sends it at the wanted shot, then flips.
// AIM is where along the bat (0 pivot, 1 tip) each shot is made from; `node tools/shot-map.mjs --aim` measures it
// from the physics ("roll" is a ball rolling down a resting bat, "cradle" one let go from a held bat), so regenerate
// the numbers if the table changes. A shot a flipper cannot make is left to the plain flip.
//
// W6-S3-09 (speed-aware aim): those windows hold for a ball rolling slowly down the bat from rest, so the bot aims only at such a ball. It aims
// when the ball rolls on the bat's face (onBat: its height over the tapered bat, not over a fixed 24 mm line, which a ball on the thick half of
// the bat never got under, so the lock and the low bathhouses were flipped wherever the ball's bob happened to point) and moves under AIM_SPEED;
// a 'cradle' shot is one let go from a cradle the ball had settled in. A faster ball, a ball dropping onto the bat, or a ball let go from a
// cradle it never settled in gets the plain flip and is not reported as aimed. To aim at a fast ball the bot catches it in the cradle first.
import { flipper, nudge, rampsForLock, lockCounts, launchReady } from './rules.js';
import { autoPlunge, BALL_R, TICK } from './physics.js';
import { BATHHOUSES } from './table-spa-city.js';

/** mm/s: the fastest a ball may roll at the aiming point for an aimed shot (W6-S3-09; a ball rolled from rest reaches about 340 mm/s at the tip). */
export const AIM_SPEED = 400;
/** mm: a ball this close to the bat's top face is on it (an aim is chosen there); one within ROLLING still rolls down it (it bobs off the face now and then). */
const ON_BAT = 4, ROLLING = 12;

export const AIM = {   // regenerated from `node tools/shot-map.mjs --aim` (each window's middle); W1-S3-01: Vapors, Bathhouse Row & Ramp geometry
  roll: {
    L: { lock: 0.28, reserve: 0.48, ramp: 0.78, bh: { Buckstaff: 0.165, Ozark: 0.4, Quapaw: 0.255, Fordyce: 0.305, Lamar: 0.57, Superior: 0.61, Maurice: 0.96 } },
    R: { lock: 0.3, reserve: 0.99, vapors: 0.57, orbit: 0.885, bh: { Hale: 0.4, Superior: 0.49, Quapaw: 0.96 } },
  },
  cradle: {
    L: { lock: 0.41, reserve: 0.485, ramp: 0.715, orbit: 0.76, bh: { Ozark: 0.115, Fordyce: 0.14, Buckstaff: 0.55, Quapaw: 0.245, Hale: 0.64 } },
    R: { lock: 0.325, reserve: 0.36, vapors: 0.55, orbit: 0.86, bh: { Hale: 0.59, Superior: 0.495, Fordyce: 0.395, Maurice: 0.245 } },
  },
};

/** The shots worth making now, best first: 'vapors', 'ramp', 'orbit', 'reserve', 'lock' or a bathhouse name. */
export function wantedShots(G) {
  const f = G.f, m = G.mode, mb = G.mb;
  const bh = (idx) => idx.map((i) => BATHHOUSES[i]);
  if (mb) {
    if (mb.kind === 'valley') return mb.cooldown ? ['ramp', 'orbit'] : (mb.shots >= 6 || mb.superCollect) ? ['vapors'] : ['ramp', 'orbit', 'reserve', 'lock', 'vapors'];
    if (mb.kind === 'arlington') return mb.jackpotLit ? ['ramp'] : ['orbit', 'reserve'];
    if (mb.kind === 'soak') return mb.superLit ? ['vapors'] : bh(mb.hit.map((h, i) => (h ? -1 : i)).filter((i) => i >= 0));
  }
  if (m && G.t >= m.t0) {
    let base = null;
    switch (m.id) {
      case 'soak': base = bh(m.lit); break;
      case 'derby': base = ['ramp', 'orbit', 'reserve']; break;
      case 'raid': base = m.phase === 1 ? bh(m.lit) : ['vapors']; break;
      case 'tower': base = ['ramp']; break;
      case 'tub': base = m.data.want === 'L' ? ['orbit'] : m.data.want === 'R' ? ['ramp', 'reserve'] : ['ramp', 'orbit']; break;
      case 'coaster': base = ['orbit']; break;
    }
    if (base) return lockCounts(m) ? [...base, 'lock'] : base;
  }
  if (m) return ['ramp', 'orbit'];
  if (f.locksLit > 0) return ['lock', 'vapors'];
  if (f.wizardLit || f.grandSoakLit || f.ebLit) return ['vapors'];
  // between modes: the Vapors starts the next one, the ramp builds toward the lock; once a ramp toward the next lock has been made,
  // the ramp that lights it comes first (W2-B22: a fresh game wants the Vapors, as it did before W1-S2-01's one-ramp first lock)
  const toward = f.lockRamps || 0;
  return (f.locks + f.locksLit < 3 && toward > 0 && rampsForLock(f) - toward <= 1) ? ['ramp', 'vapors'] : ['vapors', 'ramp'];
}

/** onFlip({ side, shot, from, speed, along }) is called when the bot presses a flipper with a shot in mind (tools/balance.mjs counts how often it lands):
 * always a ball rolling on the bat under AIM_SPEED, from a roll or a settled cradle ('from'). */
export function createBot(G, { skill = 0.8, seed = 7, onFlip, wantsFor } = {}) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const st = { L: { until: 0, cool: 0, cradle: 0 }, R: { until: 0, cool: 0, cradle: 0 }, plungeAt: 0, plungeBall: null, nudgeAt: 0 };
  const aimFor = (S, side, wants, kind) => {
    if (rnd() > skill) return null;                           // a miss-hit: no plan this time
    const a = AIM[kind][side];
    for (const w of wants) {
      const v = a[w] ?? (a.bh && a.bh[w]);
      if (v != null) { S.shot = w; return v + (rnd() - 0.5) * (1 - skill) * 0.2; }
    }
    return null;
  };
  return function botTick() {
    if (G.scene !== 'game') { st.plungeAt = 0; st.plungeBall = null; return; }
    const t = G.t;
    // W1-P-N04: gate manual bot plunges on launchReady(G) and reset any pending delay on lost eligibility or a different ball; table auto-feeds stay under rules.js
    const inLane = launchReady(G) ? G.w.balls.find((b) => !b.held && b.x > 480 && b.y < 140 && Math.abs(b.vy) < 30) : null;
    if (inLane && G.w.plunger.vel === 0 && !G.w.plunger.holding) {
      if (!st.plungeAt || st.plungeBall !== inLane.id) { st.plungeAt = t + 0.4 + rnd() * 0.6; st.plungeBall = inLane.id; }
      else if (t >= st.plungeAt) { autoPlunge(G.w, 0.72 + rnd() * 0.26); st.plungeAt = 0; st.plungeBall = null; }
    } else if (st.plungeAt) {
      st.plungeAt = 0; st.plungeBall = null;
    }
    // a ball sliding down a side channel toward an outlane: a nudge across the table, spaced so the tilt bob can fall
    if (t >= st.nudgeAt && G.scene === 'game') {
      for (const b of G.w.balls) {
        if (b.held || b.layer !== 1 || b.y > 450 || b.y < 330) continue;
        const left = b.x < 75 && b.vx < -150, right = b.x > G.T.width - 75 && b.vx > 150;
        if ((left || right) && b.vy < 0 && rnd() < skill) { nudge(G, left ? 'right' : 'left'); st.nudgeAt = t + 1.4; break; }
      }
    }
    let wants = null;
    const mid = (G.w.flippers[0].x + G.w.flippers[1].x) / 2;   // the line between the two flippers' pivots
    for (const side of ['L', 'R']) {
      const f = G.w.flippers.find((q) => q.side === side);
      const S = st[side];
      if (S.until && t >= S.until) { flipper(G, side, false); S.until = 0; S.cool = t + 0.1; S.aim = 0; S.target = undefined; S.released = false; S.catch = undefined; }
      if (S.cradle && t >= S.hold && t < S.cradle) {
        // let go once the ball has settled in the cradle, so the shot starts from rest like the aiming table's
        const bc = Math.cos(f.rest), bs = Math.sin(f.rest);
        const onBat = G.w.balls.find((q) => !q.held && Math.hypot(q.x - f.x, q.y - f.y) < f.len + 25 && Math.hypot(q.vx, q.vy) < 90 && (-(q.x - f.x) * bs + (q.y - f.y) * bc) * f.dir < 40);
        if (onBat) { S.cradle = t; S.settled = true; }
      }
      // let go: a cradle shot only if the ball had settled in it (W6-S3-09); a cradle that timed out with no ball at rest in it is a plain flip's
      if (S.cradle && t >= S.cradle) { S.cradle = 0; flipper(G, side, false); S.cool = t + 0.05; S.aim = 0.35 + rnd() * 0.55; S.target = undefined; S.released = !!S.settled; S.settled = false; S.relUntil = t + 1.6; continue; }
      if (S.cradle) continue;
      if (S.released && t > S.relUntil) { S.released = false; S.catch = undefined; S.target = undefined; }   // the ball went elsewhere
      if (S.until || t < S.cool) continue;
      const ca = Math.cos(f.rest), sa = Math.sin(f.rest);
      for (const b of G.w.balls) {
        if (b.held || b.layer !== 1 || b.y > 300) continue;
        if ((b.x - mid) * f.dir > 0) continue;   // W6-S3-09: a ball on the other flipper's half is that flipper's (it caught balls rolling to the other bat's tip)
        const dx = b.x - f.x, dy = b.y - f.y;
        const along = (dx * ca + dy * sa) / f.len;
        const across = (-dx * sa + dy * ca) * f.dir;            // height above the bat's resting face
        if (along < 0.05 || along > 1.05 || across < 0 || across > 90) continue;
        const vAcross = (-b.vx * sa + b.vy * ca) * f.dir;        // negative: falling toward the face
        const speed = Math.hypot(b.vx, b.vy);
        const tHit = vAcross < -1 ? (across - 15) / -vAcross : across < 24 ? 0 : 9;
        // the ball's height over the bat's top face, which tapers from r0 at the pivot to r1 at the tip (W6-S3-09)
        const gap = across - (BALL_R + f.r0 + (f.r1 - f.r0) * Math.max(0, Math.min(1, along)));
        // an aimed shot needs the ball the windows were measured on: on the bat, slowly (W6-S3-09), and still rolling down it at the aiming point
        const slow = gap < ON_BAT && speed < AIM_SPEED, rolling = gap < ROLLING && speed < AIM_SPEED;
        // a shot this bat can make with the ball in hand: catch the ball (the bat goes up early and holds), then let it roll
        // down the bat and flip at the aiming point. Otherwise a slow ball is sometimes cradled for no reason but the pause.
        if (!S.released && !S.cradle && speed < 1800 && (tHit < 0.22 || (speed < 650 && across < 30))) {
          if (S.catch === undefined) {
            wants ||= (wantsFor || wantedShots)(G);
            const makeable = wants.some((w) => AIM.cradle[side][w] != null || (AIM.cradle[side].bh && AIM.cradle[side].bh[w] != null));
            S.catch = (makeable && rnd() < skill) || (speed < 650 && across < 30 && rnd() < 0.3 * skill);
          }
          if (S.catch) { S.hold = t + 0.35; S.cradle = t + 2; }
        }
        if (S.cradle) { flipper(G, side, true); break; }
        if (tHit > 0.035 && !slow && !(S.target != null && rolling)) continue;
        // the shot to make from here, chosen once per approach, when the ball is first rolling slowly on the bat
        if (S.target === undefined && slow) { wants ||= (wantsFor || wantedShots)(G); S.target = aimFor(S, side, wants, S.released ? 'cradle' : 'roll'); }
        const aiming = S.target != null && rolling;
        if (aiming) {
          if (along < S.target) continue;   // let it roll to the aiming point
        } else {
          if (tHit > 0.035) continue;         // no aim: the plain flip waits for contact, as it always has
          if (!S.aim) S.aim = 0.3 + rnd() * 0.6;
          if (along < S.aim * 0.6 && speed < 900 && across < 24) continue;  // let it roll toward the aim point
        }
        if (rnd() > skill) { S.cool = t + 0.25; S.target = undefined; S.catch = undefined; break; }
        // an aimed flip: at the aiming point, not past it (a ball that bobbed over it is flipped, but not as an aimed shot)
        const aimed = aiming && along <= S.target + (speed * TICK) / f.len + 0.01;
        if (onFlip && aimed) onFlip({ side, shot: S.shot, from: S.released ? 'cradle' : 'roll', speed: Math.round(speed), along: +along.toFixed(3), ball: b.id });
        flipper(G, side, true);
        S.until = t + 0.12 + rnd() * 0.12;
        break;
      }
    }
  };
}
