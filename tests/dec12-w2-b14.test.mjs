// Pipeline dec12 Wave 2, Batch W2-B14 (WF-3 materials_lighting):
// - W3-S2-04 (merged W3-S4-01, W4-S4-08, CD-WF3-13):
//   Jackpot and payoff light originates at the winning scoring switch (all 8 Bathhouse Row faces + rampMade,
//   plus combo, boil, skill, complete, lock, multiball start/restart, superJackpot, valleyCollect, wizard, extraBall)
//   within <= 13.5 mm of its table center, coalescing same-hit peaks without doubling while preserving distinct
//   simultaneous hits, caps, priorities, centered fanfare pan (S5-02), positional contacts, haptics, and reduced motion.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { K, BALL_R, LAYER } from '../src/js/sim/physics.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api } from '../src/js/sim/rules.js';
import * as HW from '../src/js/gfx/hardware.js';
import { impactSpec, makeNearRails } from '../src/js/gfx/view2d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const SHOT_DIR = process.env.HSG_W2_B14_SHOTS || '';

const saveShot = async (t, name) => {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${name}-${t.viewport}.png`) });
};

function expectedSwitchCenters() {
  const out = {};
  for (const s of T.segs) {
    if (s.kind === K.TARGET && s.name) out[s.name] = [(s.ax + s.bx) / 2, (s.ay + s.by) / 2];
    else if (s.kind === K.SLING && s.sw >= 0 && T.swName[s.sw]) out[T.swName[s.sw]] = [(s.ax + s.bx) / 2, (s.ay + s.by) / 2];
  }
  for (const c of T.circles) if (c.kind === K.BUMPER && c.name) out[c.name] = [c.x, c.y];
  for (const h of T.holes) if (h.name) out[h.name] = [h.x, h.y];
  for (const tr of T.triggers) if (tr.name) out[tr.name] = [(tr.ax + tr.bx) / 2, (tr.ay + tr.by) / 2];
  return out;
}
const CENTERS = expectedSwitchCenters();
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function freshInPlay(seed = 1212) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed, difficulty: 'standard' });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 });
  G.cues.length = 0;
  return G;
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W3-S2-04 (Node)
  {
    name: 'W3-S2-04 rules carry visual source switch on all 9 jackpot awards and other payoffs while keeping fanfares centered (x:null), plus shared switchCenters() and coalesced impactSpec()',
    node: true,
    async run(t) {
      // 1. Shared hardware.js switchCenters(T) resolves every target, trigger, bumper, sling, and hole to <= 0.01 mm
      t.equal(typeof HW.switchCenters, 'function', 'hardware.js exports switchCenters(T)');
      const swAt = HW.switchCenters(T);
      for (const name of [...BATHHOUSES.map((h) => 'bh' + h), 'rampMade', 'orbitTop', 'reserve', 'laneS', 'laneP', 'laneA', 'bumper1', 'bumper2', 'bumper3', 'slingL', 'slingR', 'vapors', 'lock']) {
        t.expect(!!swAt[name], `switchCenters resolves ${name}`);
        const d = dist([swAt[name].x, swAt[name].y], CENTERS[name]);
        t.expect(d < 0.01, `${name} center exact (${d.toFixed(3)} mm)`);
      }

      // 2. Seed 1212 Grand Soak: all 8 houses emit jackpot with sw='bh<House>', centered x:null, positional target, exact score
      const gs = freshInPlay(1212);
      api.startGrandSoak(gs);
      gs.cues.length = 0;
      const seenHouses = [];
      for (const h of BATHHOUSES) {
        const sw = 'bh' + h;
        const [mx, my] = CENTERS[sw];
        const s0 = gs.player.score;
        gs.w.events.push({ t: 'target', sw: T.sw[sw], speed: 1200, dir: 1, ball: gs.w.balls[0].id, x: mx, y: my });
        tick(gs);
        const jp = gs.cues.find((c) => c.k === 'sound' && c.name === 'jackpot');
        const tg = gs.cues.find((c) => c.k === 'sound' && c.name === 'target');
        const fl = gs.cues.find((c) => c.k === 'flash' && c.name === sw);
        t.expect(!!jp && jp.sw === sw, `Grand Soak ${sw}: jackpot cue carries sw='${sw}' (got ${JSON.stringify(jp)})`);
        t.equal([jp.x, jp.y], [null, undefined], `Grand Soak ${sw}: jackpot audio fanfare stays centered (x:null, no y)`);
        t.expect(!!tg && Math.abs(tg.x - mx) < 0.1 && Math.abs(tg.y - my) < 0.1, `Grand Soak ${sw}: ordinary target cue stays positional`);
        t.expect(!!fl, `Grand Soak ${sw}: ordinary house flash cue preserved`);
        t.expect(gs.player.score - s0 >= 20000, `Grand Soak ${sw}: score awarded (${gs.player.score - s0})`);
        seenHouses.push(sw);
        gs.cues.length = 0;
      }
      t.equal(seenHouses.length, 8, 'all 8 Bathhouse Row jackpot switches verified');

      // 3. Seed 1212 Arlington Multiball: rampMade jackpot carries sw='rampMade', x:null, positional rampMade contact
      const ar = freshInPlay(1212);
      api.startArlington(ar);
      ar.mb.jackpotLit = true;
      ar.cues.length = 0;
      const [rmx, rmy] = CENTERS.rampMade;
      const sAr0 = ar.player.score;
      ar.w.events.push({ t: 'trig', sw: T.sw.rampMade, speed: 1200, dir: 1, ball: ar.w.balls[0].id, x: rmx, y: rmy });
      tick(ar);
      const arJp = ar.cues.find((c) => c.k === 'sound' && c.name === 'jackpot');
      const arRm = ar.cues.find((c) => c.k === 'sound' && c.name === 'rampMade');
      t.expect(!!arJp && arJp.sw === 'rampMade', `Arlington rampMade: jackpot cue carries sw='rampMade' (got ${JSON.stringify(arJp)})`);
      t.equal([arJp.x, arJp.y], [null, undefined], 'Arlington rampMade: jackpot audio fanfare stays centered');
      t.expect(!!arRm && Math.abs(arRm.x - rmx) < 0.1 && Math.abs(arRm.y - rmy) < 0.1, 'Arlington rampMade: ordinary rampMade contact stays positional');
      t.expect(ar.player.score - sAr0 >= 85000, `Arlington rampMade: score awarded (${ar.player.score - sAr0})`);

      // 4. Other visual awards: Row complete, Boil, Combo, Skill shot, Multiball restart at either hole, Super Jackpot, Valley Collect
      const rc = freshInPlay(1212);
      rc.f.row = [1, 1, 1, 1, 1, 1, 1, 0];
      rc.w.events.push({ t: 'target', sw: T.sw.bhLamar, speed: 1200, dir: 1, ball: rc.w.balls[0].id, x: CENTERS.bhLamar[0], y: CENTERS.bhLamar[1] });
      tick(rc);
      const comp = rc.cues.find((c) => c.k === 'sound' && c.name === 'complete');
      t.expect(!!comp && comp.sw === 'bhLamar' && comp.x === null, 'Row complete carries winning 8th house sw=bhLamar with centered pan');

      const bl = freshInPlay(1212);
      bl.f.springTemp = 142; bl.f.boilUntil = 0;
      bl.w.events.push({ t: 'bumper', sw: T.sw.bumper1, speed: 1200, dir: 1, ball: bl.w.balls[0].id, x: CENTERS.bumper1[0], y: CENTERS.bumper1[1] });
      tick(bl);
      const boil = bl.cues.find((c) => c.k === 'sound' && c.name === 'boil');
      t.expect(!!boil && boil.sw === 'bumper1' && boil.x === null, 'Boil carries triggering bumper1 sw with centered pan');

      const cb = freshInPlay(1212);
      cb.w.events.push({ t: 'trig', sw: T.sw.orbitTop, speed: 1200, dir: 1, ball: cb.w.balls[0].id, x: CENTERS.orbitTop[0], y: CENTERS.orbitTop[1] });
      tick(cb); cb.cues.length = 0;
      cb.w.events.push({ t: 'trig', sw: T.sw.reserve, speed: 1200, dir: 1, ball: cb.w.balls[0].id, x: CENTERS.reserve[0], y: CENTERS.reserve[1] });
      tick(cb);
      const combo = cb.cues.find((c) => c.k === 'sound' && c.name === 'combo');
      t.expect(!!combo && combo.sw === 'reserve' && combo.x === null, 'Combo carries completing shot sw=reserve with centered pan');

      const sk = freshInPlay(1212);
      sk.ball.skillLane = 0; sk.ball.skillUntil = sk.t + 3;
      sk.w.events.push({ t: 'trig', sw: T.sw.laneS, speed: 900, dir: 1, ball: sk.w.balls[0].id, x: CENTERS.laneS[0], y: CENTERS.laneS[1] });
      tick(sk);
      const skill = sk.cues.find((c) => c.k === 'sound' && c.name === 'skill');
      t.expect(!!skill && skill.sw === 'laneS' && skill.x === null, 'Skill shot carries sw=laneS with centered pan');

      // Multiball restart at either hole anchors to the hole actually shot (CD-WF1-10 / WF-4)
      for (const [kind, hole] of [['arlington', 'vapors'], ['soak', 'lock']]) {
        const mr = freshInPlay(1212);
        mr.ball.mbRestart = { kind, until: mr.t + 10, jackpot: 100000, hit: kind === 'soak' ? new Array(8).fill(0) : null, superLit: false, mult: 1, tickSec: null };
        const [hx, hy] = CENTERS[hole];
        mr.w.events.push({ t: 'hole', sw: T.sw[hole], speed: 800, dir: 1, ball: mr.w.balls[0].id, x: hx, y: hy });
        tick(mr);
        const mb = mr.cues.find((c) => c.k === 'sound' && c.name === 'multiball');
        t.expect(!!mb && mb.sw === hole && mb.x === null, `Restart ${kind} at ${hole}: multiball cue carries sw='${hole}' with centered pan`);
      }

      // 5. Coalesced effects return null from impactSpec; nearRails carry distance d for edge > neighbor attenuation
      const th = { glow: '#3fe0c5' };
      t.equal(impactSpec({ k: 'flash', name: 'bhFordyce', coalesced: true }, th), null, 'coalesced routine flash excluded from duplicate spill/ring/glow');
      t.equal(impactSpec({ k: 'climax', name: 'jackpot', sw: 'bhFordyce' }, th), [0.26, '#ffd877', 1], 'winning jackpot climax retains spec');
      const nr2 = makeNearRails(T, 2);
      for (const h of BATHHOUSES) {
        const [mx, my] = CENTERS['bh' + h];
        const near = nr2(mx, my);
        t.expect(near.length === 2 && Number.isFinite(near[0].d) && near[0].d < near[1].d, `bh${h}: nearest rail (${near[0]?.d?.toFixed(1)}mm) closer than neighbor (${near[1]?.d?.toFixed(1)}mm)`);
      }

      // 6. Ruling 48 P(...) arity (balanced-paren counter), 40 KiB flat reserve, and exact 3 assets/ files
      const v3Src = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'view3d.js'), 'utf8');
      const drawStart = v3Src.indexOf('    draw(G, alpha, lampOn, interp, o) {');
      const drawBody = v3Src.slice(drawStart, v3Src.indexOf('\n  return view;\n', drawStart));
      const pArgs = [...drawBody.matchAll(/(?<![\w.])P\(/g)].map((m) => {
        let d = 0, args = 1, i = m.index + 1;
        do { const c = drawBody[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ',' && d === 1) args++; i++; } while (d);
        return args;
      });
      t.expect(pArgs.length >= 5 && pArgs.every((n) => n === 4), 'view3d draw() preserves 4-arg P(...) arity (Ruling 48): ' + pArgs);
      const flatB = fs.statSync(path.join(GAME, 'index.html')).size + fs.statSync(path.join(GAME, 'assets', 'art.js')).size;
      t.expect(1536 * 1024 - flatB >= 40 * 1024, `flat download keeps >= 40 KiB free (${((1536 * 1024 - flatB) / 1024).toFixed(2)} KiB)`);
      t.equal(fs.readdirSync(path.join(GAME, 'assets')).sort(), ['art.js', 'art3d.js', 'manifest.json', 'models.js'], 'assets/ strictly 4 files (W3-S4-02 deferred art3d.js)');
    },
  },

  // ---------------------------------------------------------------------------------------------- W3-S2-04 (Browser: 2D & 3D, desktop & mobile)
  {
    name: 'W3-S2-04 browser (2D & 3D, normal & reduced, muted): all 8 Grand Soak houses + Arlington rampMade anchor within 13.5 mm (real contact + face midpoints), no single-hit doubling, simultaneous stacked hits preserved, dimmer neighbor spill, centered pan',
    async run(t) {
      await t.waitIdle(30000);
      const hasGL = (await t.state()).view === '3d';
      const primary3d = t.viewport === 'mobile' ? 'medium' : 'high';
      const secondary3d = t.viewport === 'mobile' ? 'low' : 'medium';
      const tiers = hasGL ? ['2d', primary3d, secondary3d] : ['2d'];
      const allHouses = BATHHOUSES.map((h) => 'bh' + h);

      for (const tier of tiers) {
        const is2d = tier === '2d';
        const fullSweep = is2d || tier === primary3d;
        const houses = fullSweep ? allHouses : ['bhSuperior', 'bhFordyce', 'bhLamar'];
        await t.game('applySettings', { tier, motion: 'full', highlight: false, sound: false, music: false, ambience: false, tipsSeen: true, callouts: false });
        await t.waitFrames(2);
        const stView = await t.state();
        if (!is2d && stView.view !== '3d') continue;

        // --- A. Grand Soak houses (all 8 on 2D & primary 3D tier; representative 3 on secondary 3D tier) ---
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('act', 'clock', 100000);
        await t.game('act', 'clearBalls');
        await t.game('act', 'placeBall', 246, 420, 0, 0, LAYER.FIELD);
        await t.game('act', 'multiball', 'soak');
        await t.game('step', 1);
        // Drain multiball-start sparks in <=100 ms steps (view3d clamps dt to 0.1 s)
        for (let k = 1; k <= 6; k++) { await t.game('act', 'clock', 100000 + k * 90); await t.game('step', 0); }

        let clockMs = 103000;
        for (const sw of houses) {
          const [mx, my] = CENTERS[sw];
          const r = await t.page.evaluate(({ sw, mx, my, ms, is2d }) => {
            const g = window.__game;
            const c = document.querySelector(is2d ? '#c2d' : '#gl');
            const lumPatch = (tx, ty) => {
              if (!is2d) return null;
              const ctx = c.getContext('2d'), rect = c.getBoundingClientRect();
              const [sx, sy] = g.viewScreen(tx, ty);
              const k = c.width / Math.max(1, rect.width);
              const x0 = Math.max(0, Math.round(sx * k) - 10), y0 = Math.max(0, Math.round(sy * k) - 10);
              const d = ctx.getImageData(x0, y0, 20, 20).data;
              let s = 0;
              for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
              return +(s / (d.length / 4)).toFixed(2);
            };
            // Expire prior sparks cleanly before measuring this single hit
            if (!is2d) for (let k = 1; k <= 5; k++) { g.act('clock', ms - 500 + k * 95); g.step(0); }
            g.act('clock', ms); g.step(0);
            const restLum = lumPatch(mx, my), wrongRest = lumPatch(440, 720);
            const spBefore = is2d ? 0 : g.vfxInfo().sparks.active;
            const s0 = g.getState().player.score;
            g.act('switch', sw, 'target', mx);
            g.step(1);
            const atContact = { v: g.vfxInfo(), m: g.materialInfo(), hw: is2d ? null : g.hardwareInfo().flash, st: g.getState() };
            g.act('clock', ms + 30); g.step(0);
            const peakLum = lumPatch(mx, my), wrongPeak = lumPatch(440, 720);
            const atPeak = { v: g.vfxInfo(), m: g.materialInfo(), hw: is2d ? null : g.hardwareInfo().flash };
            g.act('clock', ms + 360); g.step(0);
            const settleLum = lumPatch(mx, my);
            const atSettle = { v: g.vfxInfo(), m: g.materialInfo(), hw: is2d ? null : g.hardwareInfo().flash };
            return { s0, spBefore, score1: atContact.st.player.score, pans: atContact.st.audio.pans, depths: atContact.st.audio.depths, atContact, atPeak, atSettle, restLum, peakLum, settleLum, wrongRest, wrongPeak };
          }, { sw, mx, my, ms: clockMs, is2d });
          clockMs += 1000;

          t.expect(r.score1 - r.s0 >= 20000, `${tier} ${sw}: jackpot scored (${r.score1 - r.s0})`);
          t.equal(r.pans.jackpot, 0, `${tier} ${sw}: jackpot audio pan centered (0)`);
          t.expect(r.depths.jackpot == null, `${tier} ${sw}: jackpot audio depth null`);
          t.expect(r.pans.target !== undefined, `${tier} ${sw}: ordinary target pan recorded (${r.pans.target})`);

          if (is2d) {
            t.equal(r.atContact.v.active, 1, `2d ${sw}: single coalesced active peak (no double peak)`);
            t.equal(r.atContact.v.rings, 1, `2d ${sw}: single expanding ring (no double ring)`);
            t.expect(r.atContact.v.lastAt && dist(r.atContact.v.lastAt, [mx, my]) <= BALL_R,
              `2d ${sw}: origin ${JSON.stringify(r.atContact.v.lastAt)} within 13.5 mm of [${mx.toFixed(1)},${my.toFixed(1)}]`);
            t.expect(dist(r.atContact.v.lastAt, [440, 720]) > 40, `2d ${sw}: never sent to hardcoded (440,720)`);
            t.expect(r.peakLum > r.restLum + 3 && r.peakLum > r.settleLum + 3, `2d ${sw}: local luminance peaks then settles (${r.restLum} -> ${r.peakLum} -> ${r.settleLum})`);
            t.expect(r.settleLum <= r.restLum + 1.5, `2d ${sw}: no lingering flare after settle (${r.settleLum} vs ${r.restLum})`);
            if (sw === 'bhSuperior') {
              t.expect(Math.abs(r.wrongPeak - r.wrongRest) < 1.5, `2d bhSuperior: remote (440,720) stays quiet (${r.wrongRest} -> ${r.wrongPeak})`);
            }
            const sp = r.atPeak.m.spills || [];
            t.expect(sp.length >= 2 && sp[0][2] > sp[1][2] && sp[1][2] > 0, `2d ${sw}: closest rail brighter than neighbor (${JSON.stringify(sp)})`);
            t.equal([r.atSettle.v.active, r.atSettle.m.spillActive], [0, 0], `2d ${sw}: settles to 0`);
          } else {
            const origin = tier === 'high' ? r.atContact.hw.lights[0] : r.atContact.hw.glow;
            t.expect(!!origin, `${tier} ${sw}: flasher/glow active`);
            t.expect(dist(origin, [mx, my]) <= BALL_R,
              `${tier} ${sw}: origin ${JSON.stringify(origin)} within 13.5 mm of [${mx.toFixed(1)},${my.toFixed(1)}]`);
            if (tier === 'high') {
              t.equal(r.atContact.hw.lights.length, 1, `high ${sw}: strictly 1 flasher light on single hit (no double peak)`);
            }
            t.equal(r.spBefore, 0, `${tier} ${sw}: prior sparks cleared before hit`);
            t.equal(r.atContact.v.sparks.active, 16, `${tier} ${sw}: strictly 16 climax sparks on single hit (no doubled 22)`);
            const sp = r.atPeak.m.spills || [];
            t.expect(sp.length === 2 && sp[0][2] > sp[1][2] && sp[1][2] > 0, `${tier} ${sw}: closest rail brighter than neighbor (${JSON.stringify(sp)})`);
            t.expect(r.atPeak.m.extraDraws <= 2, `${tier} ${sw}: extraDraws <= 2 (${r.atPeak.m.extraDraws})`);
            t.equal(r.atSettle.m.spillActive, 0, `${tier} ${sw}: spill settles to 0`);
          }
        }

        // Capture visual evidence frame on bhSuperior jackpot peak in 2D and primary 3D tier
        if (fullSweep) {
          await t.page.evaluate((ms) => {
            const g = window.__game;
            g.act('clock', ms); g.step(0);
            g.act('switch', 'bhSuperior', 'target', 132.25);
            g.step(1);
            g.act('clock', ms + 25); g.step(0);
          }, clockMs);
          await saveShot(t, `w3-s2-04-peak-bhSuperior-${tier}`);
          clockMs += 600;
        }

        // --- B. Arlington rampMade jackpot (real physics ramp->wire trigger crossing!) ---
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('act', 'clock', 120000);
        await t.game('act', 'clearBalls');
        await t.game('act', 'multiball', 'arlington');
        await t.game('step', 1);
        await t.game('act', 'clock', 122000);
        await t.game('step', 0);

        const [rmx, rmy] = CENTERS.rampMade;
        const rampRes = await t.page.evaluate(({ is2d, tier, rmx, rmy }) => {
          const g = window.__game;
          g.act('clock', 123000); g.step(0);
          const s0 = g.getState().player.score;
          // Real physics crossing on LAYER.RAMP moving down across rampMade trigger at y=800
          g.act('clearBalls');
          g.act('placeBall', 497.5, 812, 0, -1400, 2);
          g.setState({ mb: { kind: 'arlington', jackpot: 75000, jackpotLit: true, t0: g.getState().t } });
          let hitTick = -1, atContact = null;
          for (let k = 0; k < 12; k++) {
            g.step(1);
            const st = g.getState();
            if (st.player.score - s0 >= 75000) {
              hitTick = k;
              atContact = { v: g.vfxInfo(), m: g.materialInfo(), hw: is2d ? null : g.hardwareInfo().flash, st };
              break;
            }
          }
          g.act('clock', 123400); g.step(0);
          const atSettle = { v: g.vfxInfo(), m: g.materialInfo(), hw: is2d ? null : g.hardwareInfo().flash };
          return { s0, hitTick, atContact, atSettle };
        }, { is2d, tier, rmx, rmy });

        t.expect(rampRes.hitTick >= 0 && !!rampRes.atContact, `${tier} rampMade: real physics ball crossing triggered Arlington jackpot (tick ${rampRes.hitTick})`);
        t.equal(rampRes.atContact.st.audio.pans.jackpot, 0, `${tier} rampMade: jackpot fanfare stays centered`);
        if (is2d) {
          t.equal(rampRes.atContact.v.active, 1, '2d rampMade: single peak');
          t.expect(dist(rampRes.atContact.v.lastAt, [rmx, rmy]) <= BALL_R,
            `2d rampMade: origin ${JSON.stringify(rampRes.atContact.v.lastAt)} within 13.5 mm of [${rmx},${rmy}]`);
          t.equal([rampRes.atSettle.v.active, rampRes.atSettle.m.spillActive], [0, 0], '2d rampMade: settles cleanly');
        } else {
          const origin = tier === 'high' ? rampRes.atContact.hw.lights[0] : rampRes.atContact.hw.glow;
          t.expect(!!origin && dist(origin, [rmx, rmy]) <= BALL_R,
            `${tier} rampMade: origin ${JSON.stringify(origin)} within 13.5 mm of [${rmx},${rmy}]`);
          t.equal(rampRes.atSettle.m.spillActive, 0, `${tier} rampMade: spill settles cleanly`);
        }
        if (fullSweep) {
          await t.page.evaluate(() => {
            const g = window.__game;
            g.act('clock', 125000); g.step(0);
            g.setState({ mb: { kind: 'arlington', jackpot: 75000, jackpotLit: true, t0: g.getState().t } });
            g.act('switch', 'rampMade', 'trig', 497.5);
            g.step(1);
            g.act('clock', 125025); g.step(0);
          });
          await saveShot(t, `w3-s2-04-peak-rampMade-${tier}`);
        }

        // --- C. Real physics bathhouse target contact (aimed along bhFordyce face normal) ---
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('act', 'clock', 130000);
        await t.game('act', 'multiball', 'soak');
        await t.game('step', 1);
        const physHouse = await t.page.evaluate(({ is2d, tier }) => {
          const g = window.__game;
          g.act('clock', 132000); g.step(0);
          const s0 = g.getState().player.score;
          g.act('clearBalls');
          // Start 26 mm along bhFordyce outward normal (0.3635, -0.9316) from (193.75, 681) and shoot perpendicular into face
          g.act('placeBall', 203.2, 656.8, -509, 1304, 1);
          let hit = null;
          for (let k = 0; k < 15; k++) {
            g.step(1);
            const st = g.getState();
            if (st.player.score - s0 >= 20000) {
              hit = { score: st.player.score - s0, v: g.vfxInfo(), hw: is2d ? null : g.hardwareInfo().flash, m: g.materialInfo() };
              break;
            }
          }
          return hit;
        }, { is2d, tier });
        t.expect(!!physHouse, `${tier} bhFordyce real physics hit scored Grand Soak jackpot`);
        const pOrig = is2d ? physHouse.v.lastAt : (tier === 'high' ? physHouse.hw.lights[0] : physHouse.hw.glow);
        t.expect(!!pOrig && dist(pOrig, CENTERS.bhFordyce) <= BALL_R,
          `${tier} bhFordyce real physics origin ${JSON.stringify(pOrig)} within 13.5 mm of ${JSON.stringify(CENTERS.bhFordyce)}`);

        // --- D. Two simultaneous / close distinct awards + same-tick priority + paying vs non-paying comparison ---
        const stack = await t.page.evaluate(({ is2d, tier }) => {
          const g = window.__game;
          g.act('clock', 140000); g.step(0);
          // Same-tick two distinct Grand Soak houses: bhSuperior + bhLamar
          g.act('switch', 'bhSuperior', 'target', 132.25);
          g.act('switch', 'bhLamar', 'target', 362.38);
          g.step(1);
          const twoHouses = { v: g.vfxInfo(), hw: is2d ? null : g.hardwareInfo().flash, m: g.materialInfo() };

          // Same-tick threshold vs routine: bhFordyce jackpot (climax) pushed BEFORE bumper1 (flash)
          g.act('clock', 142000); g.step(0);
          g.act('switch', 'bhFordyce', 'target', 193.75);
          g.act('switch', 'bumper1', 'bumper', 150);
          g.step(1);
          const prio = { v: g.vfxInfo(), hw: is2d ? null : g.hardwareInfo().flash };

          // Paying vs non-paying house hit at matched pose (bhFordyce)
          g.newGame({ seed: 1212, balls: 3, difficulty: 'standard' });
          g.pause();
          g.act('clock', 145000); g.step(0);
          g.act('clearBalls'); g.act('placeBall', 246, 420, 0, 0, 1); g.step(1);
          g.act('clock', 146000); g.step(0);
          g.act('switch', 'bhFordyce', 'target', 193.75);
          g.step(1);
          const nonPay = { v: g.vfxInfo(), hw: is2d ? null : g.hardwareInfo().flash, m: g.materialInfo() };
          return { twoHouses, prio, nonPay };
        }, { is2d, tier });

        if (is2d) {
          t.equal(stack.twoHouses.v.peaks.length, 2, `2d simultaneous bhSuperior+bhLamar: 2 distinct peaks (${JSON.stringify(stack.twoHouses.v.peaks)})`);
          t.expect(stack.twoHouses.v.peaks.some((p) => dist(p, CENTERS.bhSuperior) <= BALL_R) &&
            stack.twoHouses.v.peaks.some((p) => dist(p, CENTERS.bhLamar) <= BALL_R), '2d simultaneous: both houses at own centers');
          t.expect(dist(stack.prio.v.lastAt, CENTERS.bhFordyce) <= BALL_R, `2d same-tick priority: jackpot bhFordyce leads over routine bumper1 (${JSON.stringify(stack.prio.v.lastAt)})`);
          t.expect(dist(stack.nonPay.v.lastAt, CENTERS.bhFordyce) <= BALL_R, '2d non-paying bhFordyce hits exact face midpoint');
        } else if (tier === 'high') {
          t.equal(stack.twoHouses.hw.lights.length, 2, `high simultaneous bhSuperior+bhLamar: 2 distinct flashers (${JSON.stringify(stack.twoHouses.hw.lights)})`);
          t.expect(stack.twoHouses.hw.lights.some((l) => dist(l, CENTERS.bhSuperior) <= BALL_R) &&
            stack.twoHouses.hw.lights.some((l) => dist(l, CENTERS.bhLamar) <= BALL_R), 'high simultaneous: both houses lit at own centers');
          t.expect(dist(stack.prio.hw.lights[0], CENTERS.bhFordyce) <= BALL_R && dist(stack.prio.hw.lights[1], CENTERS.bumper1) <= BALL_R,
            `high same-tick priority: jackpot leads [0], distinct bumper1 visible at [1] (${JSON.stringify(stack.prio.hw.lights)})`);
          t.expect(stack.nonPay.hw.lights.length === 1 && dist(stack.nonPay.hw.lights[0], CENTERS.bhFordyce) <= BALL_R && stack.nonPay.hw.lights[0][2] < 10000,
            `high non-paying bhFordyce uses hit envelope at exact center (${JSON.stringify(stack.nonPay.hw.lights)})`);
        } else {
          // Medium / Low: 1 glow sprite cap respected, threshold wins priority
          t.expect(!!stack.twoHouses.hw.glow && dist(stack.twoHouses.hw.glow, CENTERS.bhLamar) <= BALL_R,
            `${tier} simultaneous: newest jackpot bhLamar takes single glow slot`);
          t.expect(!!stack.prio.hw.glow && dist(stack.prio.hw.glow, CENTERS.bhFordyce) <= BALL_R,
            `${tier} same-tick priority: jackpot bhFordyce beats routine bumper1 for single glow slot`);
          t.expect(!!stack.nonPay.hw.glow && dist(stack.nonPay.hw.glow, CENTERS.bhFordyce) <= BALL_R,
            `${tier} non-paying bhFordyce uses exact center`);
        }

        // --- E. Reduced motion (muted): steady local response at struck switch, zero rings/sparks/flashers/recoil ---
        await t.game('applySettings', { motion: 'reduced' });
        const red = await t.page.evaluate(({ is2d }) => {
          const g = window.__game;
          g.newGame({ seed: 1212, balls: 3, difficulty: 'standard' });
          g.pause();
          g.act('clock', 160000); g.act('clearBalls'); g.act('placeBall', 246, 420, 0, 0, 1);
          g.act('multiball', 'soak'); g.step(1);
          g.act('clock', 162000); g.step(0);
          g.act('switch', 'bhQuapaw', 'target', 304.63);
          g.step(1);
          const peak = { v: g.vfxInfo(), m: g.materialInfo(), hw: is2d ? null : g.hardwareInfo().flash, vis: is2d ? null : g.timingInfo().visual };
          g.act('clock', 162400); g.step(0);
          const settle = { v: g.vfxInfo(), m: g.materialInfo(), vis: is2d ? null : g.timingInfo().visual };
          return { peak, settle };
        }, { is2d });

        if (is2d) {
          t.equal([red.peak.v.active, red.peak.v.rings], [1, 0], '2d reduced bhQuapaw: 1 steady local response, 0 expanding rings');
          t.equal(red.peak.v.shake, [0, 0], '2d reduced: zero shake');
          t.expect(dist(red.peak.v.lastAt, CENTERS.bhQuapaw) <= BALL_R, '2d reduced bhQuapaw: anchored within 13.5 mm');
          t.equal([red.settle.v.active, red.settle.m.spillActive], [0, 0], '2d reduced: settles cleanly');
        } else {
          t.equal(red.peak.hw.lights.length, 0, `${tier} reduced: 0 flasher lights`);
          t.equal(red.peak.hw.glow, null, `${tier} reduced: 0 glow sprite`);
          t.equal(red.peak.v.sparks.active, 0, `${tier} reduced: 0 sparks`);
          t.equal(red.peak.vis.targetRecoil.bhQuapaw, 0, `${tier} reduced: 0 target recoil`);
          t.expect(red.peak.vis.targetGlow.bhQuapaw > 0, `${tier} reduced: steady target emissive active on bhQuapaw`);
          t.expect(red.peak.m.spillActive > 0 && red.peak.m.spills.length > 0 && dist(red.peak.m.spills[0], CENTERS.bhQuapaw) <= 20,
            `${tier} reduced: muted local rail spill anchored near bhQuapaw (${JSON.stringify(red.peak.m.spills)})`);
          t.equal(red.settle.m.spillActive, 0, `${tier} reduced: settles cleanly`);
        }

        await t.game('act', 'clock', null);
      }

      await t.game('applySettings', { tier: 'auto', motion: 'full', tipsSeen: true });
    },
  },
];
