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

        // 1 stored lock (lock unavailable), Tower level 1, Bathhouse Soak live pair (Hale + Maurice)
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
        // House eaves: Soak pair (Hale, Maurice) lit; Superior & Lamar strictly 0
        t.expect(lm1.houses.bhHale > 0.5 && lm1.houses.bhMaurice > 0.5 && lm1.houses.bhSuperior === 0 && lm1.houses.bhLamar === 0,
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
];
