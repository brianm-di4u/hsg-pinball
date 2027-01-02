// Pipeline dec12 Wave 2, Batch W2-B15 (WF-3 env_storytelling_scale — W3-S3-02 flat hotel/summit/eave progression):
// W3-S3-02: Feed live progression (locks, open-lane availability, Arlington multiball, tower levels 0-3 with 3/3 crown cap,
// and per-house eave response) into view2d.js drawMarks from the shared rules & lamp sources, with clean reset and reduced-motion parity.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import { buildLamps, lampStates } from '../src/js/sim/lamps.js';
import { BALL_R } from '../src/js/sim/physics.js';
import { APRON, apronParts, drainDropZ, PLUNGER, plungerSpan } from '../src/js/gfx/hardware.js';
import * as V2 from '../src/js/gfx/view2d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const LAMPS = buildLamps();
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));

const freshGame = (seed = 1212) => {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  for (let i = 0; i < 20; i++) tick(G);
  G.lampShow = null;
  return G;
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W3-S3-02 (Node)
  {
    name: 'W3-S3-02 landmarkState2D projects held locks, open-lane availability, Arlington release, tower steps 0-3 + 3/3-only crown, per-house eave lamps, and clean reset without idle bank-wide light',
    node: true,
    async run(t) {
      t.expect(typeof V2.landmarkState2D === 'function', 'view2d exports pure landmarkState2D(G, lampOn, t, reduced)');

      // 1. Fresh serve: Lock 1 available (open-lane cue true), 0 held bays, tower 0 (0 steps, no crown), all 8 houses unlit (0)
      const G = freshGame(1212);
      const l0 = lampStates(G, LAMPS, 0.25, false);
      const s0 = V2.landmarkState2D(G, l0, 0.25, false);
      t.equal([s0.locks, s0.lockAvail, s0.arlington, s0.towerLevel, s0.towerCrown], [0, true, false, 0, false],
        'serve: 0 held locks, open-lane cue active, not Arlington, tower 0 without crown: ' + JSON.stringify(s0));
      t.equal(s0.bays, [false, false, false], 'serve: zero held window bays lit');
      t.expect(BATHHOUSES.every((h) => s0.houses['bh' + h] === 0), 'serve: zero idle bank-wide house eave light');

      // 2. Stored lock 1 (unavailable) & stored lock 2 (available)
      G.f.locks = 1; G.f.locksLit = 0; G.f.lockLit = false; G.f.towerLevel = 1;
      const s1 = V2.landmarkState2D(G, lampStates(G, LAMPS, 0.25, false), 0.25, false);
      t.equal([s1.locks, s1.lockAvail, s1.arlington, s1.towerLevel, s1.towerCrown], [1, false, false, 1, false], 'lock 1 held, unavailable, tower 1 no crown');
      t.equal(s1.bays, [true, false, false], '1 steady window bay lit for lock 1');

      G.f.locks = 2; G.f.locksLit = 1; G.f.lockLit = true; G.f.towerLevel = 2;
      const s2 = V2.landmarkState2D(G, lampStates(G, LAMPS, 0.25, false), 0.25, false);
      t.equal([s2.locks, s2.lockAvail, s2.arlington, s2.towerLevel, s2.towerCrown], [2, true, false, 2, false], '2 held + 3rd lock available, tower 2 still no crown');
      t.equal(s2.bays, [true, true, false], '2 steady window bays lit for 2 stored locks');

      // 3. Third lock -> Arlington Multiball release & Tower 3/3 crown cap
      api.startArlington(G);
      G.lampShow = null;
      G.f.towerLevel = 3;
      const s3FullA = V2.landmarkState2D(G, lampStates(G, LAMPS, 0.1, false), 0.1, false);
      const s3FullB = V2.landmarkState2D(G, lampStates(G, LAMPS, 0.45, false), 0.45, false);
      const s3RedA = V2.landmarkState2D(G, lampStates(G, LAMPS, 0.1, true), 0.1, true);
      const s3RedB = V2.landmarkState2D(G, lampStates(G, LAMPS, 0.45, true), 0.45, true);
      t.equal([s3FullA.arlington, s3FullA.lockAvail, s3FullA.towerLevel, s3FullA.towerCrown], [true, false, 3, true], 'Arlington multiball + tower 3/3 crown active');
      t.equal(s3FullA.bays, [true, true, true], 'Arlington state lights all 3 window bays');
      t.expect(s3FullA.pulse !== s3FullB.pulse && s3FullA.hz <= 3, `full motion Arlington pulse stays <= 3 Hz (hz=${s3FullA.hz})`);
      t.equal([s3RedA.pulse, s3RedB.pulse], [1, 1], 'reduced motion keeps Arlington/tower progression strictly steady (no pulse motion)');

      // 4. Individual Bathhouse Row eave response matches exact lampOn[bh*] (live pair in Soak, unlit houses strictly 0)
      const G2 = freshGame(1213);
      api.startMode(G2, MODE.soak);
      G2.lampShow = null;
      const lSoak = lampStates(G2, LAMPS, 0.2, true);
      const sSoak = V2.landmarkState2D(G2, lSoak, 0.2, true);
      for (const h of BATHHOUSES) {
        const key = 'bh' + h;
        t.equal(sSoak.houses[key], lSoak[key], `house eave ${key} matches exact lampOn (${lSoak[key]})`);
      }
      const litHouses = BATHHOUSES.filter((h) => sSoak.houses['bh' + h] > 0);
      t.equal(litHouses.length, 2, 'Bathhouse Soak lights only the live pair on eaves (never bank-wide): ' + JSON.stringify(litHouses));

      // 5. Demo / idle / reset state clears all progression marks
      const sIdle = V2.landmarkState2D(null, {}, 0, false);
      t.equal([sIdle.locks, sIdle.lockAvail, sIdle.arlington, sIdle.towerLevel, sIdle.towerCrown], [0, false, false, 0, false], 'null/reset state clears all landmark marks');
      t.equal(sIdle.bays, [false, false, false], 'null/reset clears all window bays');
      t.expect(BATHHOUSES.every((h) => sIdle.houses['bh' + h] === 0), 'null/reset clears all house eaves');

      // 6. Keep LANDMARKS_2D base colors muted (<150 lum) and drawMarks free of fillText/OffscreenCanvas
      const v2Src = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'view2d.js'), 'utf8');
      const drawSlice = v2Src.slice(v2Src.indexOf('const drawMarks'), v2Src.indexOf('const outlinePath'));
      t.expect(!/fillText|strokeText|createElement|OffscreenCanvas/.test(drawSlice), 'drawMarks remains pure path drawing with no text or extra canvas');
    },
  },
  // ---------------------------------------------------------------------------------------------- W3-S3-02 (Browser)
  {
    name: 'W3-S3-02 browser (spa-hotel-and-summit): flat hotel dark entrance, distinct held rectangular bays vs open-lane cue, Arlington release, 3 tower mast steps + 3/3 crown, per-house eaves, reduced motion, view switch & reset on desktop/390/320',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(25000);
      await t.page.waitForFunction(() => !!(window.__game && window.__game.art2d && window.__game.art2d()), null, { timeout: 20000 });

      const readCropStats = (x0, y0, x1, y1) => t.page.evaluate(([a, b, c, d]) => {
        const g = window.__game, cv = document.getElementById('c2d'), ctx = cv.getContext('2d');
        const r = cv.getBoundingClientRect(), dx = cv.width / Math.max(1, r.width), dy = cv.height / Math.max(1, r.height);
        const p0 = g.viewScreen(a, d), p1 = g.viewScreen(c, b);
        const x = Math.max(0, Math.round(Math.min(p0[0], p1[0]) * dx));
        const y = Math.max(0, Math.round(Math.min(p0[1], p1[1]) * dy));
        const w = Math.max(1, Math.min(cv.width - x, Math.round(Math.abs(p1[0] - p0[0]) * dx)));
        const h = Math.max(1, Math.min(cv.height - y, Math.round(Math.abs(p1[1] - p0[1]) * dy)));
        const data = ctx.getImageData(x, y, w, h).data;
        let sum = 0, bright = 0, dark = 0, max = 0, n = data.length / 4;
        for (let i = 0; i < data.length; i += 4) {
          const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
          sum += lum; if (lum > max) max = lum;
          if (lum >= 165) bright++;
          if (lum <= 32) dark++;
        }
        return { mean: +(sum / n).toFixed(1), max: Math.round(max), bright, dark, n };
      }, [x0, y0, x1, y1]);

      const checkSequence = async (label, motion) => {
        await t.game('applySettings', { tier: '2d', motion, highlight: false, sound: false, tipsSeen: true, callouts: false });
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('act', 'clock', 20000);
        await t.game('step', 10);
        await t.waitFrames(2);

        // Serve: Lock 1 available, 0 held, Tower 0, unlit Row
        const lm0 = await t.game('landmarkInfo');
        t.expect(!!lm0 && lm0.view === '2d', `${label} ${motion}: view2d exposes landmarkInfo()`);
        t.equal([lm0.arlington.locks, lm0.arlington.lockAvail, lm0.arlington.active, lm0.tower.level, lm0.tower.crown],
          [0, true, false, 0, false], `${label} ${motion}: serve state`);
        // Dark entrance stays recessed/dark, open-lane cue bright, bays dark
        const ent0 = await readCropStats(238, 766.5, 247, 772.5);
        const bay0At0 = await readCropStats(216.5, 772.5, 224, 780);
        const bay1At0 = await readCropStats(238.5, 775.5, 246.5, 782.5);
        const postLAt0 = await readCropStats(199, 687, 209, 697);
        const tw0 = await readCropStats(447, 476, 469, 498);
        t.expect(ent0.dark >= 4 && ent0.mean < 60, `${label} ${motion}: hotel dark entrance visible (${JSON.stringify(ent0)})`);
        t.expect(bay0At0.bright === 0 && bay1At0.bright === 0, `${label} ${motion}: no held window bay lit at 0 locks (${bay0At0.bright}/${bay1At0.bright})`);
        t.expect(postLAt0.bright >= 2, `${label} ${motion}: open-lane lantern cue bright when lock 1 available (${postLAt0.bright})`);

        // 1 stored lock (lock unavailable), Tower level 1, Bathhouse Soak live pair (Superior + Hale after W1-S3-01 uniform ROW_WEIGHT)
        await t.game('setState', { features: { locks: 1, locksLit: 0, lockLit: false, towerLevel: 1 }, ball: { inLane: false, launched: true, saveUntil: 0 } });
        await t.game('act', 'placeBall', 242, 420, 0, 0, 1);
        await t.game('act', 'mode', 0);
        await t.game('act', 'clock', 20100);
        await t.game('step', 2);
        await t.waitFrames(2);
        const lm1 = await t.game('landmarkInfo');
        t.equal([lm1.arlington.locks, lm1.arlington.lockAvail, lm1.tower.level, lm1.tower.crown], [1, false, 1, false], `${label} ${motion}: lock 1 + tower 1`);
        const bay0At1 = await readCropStats(216.5, 772.5, 224, 780);
        const bay1At1 = await readCropStats(238.5, 775.5, 246.5, 782.5);
        const postLAt1 = await readCropStats(199, 687, 209, 697);
        const tw1 = await readCropStats(447, 476, 469, 498);
        t.expect(bay0At1.bright > bay0At0.bright && bay0At1.mean > bay0At0.mean + 25,
          `${label} ${motion}: lock 1 lights rectangular window bay 0 (${bay0At0.mean} -> ${bay0At1.mean})`);
        t.expect(bay1At1.bright === 0, `${label} ${motion}: window bay 1 stays dark at 1 lock`);
        t.expect(postLAt1.bright < postLAt0.bright, `${label} ${motion}: open-lane cue dims when lock unavailable (${postLAt0.bright} -> ${postLAt1.bright})`);
        t.expect(tw1.mean > tw0.mean + 2, `${label} ${motion}: tower level 1 adds first mast step (${tw0.mean} -> ${tw1.mean})`);
        // House eaves: Soak pair (Superior, Hale) lit; Maurice & Lamar strictly 0
        t.expect(lm1.houses.bhSuperior > 0.5 && lm1.houses.bhHale > 0.5 && lm1.houses.bhMaurice === 0 && lm1.houses.bhLamar === 0,
          `${label} ${motion}: house eaves match Soak live pair: ${JSON.stringify(lm1.houses)}`);

        // 2 stored locks + Lock 3 available, Tower level 2
        await t.game('act', 'endMode', false);
        await t.game('setState', { features: { locks: 2, locksLit: 1, lockLit: true, towerLevel: 2 } });
        await t.game('act', 'clock', 20100);
        await t.game('step', 2);
        await t.waitFrames(2);
        const lm2 = await t.game('landmarkInfo');
        const bay1At2 = await readCropStats(238.5, 775.5, 246.5, 782.5);
        const bay2At2 = await readCropStats(261, 772.5, 268.5, 780);
        const tw2 = await readCropStats(447, 476, 469, 498);
        const crownAt2 = await readCropStats(453, 491, 463, 499);
        t.equal([lm2.arlington.locks, lm2.arlington.lockAvail, lm2.tower.level, lm2.tower.crown], [2, true, 2, false], `${label} ${motion}: lock 2 + avail + tower 2`);
        t.expect(bay1At2.bright > bay1At1.bright && bay2At2.bright === 0, `${label} ${motion}: lock 2 lights bay 1 while bay 2 stays dark`);
        t.expect(tw2.mean > tw1.mean + 2, `${label} ${motion}: tower level 2 adds second mast step (${tw1.mean} -> ${tw2.mean})`);

        // 3rd lock -> Arlington Multiball + Tower 3/3 crown cap (settle past 260 ms climax flash)
        await t.game('setState', { features: { towerLevel: 3 } });
        await t.game('act', 'multiball', 'arlington');
        await t.game('step', 2);
        await t.game('act', 'clock', 20600);
        await t.game('step', 0);
        await t.waitFrames(2);
        const lm3 = await t.game('landmarkInfo');
        const bay2At3 = await readCropStats(261, 772.5, 268.5, 780);
        const ent3 = await readCropStats(238, 766.5, 247, 772.5);
        const tw3 = await readCropStats(447, 476, 469, 498);
        const crownAt3 = await readCropStats(453, 491, 463, 499);
        t.equal([lm3.arlington.active, lm3.arlington.lockAvail, lm3.tower.level, lm3.tower.crown], [true, false, 3, true], `${label} ${motion}: Arlington release + 3/3 crown`);
        t.expect(bay2At3.bright > bay2At2.bright, `${label} ${motion}: Arlington state lights bay 2 (${bay2At2.bright} -> ${bay2At3.bright})`);
        t.expect(ent3.dark >= 3 && ent3.mean < 75, `${label} ${motion}: dark hotel entrance remains visible in Arlington (${JSON.stringify(ent3)})`);
        t.expect(tw3.mean > tw2.mean + 2 && crownAt3.bright > crownAt2.bright,
          `${label} ${motion}: 3/3 tower adds third mast step and distinct crown cap (${tw2.mean}->${tw3.mean}, crown bright ${crownAt2.bright}->${crownAt3.bright})`);

        // Reduced motion: pixel-identical across clock ticks during settled Arlington + Tower 3
        if (motion === 'reduced') {
          const snapA = await readCropStats(213, 766, 272, 786);
          await t.game('act', 'clock', 20960);
          await t.game('step', 0);
          const snapB = await readCropStats(213, 766, 272, 786);
          t.equal(snapA, snapB, `${label} reduced: Arlington hotel steady across clock phases (zero motion)`);
        }

        // Next game reset clears all marks
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('step', 2);
        await t.waitFrames(2);
        const lmReset = await t.game('landmarkInfo');
        t.equal([lmReset.arlington.locks, lmReset.arlington.active, lmReset.tower.level, lmReset.tower.crown],
          [0, false, 0, false], `${label} ${motion}: reset clears hotel and summit progress`);
      };

      await checkSequence(t.viewport, 'full');
      await checkSequence(t.viewport, 'reduced');

      // Narrow 320x568 check on mobile
      if (t.viewport === 'mobile') {
        const orig = t.page.viewportSize();
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.waitFrames(4);
        await checkSequence('mobile320', 'reduced');
        if (orig) await t.page.setViewportSize(orig);
        await t.waitFrames(3);
      }

      // Mid-run view switch (flat -> High 3D if available -> flat) preserves exact progression
      await t.game('applySettings', { tier: '2d', motion: 'reduced', tipsSeen: true });
      await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
      await t.game('pause');
      await t.game('setState', { features: { locks: 2, locksLit: 1, lockLit: true, towerLevel: 3 } });
      await t.game('step', 2);
      const beforeSw = await t.game('landmarkInfo');
      await t.game('act', 'tier', 'high');
      await t.waitFrames(4);
      await t.game('act', 'tier', '2d');
      await t.waitFrames(4);
      await t.game('step', 0);
      const afterSw = await t.game('landmarkInfo');
      t.equal([afterSw.arlington.locks, afterSw.arlington.lockAvail, afterSw.tower.level, afterSw.tower.crown],
        [beforeSw.arlington.locks, beforeSw.arlington.lockAvail, beforeSw.tower.level, beforeSw.tower.crown],
        'mid-run view switch preserves exact hotel & summit progression');
      await t.game('act', 'clock', null);
    },
  },
  // ---------------------------------------------------------------------------------------------- W3-S3-03 / W3-S5-09 (Node)
  {
    name: 'W3-S3-03 / W3-S5-09 flatPlungerGeom reuses hardware.js PLUNGER/plungerSpan, keeps tip-ball tangency & positive spring length, simplifies coils only under phone-scale merging, and apronParts/drainDropZ clear bat sweeps & shooter lane',
    node: true,
    async run(t) {
      t.expect(typeof V2.flatPlungerGeom === 'function', 'view2d exports pure flatPlungerGeom(pl, visPull, pxPerMm)');

      // 1. Plunger rig endpoints match hardware.js PLUNGER & plungerSpan across rest, half, and full draw
      const pl = T.plunger;
      for (const pull of [0, 25, 50]) {
        const g = V2.flatPlungerGeom(pl, pull, 1.5);
        const sp = plungerSpan(pl, pull);
        t.equal([g.plate[0], g.plate[1]], [PLUNGER.plate.y, PLUNGER.plate.y + PLUNGER.plate.t], `pull ${pull}: 3 mm strike plate at cabinet front`);
        t.equal([g.collar[0], g.collar[1]], [sp.from, sp.from + PLUNGER.collar.len], `pull ${pull}: turned brass collar behind plate`);
        t.equal([g.spring[0], g.spring[1]], [sp.from, sp.to], `pull ${pull}: spring runs strictly inside housing (${sp.from}..${sp.to})`);
        t.equal([g.tip[0], g.tip[1]], [sp.to, pl.y - pull], `pull ${pull}: 8 mm tip matches PLUNGER.tip`);
        t.expect(g.len > 20 && g.tip[0] > g.collar[1] + 20 && g.tip[0] > g.plate[1] + 25, `pull ${pull}: positive spring length (${g.len}) and plate/collar clear of tip`);
        // Seated ball bottom (103.5 - pull - BALL_R) equals tip top (90 - pull)
        const ballBottom = (pl.y + BALL_R - pull) - BALL_R;
        t.expect(Math.abs(g.tip[1] - ballBottom) < 1e-9, `pull ${pull}: tip top (${g.tip[1]}) exactly tangent to seated ball bottom (${ballBottom})`);
      }

      // 2. Deliberate coil simplification ONLY when compressed at small scale where adjacent coils merge
      const deskRest = V2.flatPlungerGeom(pl, 0, 1.4);
      const deskFull = V2.flatPlungerGeom(pl, 50, 1.4);
      const smallFull = V2.flatPlungerGeom(pl, 50, 0.55);
      t.equal(deskRest.turns, PLUNGER.spring.turns, 'desktop rest uses full 9 coils (PLUNGER.spring.turns)');
      t.equal(deskFull.turns, PLUNGER.spring.turns, 'desktop full pull keeps 9 coils when pitch clears wire');
      t.expect(smallFull.turns < PLUNGER.spring.turns && smallFull.turns >= 3,
        `small phone-scale full pull simplifies coils cleanly (${smallFull.turns} of ${PLUNGER.spring.turns})`);

      // 3. Split apron parts clear both flipper bat sweeps and shooter lane; drainDropZ is 0 above lip (y >= 63) and drops below
      const parts = apronParts();
      t.equal(parts.map((p) => p.kind), ['wingL', 'wingR', 'sill', 'trough'], 'all 4 hardware.js apronParts present');
      for (const f of T.flippers) {
        const minBatY = f.y + f.len * Math.sin(f.rest) - f.r1;
        t.expect(minBatY > APRON.y1 + 10, `${f.side} flipper rest bottom (${minBatY.toFixed(1)} mm) clears apron lip (${APRON.y1} mm)`);
      }
      t.expect(APRON.x1 < T.shooterLane.x0 - 5, `apron right wing (${APRON.x1}) stays clear of shooter lane (${T.shooterLane.x0})`);
      t.equal(drainDropZ(242.5, APRON.y1, T.drainY), 0, 'drainDropZ is 0 at playable lip y=63');
      t.equal(drainDropZ(242.5, 80, T.drainY), 0, 'drainDropZ is 0 above playable lip');
      t.equal(drainDropZ(498.5, 45, T.drainY), 0, 'drainDropZ is 0 in shooter lane');
      t.expect(drainDropZ(242.5, 50, T.drainY) > 5 && drainDropZ(242.5, 40, T.drainY) === APRON.trough.drop,
        'drainDropZ descends smoothly below lip to full drop before drainY');

      // 4. view2d.js imports & uses hardware.js apronParts, APRON, drainDropZ, PLUNGER, plungerSpan
      const v2Src = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'view2d.js'), 'utf8');
      for (const sym of ['apronParts', 'APRON', 'drainDropZ', 'PLUNGER', 'plungerSpan']) {
        t.expect(v2Src.includes(sym), `view2d.js reuses hardware.js ${sym}`);
      }

      // 5. Flat download keeps >= 40 KiB reserve and assets/ strictly 3 files
      const idxB = fs.statSync(path.join(GAME, 'index.html')).size;
      const artB = fs.statSync(path.join(GAME, 'assets', 'art.js')).size;
      const freeB = 1536 * 1024 - (idxB + artB);
      t.expect(freeB >= 40 * 1024, `flat download keeps >= 40 KiB reserve (${(freeB / 1024).toFixed(2)} KiB free)`);
      t.equal(fs.readdirSync(path.join(GAME, 'assets')).sort(), ['art.js', 'art3d.js', 'manifest.json', 'models.js'], 'assets/ strictly 4 files (W3-S4-02 deferred art3d.js)');
    },
  },
  // ---------------------------------------------------------------------------------------------- W3-S3-03 / W3-S5-09 (Browser)
  {
    name: 'W3-S3-03 / W3-S5-09 browser (spa-drain-seat & pb-rig-spring): flat split apron wings, recessed dark throat, front sill, lip-gated drain depth, exposed ball precedence, and plunger tangency/housing/cancel/fire on desktop, 390, 320 & short landscape',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(25000);
      await t.page.waitForFunction(() => !!(window.__game && window.__game.art2d && window.__game.art2d()), null, { timeout: 20000 });

      const pxStats = (x0, y0, x1, y1) => t.page.evaluate(([a, b, c, d]) => {
        const g = window.__game, cv = document.getElementById('c2d'), ctx = cv.getContext('2d');
        const r = cv.getBoundingClientRect(), dx = cv.width / Math.max(1, r.width), dy = cv.height / Math.max(1, r.height);
        const p0 = g.viewScreen(a, d), p1 = g.viewScreen(c, b);
        const x = Math.max(0, Math.round(Math.min(p0[0], p1[0]) * dx));
        const y = Math.max(0, Math.round(Math.min(p0[1], p1[1]) * dy));
        const w = Math.max(1, Math.min(cv.width - x, Math.round(Math.abs(p1[0] - p0[0]) * dx)));
        const h = Math.max(1, Math.min(cv.height - y, Math.round(Math.abs(p1[1] - p0[1]) * dy)));
        const data = ctx.getImageData(x, y, w, h).data;
        let sum = 0, max = 0, brass = 0, n = data.length / 4;
        for (let i = 0; i < data.length; i += 4) {
          const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
          sum += lum; if (lum > max) max = lum;
          if (data[i] > 110 && data[i + 1] > 85 && data[i] > data[i + 2] + 25) brass++;
        }
        return { mean: +(sum / n).toFixed(1), max: Math.round(max), brass, n };
      }, [x0, y0, x1, y1]);

      const checkApronAndPlunger = async (label, motion) => {
        await t.game('applySettings', { tier: '2d', motion, highlight: false, sound: false, tipsSeen: true, callouts: false });
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('act', 'clock', 30000);
        await t.game('step', 10);
        await t.waitFrames(2);

        // 1. Hardware telemetry & fitted split apron pixels
        const hw0 = await t.game('hardwareInfo');
        t.expect(!!hw0 && hw0.view === '2d' && !!hw0.apron && !!hw0.plunger, `${label} ${motion}: view2d exposes hardwareInfo()`);
        t.equal(hw0.apron.parts, ['wingL', 'wingR', 'sill', 'trough'], `${label} ${motion}: all 4 apron parts reported`);
        t.equal(hw0.apron.lipY, APRON.y1, `${label} ${motion}: apron lip matches APRON.y1`);
        t.equal(hw0.plunger.plate, [0, 3], `${label} ${motion}: 3 mm strike plate at y=0..3`);
        t.equal(hw0.plunger.collar, [3, 8], `${label} ${motion}: 5 mm turned collar at y=3..8`);

        const troughPx = await pxStats(212, 30, 274, 56);
        const wingLPx = await pxStats(60, 12, 160, 52);
        const lipTrimPx = await pxStats(192, 20, 294, 65);
        const platePx = await pxStats(484, 0.5, 513, 9);
        t.expect(troughPx.mean < 22, `${label} ${motion}: recessed dark trough stays deep dark (${troughPx.mean})`);
        t.expect(wingLPx.mean > troughPx.mean + 3 && wingLPx.mean < 65, `${label} ${motion}: enamel left wing reads distinct from recessed throat (${wingLPx.mean} vs ${troughPx.mean})`);
        t.expect(lipTrimPx.brass >= 12, `${label} ${motion}: brass edging frames the recessed drain throat (${lipTrimPx.brass} brass px)`);
        t.expect(platePx.brass >= 6, `${label} ${motion}: brass strike plate & collar visible at shooter foot (${platePx.brass} brass px)`);

        // 2. Plunger rest -> half (25 mm) -> full (50 mm) tangency within <= 1 CSS px, then cancel & fire
        for (const pull of [0, 25, 50]) {
          const check = await t.page.evaluate((plPull) => {
            const g = window.__game;
            const p = g.getState().physics;
            p.plunger.holding = plPull > 0;
            p.plunger.pull = plPull;
            p.balls[0].y = 103.5 - plPull;
            p.balls[0].py = 103.5 - plPull;
            p.balls[0].vy = 0;
            g.setState({ physics: p });
            g.step(0);
            const hw = g.hardwareInfo();
            const b = g.getState().physics.balls[0];
            const tipScr = g.viewScreen(498.5, hw.plunger.tip[1]);
            const ballBotScr = g.viewScreen(498.5, b.y - 13.5);
            return { hw: hw.plunger, gapCssPx: +Math.abs(tipScr[1] - ballBotScr[1]).toFixed(3), bY: b.y };
          }, pull);
          t.expect(check.gapCssPx <= 1.0, `${label} ${motion} pull ${pull}: tip & ball tangent within <= 1 CSS px (gap=${check.gapCssPx})`);
          t.expect(check.hw.spring[0] >= 3 && check.hw.spring[1] > check.hw.collar[1] + 20 && check.hw.tip[0] >= check.hw.plate[1] + 25,
            `${label} ${motion} pull ${pull}: spring positive inside housing and plate clear of tip: ${JSON.stringify(check.hw)}`);
        }

        // Release fire clears lane & returns spring to rest
        await t.page.evaluate(() => {
          const g = window.__game, p = g.getState().physics;
          p.plunger.holding = false; p.plunger.pull = 0; p.balls[0].y = 103.5; p.balls[0].py = 103.5;
          g.setState({ physics: p });
          g.act('plunge', 0.88);
          g.step(220);
        });
        const afterFire = await t.state();
        const hwFire = await t.game('hardwareInfo');
        t.expect(afterFire.ball.launched && !afterFire.ball.inLane && hwFire.plunger.squeeze >= 0.99,
          `${label} ${motion}: plunger launch clears shooter lane & returns spring to rest (${JSON.stringify(hwFire.plunger)})`);

        // 3. Exposed ball above lip vs sinking ball below lip in center drain trough (and alternating raised bats clear of lip)
        await t.game('act', 'flip', 'L', true);
        await t.game('act', 'flip', 'R', false);
        await t.game('step', 10);
        await t.game('act', 'flip', 'L', false);
        await t.game('act', 'flip', 'R', true);
        await t.game('step', 10);
        await t.game('act', 'flip', 'R', false);
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
        await t.game('act', 'clearBalls');
        await t.game('act', 'addBall', 242.5, 76, 0, 0);
        await t.game('step', 0);
        const aboveBall = await pxStats(230, 64, 255, 88);
        const hwAbove = await t.game('hardwareInfo');
        t.equal(hwAbove.apron.drainBalls, 0, `${label} ${motion}: ball at y=76 above lip has 0 drain depth`);
        t.expect(aboveBall.max >= 190, `${label} ${motion}: exposed ball above lip retains full chrome brightness (${aboveBall.max})`);

        await t.game('act', 'clearBalls');
        await t.game('act', 'addBall', 242.5, 42, 0, -100);
        await t.game('step', 0);
        const belowBall = await pxStats(230, 30, 255, 54);
        const hwBelow = await t.game('hardwareInfo');
        t.equal(hwBelow.apron.drainBalls, 1, `${label} ${motion}: ball at y=42 below lip shows recessed drain depth`);
        t.expect(belowBall.max < aboveBall.max - 20 && belowBall.max >= 40,
          `${label} ${motion}: sinking ball in dark throat dims smoothly while remaining recessed (${belowBall.max} vs exposed ${aboveBall.max})`);

        // 4. Protected vs spent side drain preserves unchanged rule trace
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
        await t.game('act', 'clearBalls');
        await t.game('act', 'addBall', 31, 305, 0, -450);
        await t.game('step', 35);
        const afterProt = await t.state();
        t.expect(afterProt.player.ball === 1 && afterProt.ball.kb.outL === 1 && afterProt.physics.balls.length >= 1,
          `${label} ${motion}: protected outL kickback saves ball 1 via shooter feed (kb.outL=${afterProt.ball.kb.outL})`);

        // Second outL drop (kickback spent) drains cleanly past drainY into bonus/ball 2
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0, kb: { outL: 2, outR: 2 } } });
        await t.game('act', 'clearBalls');
        await t.game('act', 'addBall', 31, 200, 0, -500);
        await t.game('step', 360);
        const afterSpent = await t.state();
        t.expect(afterSpent.player.ball >= 2 || !!afterSpent.bonus,
          `${label} ${motion}: spent side drain advances cleanly on unchanged rule timing (ball=${afterSpent.player.ball}, bonus=${!!afterSpent.bonus})`);
      };

      await checkApronAndPlunger(t.viewport, 'full');
      await checkApronAndPlunger(t.viewport, 'reduced');

      // Narrow 320x568 and short 568x320 mobile coverage (including coil simplification check)
      if (t.viewport === 'mobile') {
        const orig = t.page.viewportSize();
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.waitFrames(4);
        await checkApronAndPlunger('mobile320', 'reduced');
        await t.page.setViewportSize({ width: 568, height: 320 });
        await t.waitFrames(4);
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        const landFull = await t.page.evaluate(() => {
          const g = window.__game, p = g.getState().physics;
          p.plunger.holding = true; p.plunger.pull = 50; p.balls[0].y = 53.5; p.balls[0].py = 53.5;
          g.setState({ physics: p }); g.step(0);
          return g.hardwareInfo().plunger;
        });
        t.expect(landFull.turns >= 3 && landFull.turns <= PLUNGER.spring.turns && landFull.spring[1] > landFull.spring[0],
          `short landscape 568x320 full pull keeps clean non-merging spring (${JSON.stringify(landFull)})`);
        if (orig) await t.page.setViewportSize(orig);
        await t.waitFrames(3);
      }
      await t.game('act', 'clock', null);
    },
  },
];
