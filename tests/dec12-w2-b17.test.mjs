// Wave 2 Batch W2-B17:
//   - W3-P-N03 (merged W4-S2-06, W4-S1-03, W4-S3-07, W4-S4-06, W4-S5-06): ID-coupled automatic pull presentation pose
//   - W3-S5-07 (merged W3-S1-08): Thermal Springs bumper cap identity & contrast through the heat cycle
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { K, BALL_R, LAYER, TICK } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, api, plunger, plungerCancel } from '../src/js/sim/rules.js';
import { THERMAL } from '../src/js/sim/lamps.js';
import * as HW from '../src/js/gfx/hardware.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const BUMPERS = T.circles.filter((c) => c.kind === K.BUMPER);

function hexLum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const rgbLum = (r, g, b) => {
  const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrastRatio = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

function decodePng(buf) {
  let off = 8, w = 0, h = 0, bd = 0, ct = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : 4;
  if (bd !== 8 || (ct !== 6 && ct !== 2)) throw new Error(`Unsupported PNG format bd=${bd} ct=${ct}`);
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = new Uint8Array(w * h * 4);
  const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  const recon = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], rowStart = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const xVal = raw[rowStart + x];
      const a = x >= bpp ? recon[dst + x - bpp] : 0;
      const b = y > 0 ? recon[dst - stride + x] : 0;
      const c = x >= bpp && y > 0 ? recon[dst - stride + x - bpp] : 0;
      recon[dst + x] = (xVal + (f === 1 ? a : f === 2 ? b : f === 3 ? ((a + b) >> 1) : f === 4 ? paeth(a, b, c) : 0)) & 255;
    }
    for (let px = 0; px < w; px++) {
      const si = dst + px * bpp, di = (y * w + px) * 4;
      out[di] = recon[si]; out[di + 1] = recon[si + 1]; out[di + 2] = recon[si + 2]; out[di + 3] = bpp === 4 ? recon[si + 3] : 255;
    }
  }
  return { w, h, data: out };
}

function cropContrast(png, rx0, ry0, rx1, ry1, hiPct = 0.96) {
  const x0 = Math.max(0, Math.floor(rx0 * png.w)), x1 = Math.min(png.w, Math.ceil(rx1 * png.w));
  const y0 = Math.max(0, Math.floor(ry0 * png.h)), y1 = Math.min(png.h, Math.ceil(ry1 * png.h));
  const lums = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * png.w + x) * 4;
      lums.push(rgbLum(png.data[i], png.data[i + 1], png.data[i + 2]));
    }
  }
  lums.sort((a, b) => a - b);
  const lo = lums[Math.floor(lums.length * 0.08)] ?? 0;
  const hi = lums[Math.min(lums.length - 1, Math.floor(lums.length * hiPct))] ?? 0;
  return { lo: +lo.toFixed(4), hi: +hi.toFixed(4), ratio: +contrastRatio(hi, lo).toFixed(2) };
}

function capGrayGrid(png, n = 12, rx0 = 0.24, ry0 = 0.24, rx1 = 0.76, ry1 = 0.76) {
  const grid = [];
  let lo = 1, hi = 0;
  for (let gy = 0; gy < n; gy++) {
    for (let gx = 0; gx < n; gx++) {
      const u = rx0 + ((gx + 0.5) / n) * (rx1 - rx0), v = ry0 + ((gy + 0.5) / n) * (ry1 - ry0);
      const px = Math.min(png.w - 1, Math.max(0, Math.floor(u * png.w)));
      const py = Math.min(png.h - 1, Math.max(0, Math.floor(v * png.h)));
      const i = (py * png.w + px) * 4;
      const l = rgbLum(png.data[i], png.data[i + 1], png.data[i + 2]);
      if (l < lo) lo = l;
      if (l > hi) hi = l;
      grid.push(l);
    }
  }
  const span = Math.max(0.05, hi - lo);
  return grid.map((l) => (l - lo) / span);
}

function gridDiff(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return +(s / a.length).toFixed(4);
}

function runSaveTrace(seed = 7) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  G.ball.inLane = false; G.ball.launched = true; G.ball.saveUntil = G.t + 30;
  const b0 = G.w.balls[0];
  b0.x = 242; b0.y = 40; b0.vx = 0; b0.vy = -1500;
  G.cues.length = 0;
  let autoPull = null, autoPullTick = -1, plungeTick = -1, hitTick = -1, exitTick = -1;
  const sounds = [], switches = [];
  for (let i = 1; i <= 260; i++) {
    tick(G);
    for (const c of G.cues) {
      if (c.k === 'autoPull' && !autoPull) { autoPull = { ...c }; autoPullTick = i; }
      if (c.k === 'sound') {
        sounds.push({ tick: i, name: c.name });
        if (c.name === 'plunger' && plungeTick < 0) plungeTick = i;
        if (c.name === 'plungerHit' && hitTick < 0) hitTick = i;
      }
      if (c.k === 'flash' && c.name) switches.push({ tick: i, name: c.name });
    }
    G.cues.length = 0;
    const fed = G.w.balls.find((b) => b.id !== b0.id);
    if (fed && exitTick < 0 && fed.y > 872) exitTick = i;
  }
  const fed = G.w.balls[0];
  return {
    b0Id: b0.id, fedId: fed?.id, autoPull, autoPullTick, plungeTick, hitTick, exitTick,
    endPos: fed ? [+fed.x.toFixed(2), +fed.y.toFixed(2)] : null,
    score: G.player.score,
    sounds: sounds.filter((s) => /plunger/.test(s.name)),
    switches,
  };
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W3-P-N03 (Node)
  {
    name: 'W3-P-N03 rules.js tags autoPull with exact fed ball ID across save/lock/Arlington feeds, hardware.js autoPullPose keeps 0 mm tangency only for seated fed ID, invalidates on displacement/reduced/override, and leaves simulation untouched',
    node: true,
    async run(t) {
      t.equal(typeof HW.autoPullPose, 'function', 'hardware.js exports pure autoPullPose(pl, balls, cue, simT, reduced)');

      // 1. Seed 7 ball save emits autoPull with exact fed ball ID (~180 ms before autoPlunge) and exact single plunger + plungerHit sounds
      const sv = runSaveTrace(7);
      t.expect(sv.autoPull && sv.autoPull.ball != null && sv.autoPull.ball !== sv.b0Id && sv.autoPull.ball === sv.fedId,
        'ball-save autoPull carries exact fed ball ID: ' + JSON.stringify({ b0: sv.b0Id, fed: sv.fedId, cue: sv.autoPull }));
      t.expect(sv.plungeTick > sv.autoPullTick && Math.abs((sv.plungeTick - sv.autoPullTick) * TICK - 0.18) < 0.02,
        'autoPull leads autoPlunge by ~180 ms: ' + JSON.stringify({ autoPullTick: sv.autoPullTick, plungeTick: sv.plungeTick }));
      t.equal(sv.sounds.map((s) => s.name), ['plunger', 'plungerHit'], 'ordinary auto feed emits plunger and plungerHit once each, zero plungerRelax');
      t.expect(sv.exitTick > sv.plungeTick && sv.exitTick < 260, 'fed ball clears shooter lane gate cleanly');

      // 2. Arlington multiball feed & lock replacement feed also tag autoPull with the exact fed ball ID
      for (const kind of ['arlington', 'lock']) {
        const G = createGame(T, { seed: 11 });
        newGame(G, { balls: 3, seed: 11 });
        G.ball.inLane = false; G.ball.launched = true; G.ball.saveUntil = 0;
        Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0 });
        G.cues.length = 0;
        if (kind === 'arlington') {
          api.startArlington(G);
        } else {
          // Lock 1 replacement autoLaunch
          G.f.locks = 0; G.f.locksLit = 1; G.f.lockLit = true;
          const lh = T.holes.find((h) => h.name === 'lock');
          Object.assign(G.w.balls[0], { x: lh.x, y: lh.y, vx: 0, vy: 0, held: { sw: lh.sw, since: G.t } });
          G.w.events.push({ t: 'hole', sw: lh.sw, ball: G.w.balls[0].id, speed: 300 });
        }
        let cue = null, matchingBall = null;
        for (let i = 0; i < 240; i++) {
          tick(G);
          const found = G.cues.find((c) => c.k === 'autoPull');
          if (found) { cue = { ...found }; matchingBall = G.w.balls.find((b) => b.id === found.ball); break; }
          G.cues.length = 0;
        }
        t.expect(cue && cue.ball != null && matchingBall && matchingBall.x > 480 && matchingBall.y < 120,
          `${kind}: autoPull carries seated fed ball ID: ${JSON.stringify({ cue, ball: matchingBall && { id: matchingBall.id, x: +matchingBall.x.toFixed(1), y: +matchingBall.y.toFixed(1) } })}`);
      }

      // 3. Pure autoPullPose tangency curve, companion isolation, displacement invalidation, and reduced motion
      const pl = { ...T.plunger, holding: false, pull: 0, vel: 0 };
      const fed = { id: 2, x: 498.5, y: 103.5, vx: 0, vy: 0, layer: LAYER.FIELD, held: false };
      const comp = { id: 1, x: 292.2, y: 372.4, vx: 0, vy: -420, layer: LAYER.FIELD, held: false };
      const cue = { ball: 2, startT: 10, dur: 0.18, strength: 0.82 };
      for (const dt of [0, 0.09, 0.15, 0.16667, 0.18]) {
        const pose = HW.autoPullPose(pl, [comp, fed], cue, 10 + dt, false);
        const u = Math.min(1, dt / 0.18), wantPull = 0.82 * pl.maxPull * (1 - (1 - u) * (1 - u));
        t.expect(pose && pose.ball === 2 && Math.abs(pose.pull - wantPull) < 1e-6, `dt=${dt}: exact ease pull (${pose?.pull})`);
        t.expect(Math.abs((pose.ballY - BALL_R) - pose.tipTop) < 1e-9, `dt=${dt}: exact 0 mm tangency between tipTop (${pose.tipTop}) and ball bottom (${pose.ballY - BALL_R})`);
      }
      t.equal(HW.autoPullPose(pl, [comp, fed], cue, 10.09, true), null, 'reduced motion suppresses decorative autoPull');
      // Displaced, wrong ID, held, elevated, or physics takeover -> null
      for (const bad of [
        { ...fed, y: 140 }, { ...fed, x: 250 }, { ...fed, vy: 320 }, { ...fed, held: true }, { ...fed, layer: LAYER.RAMP }, { ...fed, id: 99 },
      ]) {
        t.equal(HW.autoPullPose(pl, [comp, bad], cue, 10.09, false), null, 'invalidates on displacement/mismatch: ' + JSON.stringify(bad));
      }
      t.equal(HW.autoPullPose({ ...pl, holding: true }, [comp, fed], cue, 10.09, false), null, 'invalidates on manual holding');
      t.equal(HW.autoPullPose({ ...pl, vel: 1400, pull: 29 }, [comp, fed], cue, 10.09, false), null, 'invalidates once autoPlunge fires');
      // Determinism: two identical seeded runs produce byte-identical traces
      t.equal(runSaveTrace(7), sv, 'Seed 7 ball-save trace is 100% deterministic');
    },
  },
  // ---------------------------------------------------------------------------------------------- W3-P-N03 (Browser)
  {
    name: 'W3-P-N03 browser (w3p-fed-ball-seat, pin-feel-auto-seat, w4-pose-auto-support, pin-fed-contact, pin4-auto-contact, pinball-draw-contact-audio): seated autoPull keeps <=1 CSS px tangency through alpha 0/0.5/1 release with zero backward jump, zero phantom trail, companion isolation, displacement cancel, pause/view-swap continuity, and reduced-motion stillness',
    async run(t) {
      await t.waitIdle(30000);
      const has3d = (await t.state()).view === '3d';
      const tiers = has3d ? (t.viewport === 'desktop' ? ['high', '2d'] : ['2d']) : ['2d'];

      for (const tier of tiers) {
        await t.game('applySettings', { tier, motion: 'full', highlight: true, sound: false, music: false, ambience: false, tipsSeen: true, callouts: false });
        await t.page.waitForFunction((tr) => {
          const s = window.__game.getState();
          return tr === '2d' ? s.view === '2d' && window.__game.art2d() : s.view === '3d' && s.tier === tr && window.__game.isIdle();
        }, tier, { timeout: 30000 });

        // 1. Seed 7 ball save: sample rest, pull onset, halfway, 150 ms, final pre-launch tick, and first release at alpha 0, 0.5, 1
        const res = await t.page.evaluate(() => {
          const g = window.__game;
          const runCase = (motion) => {
            g.applySettings({ motion });
            g.newGame({ seed: 7, balls: 3, difficulty: 'standard' });
            g.pause();
            g.act('clock', 40000);
            g.step(20);
            const s0 = g.getState();
            g.setState({ ball: { inLane: false, launched: true, saveUntil: s0.t + 60 } });
            g.act('placeBall', 242, 40, 0, -1500);
            const samples = [];
            const sampleAt = (label, alpha) => {
              const vi = g.renderAlpha ? g.renderAlpha(alpha) : (g.step(0), g.visualInfo ? g.visualInfo() : g.timingInfo().visual);
              const st = g.getState();
              const is2d = st.view === '2d';
              const visPull = vi ? vi.plungerVisPull : (is2d ? g.vfxInfo().plungerVisPull : g.timingInfo().visual.plungerVisPull);
              const tipTop = 90 - visPull;
              const fed = vi && vi.balls ? vi.balls.find((b) => b.x > 480) : st.physics.balls.find((b) => b.x > 480);
              const pTip = g.viewScreen(498.5, tipTop, 13.5);
              const pBot = fed ? g.viewScreen(498.5, fed.y - 13.5, 13.5) : null;
              const gapCss = pBot ? +Math.abs(pTip[1] - pBot[1]).toFixed(3) : null;
              const hl = g.highlight();
              const ghostYs = (hl && hl.trailPts && hl.trailPts[0]) ? hl.trailPts[0].map((p) => p[1]) : [];
              samples.push({
                label, alpha, tick: st.physics.tick,
                physPull: +st.physics.plunger.pull.toFixed(2), physVel: +st.physics.plunger.vel.toFixed(1),
                visPull: +visPull.toFixed(2), tipTop: +tipTop.toFixed(2),
                ballId: fed ? fed.id : null, ballY: fed ? +fed.y.toFixed(2) : null,
                gapCss, ghostYs,
              });
            };
            // Step to feed rest (+20), onset (+88), halfway (+99), 150ms (+105), prelaunch (+107), maxComp (+108), release1 (+109), separation (+113)
            let cur = 0;
            const toTick = (target, firstAlpha = 1) => {
              const dn = target - cur;
              if (dn > 0) {
                g.act('clock', Math.round(40000 + (target * 1000) / 120));
                g.step(dn, firstAlpha);
                cur = target;
              }
            };
            toTick(20); sampleAt('rest', 1);
            toTick(88); sampleAt('onset', 1);
            toTick(99, 0); sampleAt('half', 0); sampleAt('half', 0.5); sampleAt('half', 1);
            toTick(105); sampleAt('150ms', 1);
            // Advance tick-by-tick to exact prelaunch, max-compression autoPlunge tick, and first forward stroke tick
            while (cur < 120) {
              toTick(cur + 1, 0);
              if (g.getState().physics.plunger.vel > 0) {
                sampleAt('maxComp', 0); sampleAt('maxComp', 0.5); sampleAt('maxComp', 1);
                break;
              }
              if (cur === 107) { sampleAt('prelaunch', 0); sampleAt('prelaunch', 0.5); sampleAt('prelaunch', 1); }
              else g.renderAlpha(1);
            }
            toTick(cur + 1, 0); sampleAt('release1', 0); sampleAt('release1', 0.5); sampleAt('release1', 1);
            toTick(cur + 4); sampleAt('depart', 1);
            toTick(200);
            const endSt = g.getState();
            return { samples, endBall: endSt.physics.balls[0] ? [+endSt.physics.balls[0].x.toFixed(2), +endSt.physics.balls[0].y.toFixed(2)] : null, score: endSt.player.score };
          };
          return { full: runCase('full'), reduced: runCase('reduced') };
        });

        // Full motion assertions
        const fsamp = res.full.samples;
        const pre = fsamp.find((s) => s.label === 'prelaunch' && s.alpha === 1);
        const half = fsamp.find((s) => s.label === 'half' && s.alpha === 1);
        const maxC = fsamp.filter((s) => s.label === 'maxComp');
        const rel = fsamp.filter((s) => s.label === 'release1');
        const dep = fsamp.find((s) => s.label === 'depart');
        t.expect(half.visPull > 20 && pre && pre.visPull > 38 && maxC.length === 3,
          `${tier} full: autoPull reaches halfway (${half.visPull}) & peak (${pre?.visPull}) into maxComp (${maxC.map((m) => m.visPull)})`);
        // Every sample up through maxComp (alpha 0, 0.5, 1) and release1 (alpha 0, contact onset) stays tangent within <= 1 CSS px
        for (const s of fsamp.filter((q) => !['release1', 'depart'].includes(q.label) || (q.label === 'release1' && q.alpha === 0))) {
          t.expect(s.gapCss != null && s.gapCss <= 1.0, `${tier} full ${s.label} a=${s.alpha}: tip-to-ball gap <= 1 CSS px (got ${s.gapCss}, tipTop=${s.tipTop}, ballY=${s.ballY})`);
        }
        // Zero backward jump across maxComp -> release1 (alpha 0 -> 0.5 -> 1): continuous compression then strictly forward upward separation (ballBottom >= tipTop)
        t.expect(maxC[0].ballY <= pre.ballY + 0.5 && maxC[2].ballY <= maxC[0].ballY + 0.1 && Math.abs(rel[0].ballY - maxC[2].ballY) < 0.05 && rel[1].ballY > rel[0].ballY + 4 && rel[2].ballY > rel[1].ballY + 4,
          `${tier} full: continuous handoff & strictly forward release without backward jump: maxComp=${JSON.stringify(maxC.map((r) => [r.alpha, r.ballY, r.tipTop]))} release1=${JSON.stringify(rel.map((r) => [r.alpha, r.ballY, r.tipTop]))}`);
        t.expect(rel.every((r) => (r.ballY - 13.5) >= r.tipTop - 0.05),
          `${tier} full: ball never penetrates below tip on release1: ${JSON.stringify(rel.map((r) => [r.alpha, +(r.ballY - 13.5).toFixed(2), r.tipTop]))}`);
        // Zero phantom trail ghosts ahead of the ball on release1
        t.expect(rel.every((r) => r.ghostYs.every((gy) => gy <= r.ballY + 1)),
          `${tier} full: no phantom trail ghosts ahead of launched ball: ${JSON.stringify(rel.map((r) => ({ a: r.alpha, y: r.ballY, ghosts: r.ghostYs })))}`);
        t.expect(dep.ballY > 105, `${tier} full: ball cleanly departs shooter tip (${dep.ballY})`);

        // Reduced motion: completely still before actual launch; identical physics outcome
        const rPre = res.reduced.samples.filter((s) => ['rest', 'onset', 'half', '150ms', 'prelaunch'].includes(s.label));
        t.expect(rPre.every((s) => s.visPull === 0 && s.ballY === 103.5 && s.gapCss <= 1.0),
          `${tier} reduced: stays still at rest until actual launch: ${JSON.stringify(rPre.map((s) => [s.label, s.visPull, s.ballY]))}`);
        t.equal([res.full.endBall, res.full.score], [res.reduced.endBall, res.reduced.score],
          `${tier}: identical trajectory and score between full and reduced motion`);

        // 2. Multiball feed beside an exposed descending companion + mid-pull displacement invalidation
        const mb = await t.page.evaluate(() => {
          const g = window.__game;
          g.applySettings({ motion: 'full', highlight: true });
          g.newGame({ seed: 11, balls: 3, difficulty: 'standard' });
          g.pause();
          g.act('clock', 60000);
          g.step(20);
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 0 } });
          const compId = g.act('placeBall', 292.2, 520, 0, 0, 1);
          g.act('multiball', 'arlington');
          // Batch step 95 ticks (~0.79 s: first feed spawned at 0.5 s, autoPull started at 0.72 s, now ~70 ms into 180 ms draw)
          g.act('clock', Math.round(60000 + (95 * 1000) / 120));
          g.step(95);
          // Re-seat companion at exposed field position (292.2, 372.4) without touching fed ball
          const st0 = g.getState();
          const c0 = st0.physics.balls.find((b) => b.id === compId);
          if (c0) { c0.x = 292.2; c0.y = 372.4; c0.px = 292.2; c0.py = 372.4; c0.vx = 0; c0.vy = -200; }
          g.setState({ physics: st0.physics });
          g.step(0);
          const vis = g.visualInfo();
          const st = g.getState();
          const compBefore = st.physics.balls.find((b) => b.id === compId);
          const compDrawn = vis.balls.find((b) => b.id === compId);
          const fedDrawn = vis.balls.find((b) => b.x > 480);
          const pTip = g.viewScreen(498.5, 90 - vis.plungerVisPull, 13.5);
          const pBot = fedDrawn ? g.viewScreen(498.5, fedDrawn.y - 13.5, 13.5) : null;
          const atMid = {
            visPull: vis.plungerVisPull,
            fedId: fedDrawn?.id,
            gapCss: pBot ? +Math.abs(pTip[1] - pBot[1]).toFixed(3) : null,
            compDeltaY: compBefore && compDrawn ? +Math.abs(compBefore.y - compDrawn.y).toFixed(3) : null,
            returnId: g.highlight()?.returnId ?? null,
          };
          // Displace fed ball mid-pull -> autoPull clears immediately
          const p = g.getState().physics;
          const fb = p.balls.find((b) => b.id === fedDrawn.id);
          if (fb) { fb.y = 220; fb.py = 220; fb.vy = 200; }
          g.setState({ physics: p });
          g.step(0);
          const visAfter = g.visualInfo();
          const fbAfter = visAfter.balls.find((b) => b.id === fedDrawn.id);
          const afterDisp = { visPull: visAfter.plungerVisPull, fbY: fbAfter ? fbAfter.y : null };
          return { compId, atMid, afterDisp };
        });
        t.expect(mb.atMid && mb.atMid.visPull > 15 && mb.atMid.gapCss <= 1.0 && mb.atMid.compDeltaY < 0.05 && mb.atMid.returnId === mb.compId,
          `${tier} multiball: fed ball tangent (pull=${mb.atMid?.visPull}, gap=${mb.atMid?.gapCss}), companion untouched (dY=${mb.atMid?.compDeltaY}), priority stays on companion (${mb.atMid?.returnId} === ${mb.compId})`);
        t.expect(mb.afterDisp && mb.afterDisp.visPull === 0 && mb.afterDisp.fbY >= 219,
          `${tier} displacement: mid-pull displacement clears autoPull immediately (${JSON.stringify(mb.afterDisp)})`);

        // 3. Pause mid-pull, swap tier 2d <-> 3d while paused, and verify frozen pose matches within <= 1 CSS px
        if (has3d && t.viewport === 'desktop' && tier === 'high') {
          const sw = await t.page.evaluate(() => {
            const g = window.__game;
            g.applySettings({ tier: 'high', motion: 'full', highlight: true });
            g.newGame({ seed: 7, balls: 3, difficulty: 'standard' });
            g.pause();
            g.act('clock', 80000);
            g.step(20);
            const s0 = g.getState();
            g.setState({ ball: { inLane: false, launched: true, saveUntil: s0.t + 60 } });
            g.act('placeBall', 242, 40, 0, -1500);
            g.act('clock', Math.round(80000 + (99 * 1000) / 120));
            g.step(99);
            const v3 = g.visualInfo ? g.visualInfo() : g.timingInfo().visual;
            const b3 = v3.balls.find((b) => b.x > 480);
            // Swap to 2D while paused
            g.act('tier', '2d');
            g.step(0);
            const v2 = g.visualInfo();
            const b2 = v2.balls.find((b) => b.x > 480);
            return {
              pull3: v3.plungerVisPull, y3: b3?.y,
              pull2: v2.plungerVisPull, y2: b2?.y,
            };
          });
          t.expect(sw.pull3 > 20 && Math.abs(sw.pull3 - sw.pull2) < 0.05 && Math.abs(sw.y3 - sw.y2) < 0.05 && Math.abs((sw.y2 - 13.5) - (90 - sw.pull2)) < 0.05,
            `pause + view swap preserves exact autoPull pose across 3D->2D: ${JSON.stringify(sw)}`);
        }
      }
      await t.game('act', 'clock', null);
    },
  },
  {
    name: 'W3-S5-07 / W3-S1-08 node: hardware.js shares CAP_EMBLEMS, CAP_COMPACT_PX, CAP_STYLE & drawCapEmblem with 2D/3D, keeps 4 THERMAL stops, >=10:1 seat contrast, 3 asset files, and zero canvas allocs in drawToys',
    node: true,
    async run(t) {
      t.equal(HW.CAP_EMBLEMS, ['springs', 'mountain', 'bathhouse'], 'hardware.js exports the three ordered CAP_EMBLEMS');
      t.expect(typeof HW.CAP_COMPACT_PX === 'number' && HW.CAP_COMPACT_PX >= 18 && HW.CAP_COMPACT_PX <= 28, `CAP_COMPACT_PX in [18, 28]: ${HW.CAP_COMPACT_PX}`);
      t.expect(typeof HW.drawCapEmblem === 'function', 'hardware.js exports drawCapEmblem');
      t.expect(HW.CAP_STYLE && HW.CAP_STYLE.seat && HW.CAP_STYLE.text && HW.CAP_STYLE.glyph, 'hardware.js exports CAP_STYLE palette');
      const textCr = contrastRatio(hexLum(HW.CAP_STYLE.text), hexLum(HW.CAP_STYLE.seat));
      const glyphCr = contrastRatio(hexLum(HW.CAP_STYLE.glyph), hexLum(HW.CAP_STYLE.seat));
      t.expect(textCr >= 10 && glyphCr >= 12, `dark enamel seat gives strong base contrast: text=${textCr.toFixed(2)}:1 glyph=${glyphCr.toFixed(2)}:1`);
      t.equal(THERMAL.map((s) => s.at), [0, 0.35, 0.7, 1], 'THERMAL keeps exact 4 stops');
      const v3 = fs.readFileSync(path.join(GAME, 'src/js/gfx/view3d.js'), 'utf8');
      const v2 = fs.readFileSync(path.join(GAME, 'src/js/gfx/view2d.js'), 'utf8');
      t.expect(/from\s+['"]\.\/hardware\.js['"]/.test(v3) && v3.includes('CAP_EMBLEMS') && v3.includes('drawCapEmblem'), 'view3d.js shares CAP_EMBLEMS and drawCapEmblem from hardware.js');
      t.expect(/from\s+['"]\.\/hardware\.js['"]/.test(v2) && v2.includes('CAP_EMBLEMS') && v2.includes('drawCapEmblem'), 'view2d.js shares CAP_EMBLEMS and drawCapEmblem from hardware.js');
      const iMarks = v2.indexOf('const drawMarks'), iOut = v2.indexOf('const outlinePath');
      t.expect(iMarks > 0 && iOut > iMarks, 'view2d drawMarks..outlinePath block located');
      const drawBlock = v2.slice(iMarks, iOut);
      t.expect(!/fillText|strokeText|createElement|OffscreenCanvas/.test(drawBlock), 'view2d drawToys uses pure path drawing with zero canvas or text allocations');
      const assets = fs.readdirSync(path.join(GAME, 'assets')).sort();
      t.equal(assets, ['art.js', 'art3d.js', 'manifest.json', 'models.js'], 'assets/ strictly 4 files (W3-S4-02 deferred art3d.js)');
      t.equal(BUMPERS.map((b) => b.r), [25, 25, 25], 'all three Thermal Springs bumpers keep r = 25 mm');
    },
  },
  {
    name: 'W3-S5-07-desktop / W3-S1-08 (pb-rig-cap, w3s1-cap-family): desktop High/Medium/Low/2D cap identity, >=4.5:1 143°F & thermometer contrast across heat stops + impact (Full/Reduced/muted), thermal direction, and steel/contact parity',
    viewports: ['desktop'],
    async run(t) { await runCapBrowserCheck(t, false); },
  },
  {
    name: 'W3-S5-07-mobile / W3-S1-08 (pb-rig-cap, w3s1-cap-family): mobile 390/320 portrait & 568 landscape High/2D cap identity, compact phone simplification (<24 CSS px), >=4.5:1 thermometer & pictogram contrast across heat stops + impact',
    viewports: ['mobile'],
    async run(t) { await runCapBrowserCheck(t, true); },
  },
];

async function runCapBrowserCheck(t, isMobile) {
  t.expect(await t.waitIdle(30000), 'rendering ready');
  const origSize = t.page.viewportSize();
  await t.game('applySettings', { sound: false, music: false, ambience: false, tipsSeen: true, motion: 'full' });
  const has3d = (await t.state()).view === '3d';
  const shotBox = async (mx, my, hw, hh, hz = 0) => {
    const clip = await t.page.evaluate(({ mx, my, hw, hh, hz }) => {
      const g = window.__game, flat = g.getState().view === '2d';
      const rect = document.querySelector(flat ? '#c2d' : '#gl').getBoundingClientRect();
      const [cx, cy] = g.viewScreen(mx, my, hz);
      const [rx, ry] = g.viewScreen(mx + hw, my + hh, hz);
      const w = Math.max(16, Math.round(Math.abs(rx - cx) * 2));
      const h = Math.max(16, Math.round(Math.abs(ry - cy) * 2));
      return { x: Math.max(0, Math.round(rect.left + cx - w / 2)), y: Math.max(0, Math.round(rect.top + cy - h / 2)), width: w, height: h };
    }, { mx, my, hw, hh, hz });
    return decodePng(await t.page.screenshot({ clip }));
  };
  const setupTemp = async (temp, motion = 'full', strike = false, fresh = false) => {
    await t.page.evaluate(({ temp, motion, strike, fresh }) => {
      const g = window.__game;
      g.applySettings({ motion, sound: false, music: false, ambience: false, tipsSeen: true });
      if (fresh || strike) { g.newGame({ seed: 5 }); g.pause(); g.act('clock', 600000); }
      g.setState({ features: { springTemp: temp, boilUntil: temp >= 143 ? g.getState().t + 15 : 0 } });
      if (strike) { g.act('placeBall', 150, 917, 0, -500); g.step(1); }
      else { g.act('placeBall', 150, 945, 0, 0); g.step(1); }
    }, { temp, motion, strike, fresh });
    await t.waitFrames(1);
  };
  const out = { viewport: t.viewport.name, tiers: {} };
  try {
    const cases = isMobile
      ? [
          ...(has3d ? [
            { label: 'mobile390-high', tier: 'high', size: { width: 390, height: 844 }, expectCompact: false },
            { label: 'mobile320-high', tier: 'high', size: { width: 320, height: 568 }, expectCompact: true },
          ] : []),
          { label: 'mobile320-2d', tier: '2d', size: { width: 320, height: 568 }, expectCompact: true },
          { label: 'mobile390-2d', tier: '2d', size: { width: 390, height: 844 }, expectCompact: false },
          { label: 'land568-2d', tier: '2d', size: { width: 568, height: 320 }, expectCompact: true },
        ]
      : [
          ...(has3d ? [
            { label: 'desktop-high', tier: 'high', size: origSize, expectCompact: false },
            { label: 'desktop-medium', tier: 'medium', size: origSize, expectCompact: false },
            { label: 'desktop-low', tier: 'low', size: origSize, expectCompact: false },
          ] : []),
          { label: 'desktop-2d', tier: '2d', size: origSize, expectCompact: false },
        ];

    let curSize = origSize;
    for (const cs of cases) {
      if (cs.size.width !== curSize.width || cs.size.height !== curSize.height) {
        await t.page.setViewportSize(cs.size);
        curSize = cs.size;
      }
      await t.game('act', 'tier', cs.tier);
      t.expect(await t.waitIdle(30000), `${cs.label}: ready`);
      await t.waitFrames(1);
      const flat = cs.tier === '2d';
      const rec = { heat: {}, impact: {}, compact: null };

      const stops = (cs.label === 'desktop-high' || cs.label === 'desktop-2d') ? [100, 121.5, 130, 143] : [100, 143];
      for (let si = 0; si < stops.length; si++) {
        const temp = stops[si];
        await setupTemp(temp, 'full', false, si === 0);
        const bi = await t.game('bumperInfo');
        t.expect(Array.isArray(bi) && bi.length === 3, `${cs.label} ${temp}F: bumperInfo returns 3 caps`);
        t.equal(bi.map((q) => q.emblem), ['springs', 'mountain', 'bathhouse'], `${cs.label} ${temp}F: ordered cap emblems`);
        t.expect(bi.every((q) => q.capCompact === cs.expectCompact), `${cs.label} ${temp}F: capCompact=${bi[0].capCompact} expected ${cs.expectCompact} (capCssPx=${bi[0].capCssPx})`);
        rec.compact = { capCompact: bi[0].capCompact, capCssPx: bi[0].capCssPx };
        if (!flat) {
          t.expect(bi.every((q) => q.capOwn), `${cs.label} ${temp}F: each 3D cap owns its material/texture`);
          t.expect(bi.every((q) => /^(700|bold) .*Rokkitt/.test(q.capFont || '')), `${cs.label} ${temp}F: Rokkitt Bold cap font`);
        }
        const crops = [];
        for (let i = 0; i < 3; i++) crops.push(await shotBox(BUMPERS[i].x, BUMPERS[i].y, 26, 26, 28));
        const grids = crops.map((p) => flat
          ? capGrayGrid(p, 12, 0.25, 0.25, 0.75, 0.75)
          : (cs.expectCompact ? capGrayGrid(p, 12, 0.24, 0.24, 0.76, 0.76) : capGrayGrid(p, 12, 0.22, 0.14, 0.78, 0.54)));
        const pairDiffs = [gridDiff(grids[0], grids[1]), gridDiff(grids[0], grids[2]), gridDiff(grids[1], grids[2])];
        const minPair = Math.min(...pairDiffs);
        const diffFloor = 0.035;
        t.expect(minPair >= diffFloor, `${cs.label} ${temp}F: all 3 caps pairwise distinct (min=${minPair} >= ${diffFloor}, diffs=${JSON.stringify(pairDiffs)})`);

        const centerCr = cropContrast(crops[0], 0.18, 0.18, 0.82, 0.82);
        t.expect(centerCr.lo < 0.14, `${cs.label} ${temp}F: cap center carries dark enamel backing (lo=${centerCr.lo})`);

        let legendCr = null;
        if (!flat && !cs.expectCompact) {
          legendCr = cropContrast(crops[0], 0.20, 0.48, 0.80, 0.84);
          t.expect(legendCr.ratio >= 4.5, `${cs.label} ${temp}F: 143°F cap legend composited contrast ${legendCr.ratio}:1 >= 4.5:1 (lo=${legendCr.lo}, hi=${legendCr.hi})`);
        }
        const thermoPng = await shotBox(92, 949, 42, 18, 0);
        const thermoCr = cropContrast(thermoPng, 0.08, 0.08, 0.92, 0.92, 0.98);
        t.expect(thermoCr.ratio >= 4.5, `${cs.label} ${temp}F: 143°F BOIL thermometer contrast ${thermoCr.ratio}:1 >= 4.5:1`);

        rec.heat[temp] = { cap: bi[0].cap, pairDiffs, centerCr, legendCr, thermoCr };
      }

      const ch = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      const cCold = ch(rec.heat[100].cap), cHot = ch(rec.heat[143].cap);
      t.expect(cCold[1] > cCold[0] + 40 && cHot[0] > cHot[2] + 40 && cHot[0] > cCold[0] + 70, `${cs.label}: thermal cap enamel direction preserved (${rec.heat[100].cap} -> ${rec.heat[143].cap})`);

      for (const motion of ['full', 'reduced']) {
        await setupTemp(143, motion, true);
        const hitInfo = await t.page.evaluate(() => {
          const g = window.__game, s = g.getState(), b = s.physics.balls[0], bi = g.bumperInfo()[0], v = g.vfxInfo();
          return { score: s.player.score, vy: b.vy, reduced: s.reduced, skirt: bi.skirt, pulse: v.bumperPulse ? v.bumperPulse[0] : v.bumperRings[0].opacity, rings: v.rings || 0 };
        });
        t.expect(hitInfo.score > 0 && hitInfo.vy > 1400, `${cs.label} Boil ${motion} impact: real kick (vy=${hitInfo.vy.toFixed(0)}, score=${hitInfo.score})`);
        if (motion === 'reduced') {
          t.expect(flat ? hitInfo.rings === 0 : hitInfo.skirt === 0, `${cs.label} Boil reduced: cap stays still on impact`);
        } else {
          t.expect(flat ? hitInfo.rings > 0 : hitInfo.skirt < -3, `${cs.label} Boil full: cap recoils/flashes on impact`);
        }
        const hitCrop = await shotBox(BUMPERS[0].x, BUMPERS[0].y, 26, 26, 28);
        let hitLegendCr = null;
        if (!flat && !cs.expectCompact) {
          hitLegendCr = cropContrast(hitCrop, 0.20, 0.48, 0.80, 0.84);
          t.expect(hitLegendCr.ratio >= 4.5, `${cs.label} Boil ${motion} impact: 143°F legend retains >=4.5:1 under impact light (${hitLegendCr.ratio}:1, lo=${hitLegendCr.lo}, hi=${hitLegendCr.hi})`);
        } else {
          const hitCenterCr = cropContrast(hitCrop, 0.20, 0.20, 0.80, 0.80);
          const minCr = !flat && cs.expectCompact ? 3.0 : 4.5;
          t.expect(hitCenterCr.ratio >= minCr, `${cs.label} Boil ${motion} impact: cap pictogram retains >=${minCr}:1 contrast (${hitCenterCr.ratio}:1, lo=${hitCenterCr.lo}, hi=${hitCenterCr.hi})`);
          if (cs.expectCompact) {
            const hitThermo = cropContrast(await shotBox(92, 949, 42, 18, 0), 0.08, 0.08, 0.92, 0.92, 0.98);
            t.expect(hitThermo.ratio >= 4.5, `${cs.label} Boil ${motion} impact: 143°F BOIL thermometer reading retains >=4.5:1 (${hitThermo.ratio}:1)`);
          }
          hitLegendCr = hitCenterCr;
        }
        rec.impact[motion] = { hitInfo, hitLegendCr };
      }
      out.tiers[cs.label] = rec;
    }
  } finally {
    await t.page.setViewportSize(origSize);
    if (has3d) await t.game('act', 'tier', 'high');
    await t.game('act', 'clock', null);
  }
  t.log(JSON.stringify(out));
}
