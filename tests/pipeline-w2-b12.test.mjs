// Pipeline wave 2, batch W2-B12: mechanics/tone unity & visual parity (W1-S5-02, W1-S5-01, W1-S1-11, W1-S5-03).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, WIZARD, MODES, SOAK } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, CALM } from '../src/js/sim/lamps.js';
import { AMBIENCE_FOR, SCENES } from '../src/js/ui/music.js';
import { MODE_ART } from '../src/js/gfx/view3d.js';
import { TICK } from '../src/js/sim/physics.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b12', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };

const T = compileTable(spec);
const L = buildLamps();
const run = (G, seconds) => { for (let i = 0; i < Math.round(seconds / TICK); i++) tick(G); };
const fresh = (seed = 5) => {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  run(G, 0.5);
  G.ball.inLane = false; G.ball.launched = true; G.ball.skillUntil = 0;
  G.w.balls[0].x = 240; G.w.balls[0].y = 420; G.w.balls[0].vx = 0; G.w.balls[0].vy = 0; G.w.balls[0].held = { sw: -2, since: G.t };
  return G;
};
const fireHole = (G, holeName, ball) => {
  const h = T.holes.find((q) => q.name === holeName);
  ball.x = h.x; ball.y = h.y; ball.vx = 0; ball.vy = 0; ball.held = { sw: h.sw };
  G.w.events.push({ t: 'hole', sw: h.sw, ball: ball.id, x: h.x, y: h.y });
  tick(G);
};
const dmds = (G) => G.cues.filter((c) => c.k === 'dmd');
const sample = (G, name, reduced = false) => Array.from({ length: 40 }, (_, i) => lampStates(G, L, i * 0.05, reduced)[name]);
const peak = (G, name, reduced = false) => Math.max(...sample(G, name, reduced));
const least = (G, name, reduced = false) => Math.min(...sample(G, name, reduced));

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W1-S5-02
  {
    name: 'W1-S5-02 Valley of the Vapors: lockHole scores a wizard shot during ALL SHOTS LIT, kicks out, and still ignores wizard scoring during cooldown',
    node: true,
    async run(t) {
      const G = fresh(7);
      api.startValley(G);
      run(G, 3.2);   // multiball balls launched, wizard active
      t.expect(G.mb && G.mb.kind === 'valley' && !G.mb.cooldown, 'Valley active');
      const b0 = G.w.balls[0];
      G.cues.length = 0;
      const beforeScore = G.player.score;
      const beforeTotal = G.mb.total;
      const beforeShots = G.mb.shots;
      const mult = G.mb.mult;
      // Trigger lock hole during Valley ALL SHOTS LIT
      fireHole(G, 'lock', b0);
      t.equal(G.mb.shots, beforeShots + 1, 'lockHole increments wizard shot count');
      t.equal(G.mb.total - beforeTotal, WIZARD.shot * mult, 'lockHole adds WIZARD.shot * mult to wizard pot');
      t.equal(G.player.score - beforeScore, WIZARD.shot * mult, 'lockHole pays wizard score (not plain 2,500)');
      t.expect(dmds(G).some((d) => d.text === 'VALLEY OF THE VAPORS'), 'Valley DMD callout fires on lockHole');
      // Ball stays in play and kicks out after the 0.6 s saucer hold
      t.expect(G.w.balls.some((b) => b.id === b0.id), 'ball stays in play (not swallowed as a lock)');
      run(G, 0.8);
      const afterBall = G.w.balls.find((b) => b.id === b0.id);
      t.expect(afterBall && !afterBall.held, 'ball kicked out after 0.6 s hold');

      // Six shots (including lockHole) arm the Vapors finale collect; Vapors collects the full pot
      G.cues.length = 0;
      while (G.mb.shots < 6) fireHole(G, 'lock', G.w.balls[0]);
      t.equal(G.mb.shots, 6, '6 shots arm the finale collect');
      t.expect(dmds(G).some((d) => d.sub && d.sub.includes('VAPORS')), 'DMD cues VAPORS collect at 6 shots');
      const potBeforeCollect = G.mb.total;
      const scoreBeforeCollect = G.player.score;
      G.cues.length = 0;
      fireHole(G, 'vapors', G.w.balls[0]);
      t.equal(G.player.score - scoreBeforeCollect, potBeforeCollect + 5000, 'Vapors collects the full pot built via lockHole (+5,000 scoop entry)');
      t.expect(dmds(G).some((d) => d.text === 'VALLEY COLLECTED'), 'VALLEY COLLECTED callout fired');
      t.equal([G.mb.shots, G.mb.total], [0, 0], 'pot and shots reset after collect');

      // During post-wizard cooldown, lockHole must NOT pay wizard score
      G.mb.cooldown = true;
      const sCool = G.player.score;
      fireHole(G, 'lock', G.w.balls[0]);
      t.equal(G.player.score - sCool, 2500, 'during cooldown lockHole pays plain 2,500');
      t.equal(G.mb.shots, 0, 'during cooldown lockHole does not increment wizard shots');
    },
  },
  {
    name: 'W1-S5-02 Valley of the Vapors: once mb.shots >= 6, arrowVapors and wizard star visually elevate above the other 4 arrows in both full and reduced motion',
    node: true,
    async run(t) {
      const G = fresh(8);
      api.startValley(G);
      G.lampShow = null;
      const others = ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowLock'];

      // Below 6 shots: all 5 arrows flash at full peak (1.0); wizard star is steady 1
      G.mb.shots = 5;
      for (const n of [...others, 'arrowVapors']) t.equal(peak(G, n, false), 1, n + ' peaks at 1 before 6 shots');
      t.equal([least(G, 'wizard', false), peak(G, 'wizard', false)], [1, 1], 'wizard star steady 1 before 6 shots');

      // At 6+ shots: arrowVapors and wizard star flash fast to 1.0 while the other 4 arrows step down
      G.mb.shots = 6;
      t.equal(peak(G, 'arrowVapors', false), 1, 'arrowVapors peaks at 1 when armed');
      t.expect(least(G, 'arrowVapors', false) <= 0.4, 'arrowVapors flashes in full motion when armed: low ' + least(G, 'arrowVapors', false));
      t.equal(peak(G, 'wizard', false), 1, 'wizard star peaks at 1 when armed');
      t.expect(least(G, 'wizard', false) < 0.3, 'wizard star elevates to fast flash when armed');
      for (const n of others) {
        t.expect(peak(G, n, false) <= 0.7 && peak(G, n, false) >= 0.4, n + ' steps back below arrowVapors when armed: ' + peak(G, n, false));
      }

      // Under reduced motion: nothing varies with t, and arrowVapors + wizard still lead clearly
      t.equal([least(G, 'arrowVapors', true), peak(G, 'arrowVapors', true)], [1, 1], 'reduced: arrowVapors steady 1');
      t.equal([least(G, 'wizard', true), peak(G, 'wizard', true)], [1, 1], 'reduced: wizard star steady 1');
      for (const n of others) {
        t.equal([least(G, n, true), peak(G, n, true)], [CALM.next, CALM.next], 'reduced: ' + n + ' steps back to CALM.next (' + CALM.next + ')');
      }
    },
  },
  // ------------------------------------------------------------------------------------------------------ W1-S5-01
  {
    name: 'W1-S5-01 Raid! 1967 announces CLUB LEAD FOUND on bathhouse hits (never SLOT MACHINE FOUND), Coaster Hill scores bonus coaster drops on rampMade and lights arrowRamp, and Soak steps sequentially north-to-south',
    node: true,
    async run(t) {
      // 1. Raid! 1967 Phase 1 callout
      const R = fresh(11);
      api.startMode(R, MODES.findIndex((m) => m.id === 'raid'));
      run(R, 2.4);
      R.cues.length = 0;
      const litIdx = R.mode.lit[0];
      const bhName = 'bh' + ['Superior', 'Hale', 'Maurice', 'Fordyce', 'Quapaw', 'Ozark', 'Buckstaff', 'Lamar'][litIdx];
      R.w.events.push({ t: 'hit', sw: T.sw[bhName], ball: R.w.balls[0].id, x: 160, y: 670, speed: 900, dir: 1 });
      tick(R);
      t.expect(dmds(R).some((d) => d.text === 'CLUB LEAD FOUND'), 'Raid Phase 1 announces CLUB LEAD FOUND');
      t.expect(!dmds(R).some((d) => /SLOT MACHINE/.test(d.text)), 'Raid Phase 1 never says SLOT MACHINE FOUND on a bathhouse');

      // 2. Coaster Hill bonus coaster drop on Mountain Tower rampMade
      const C = fresh(12);
      api.startMode(C, MODES.findIndex((m) => m.id === 'coaster'));
      run(C, 2.4);
      C.lampShow = null;
      t.equal(peak(C, 'arrowOrbit', false), 1, 'Coaster Hill lights arrowOrbit');
      t.equal(peak(C, 'arrowRamp', false), 1, 'Coaster Hill lights arrowRamp for bonus coaster drops');
      C.cues.length = 0;
      const sBeforeRamp = C.player.score;
      C.w.events.push({ t: 'hit', sw: T.sw.rampMade, ball: C.w.balls[0].id, x: 400, y: 800, speed: 900, dir: 1 });
      tick(C);
      t.equal(C.mode.progress, 1, 'rampMade advances Coaster Hill progress');
      t.expect(C.player.score - sBeforeRamp >= 45000, 'rampMade pays bonus coaster drop score (>= 45,000): ' + (C.player.score - sBeforeRamp));
      t.expect(dmds(C).some((d) => d.text === 'COASTER DROP 1'), 'rampMade announces COASTER DROP 1');
      // Orbit lap still works alongside ramp drop
      const sBeforeOrbit = C.player.score;
      C.w.events.push({ t: 'hit', sw: T.sw.orbitTop, ball: C.w.balls[0].id, x: 100, y: 900, speed: 900, dir: 1 });
      tick(C);
      t.equal(C.mode.progress, 2, 'orbitTop still advances Coaster Hill');
      t.expect(C.player.score - sBeforeOrbit >= 35000, 'orbitTop pays lap score');
      t.expect(dmds(C).some((d) => d.text === 'COASTER LAP 2'), 'orbitTop announces COASTER LAP 2');

      // 3. Bathhouse Soak sequential north-to-south stepping (W1-S2-06 / f479bf1 regression)
      const S = fresh(13);
      api.startMode(S, MODES.findIndex((m) => m.id === 'soak'));
      // W1-S3-01 lifts all 8 houses >= 0.03, ending the OQ-WF6-R3-02 interim Superior + Hale skip so Soak starts at Superior + Hale (0, 1)
      t.equal(S.mode.lit, [0, 1], 'Soak starts at Superior + Hale (0, 1) now that all 8 houses reach >= 0.03');
      run(S, 2.2 + SOAK.dwell + 0.1);
      t.equal(S.mode.lit, [1, 2], 'Soak steps sequentially south to Hale + Maurice (1, 2)');

      // 4. Ambience routing data check
      t.equal(AMBIENCE_FOR['mode:tub'], 'tub', 'Tub Race routes to tub ambience');
      t.equal(AMBIENCE_FOR['mode:coaster'], 'coaster', 'Coaster Hill routes to coaster ambience');
      t.expect(!!SCENES.tub && !!SCENES.coaster, 'tub and coaster ambience scenes exist');
    },
  },
  {
    name: 'W1-S5-01 Tub Race and Coaster Hill live ambience beds switch on mode start and stay within mix limits',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      for (let i = 0; i < 40; i++) { if ((await t.state()).audio.ctx) break; await t.page.waitForTimeout(50); }
      const render = (name) => t.page.evaluate((n) => window.__game.audioRender(n, 30, false, 0.6), name);
      for (const name of ['tub', 'coaster']) {
        const r = await render(name);
        t.log(`${name} ambience: peak ${r.peak}, rms ${r.rmsDb} dBFS, silence ${r.longestSilence} s`);
        t.expect(r.peak < 0.07, `${name}: peak ${r.peak} < 0.07`);
        t.expect(r.rmsDb >= -52 && r.rmsDb <= -38, `${name}: rms ${r.rmsDb} dBFS in [-52, -38]`);
        t.expect(r.longestSilence <= 2, `${name}: longestSilence ${r.longestSilence} <= 2 s`);
      }
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('act', 'mode', 4); await t.game('step', 4);   // Tub Race
      let s = await t.state();
      t.equal(s.audio.ambience, 'tub', 'Tub Race activates tub ambience live');
      await t.game('act', 'endMode', false);
      await t.game('act', 'mode', 5); await t.game('step', 4);   // Coaster Hill
      s = await t.state();
      t.equal(s.audio.ambience, 'coaster', 'Coaster Hill activates coaster ambience live');
    },
  },
  // ------------------------------------------------------------------------------------------------------ W1-S1-11
  {
    name: 'W1-S1-11 MODE_ART.map maps valley and tower to palm-free pf-mountain, soak to pf-row, and removes pf-vapors',
    node: true,
    async run(t) {
      t.equal(MODE_ART.map.valley, 'pf-mountain', 'valley uses palm-free pf-mountain (CD-WF1-07)');
      t.equal(MODE_ART.map.tower, 'pf-mountain', 'tower uses bundled pf-mountain (OQ-WF1-02)');
      t.equal(MODE_ART.map.soak, 'pf-row', 'soak uses bundled pf-row (OQ-WF1-02)');
      t.expect(!Object.values(MODE_ART.map).includes('pf-vapors'), 'pf-vapors (with palm trees) is not referenced in MODE_ART.map');
    },
  },
  {
    name: 'W1-S1-11 in 3D: Valley, Tower, Bathhouse Soak and Grand Soak each fade in their remapped art (pf-mountain / pf-row)',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'reduced', tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause'); await t.game('step', 10);
      t.equal((await t.state()).view, '3d', '3D view active');
      await t.game('act', 'mode', 0); await t.waitFrames(4);
      let m = await t.game('modeInfo');
      t.expect(m.art.soak > 0.95, 'Bathhouse Soak fades in pf-row: ' + m.art.soak);
      await shot(t, 'w1-s1-11-soak');
      await t.game('act', 'endMode', false);
      await t.game('act', 'mode', 3); await t.waitFrames(4);
      m = await t.game('modeInfo');
      t.expect(m.art.tower > 0.95, 'Tower Climb fades in pf-mountain: ' + m.art.tower);
      await shot(t, 'w1-s1-11-tower');
      await t.game('act', 'endMode', false);
      await t.game('act', 'multiball', 'soak'); await t.waitFrames(4);
      m = await t.game('modeInfo');
      t.expect(m.art.soak > 0.95, 'Grand Soak multiball fades in pf-row: ' + m.art.soak);
      await shot(t, 'w1-s1-11-grand-soak');
      await t.game('act', 'multiball', 'valley'); await t.waitFrames(4);
      m = await t.game('modeInfo');
      t.expect(m.art.valley > 0.95, 'Valley of the Vapors wizard mode fades in palm-free pf-mountain: ' + m.art.valley);
      await shot(t, 'w1-s1-11-valley');
    },
  },
  // ------------------------------------------------------------------------------------------------------ W1-S5-03
  {
    name: 'W1-S5-03 2D fallback skips vis:none walls, draws thermal teal/gold bumpers (#3fe0c5/#ffd877), and composites paintLabels()',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tier: '2d', motion: 'reduced', tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause'); await t.game('step', 10);
      await t.page.waitForFunction(() => window.__game.art2d(), null, { timeout: 15000 });
      await t.waitFrames(4);
      t.equal((await t.state()).view, '2d', '2D fallback active');
      await shot(t, 'w1-s5-03-2d-fallback');
      // Sample pixels on #c2d at bumper1: W3-S5-07 (Rulings 39/69) added a dark enamel seat (#09070f) + bright emblem inside r=11 mm,
      // retaining thermal teal enamel (#3fe0c5 at 16 mm), warm brass outer rim (#ffd877 at r=25 mm), and zero hot pink #ff5aa0.
      const px = await t.page.evaluate(() => {
        const g = window.__game, c = document.querySelector('#c2d'), ctx = c.getContext('2d');
        const r = c.getBoundingClientRect(), dpr = c.width / r.width;
        const at = (x, y) => {
          const p = g.viewScreen(x, y);
          const d = ctx.getImageData(Math.round(p[0] * dpr), Math.round(p[1] * dpr), 1, 1).data;
          return [d[0], d[1], d[2]];
        };
        const scanBox = (xA, yA, xB, yB) => {
          const a = g.viewScreen(xA, yB), b = g.viewScreen(xB, yA);
          const x0 = Math.max(0, Math.round(Math.min(a[0], b[0]) * dpr)), y0 = Math.max(0, Math.round(Math.min(a[1], b[1]) * dpr));
          const x1 = Math.min(c.width - 1, Math.round(Math.max(a[0], b[0]) * dpr)), y1 = Math.min(c.height - 1, Math.round(Math.max(a[1], b[1]) * dpr));
          const d = ctx.getImageData(x0, y0, Math.max(1, x1 - x0 + 1), Math.max(1, y1 - y0 + 1)).data;
          let dark = 0, bright = 0, brass = 0, pink = 0;
          for (let i = 0; i < d.length; i += 4) {
            const R = d[i], G = d[i + 1], B = d[i + 2];
            if (R < 30 && G < 30 && B < 42) dark++;
            if (0.2126 * R + 0.7152 * G + 0.0722 * B > 175) bright++;
            if (R > 200 && G > 165 && B < 155) brass++;
            if (R > 210 && G < 130 && B > 120) pink++;
          }
          return { dark, bright, brass, pink };
        };
        const seat = scanBox(150 - 11, 878 - 11, 150 + 11, 878 + 11);
        const cap = scanBox(150 - 27, 878 - 27, 150 + 27, 878 + 27);
        const ring = at(150 + 16, 878);
        // Zero stray grey wall pixels across arlingtonBlock top (242, 787)
        const pondLine = at(242, 787);
        return { seat, cap, ring, pondLine };
      });
      // Center carries W3-S5-07 dark enamel seat (#09070f) + bright emblem, outer rim renders warm brass #ffd877, zero hot pink
      t.expect(px.seat.dark >= 10 && px.seat.bright >= 8, '2D bumper center carries dark enamel seat + bright emblem: ' + JSON.stringify(px.seat));
      t.expect(px.cap.brass >= 15 && px.cap.pink === 0, '2D bumper outer rim renders warm gold #ffd877 with zero hot pink: ' + JSON.stringify(px.cap));
      // Ring thermal teal (#3fe0c5 = 63,224,197) — not hot pink (#ff5aa0 = 255,90,160)
      t.expect(px.ring[0] < 120 && px.ring[1] > 170 && px.ring[2] > 150, '2D bumper ring is thermal teal #3fe0c5 (not pink): ' + JSON.stringify(px.ring));
      // Hidden arlingtonBlock wall (was solid #b8c0cc = 184,192,204) is skipped
      const isWallGrey = Math.abs(px.pondLine[0] - 184) <= 6 && Math.abs(px.pondLine[1] - 192) <= 6 && Math.abs(px.pondLine[2] - 204) <= 6;
      t.expect(!isWallGrey, '2D fallback skips vis:none arlingtonBlock wall: ' + JSON.stringify(px.pondLine));
      // Verify view2d.js source composites paintLabels and skips vis === 'none'
      const v2src = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'view2d.js'), 'utf8');
      t.expect(v2src.includes('paintLabels(') && v2src.includes("sg.vis === 'none'"), 'view2d.js composites paintLabels and skips vis:none');
      await t.game('applySettings', { tier: 'auto' });
    },
  },
  {
    name: 'W1-S5-03 3D Mountain Tower overhead summit crown glow steps across Levels 0-3 and #b-launch shows subtle soft->hard chevron preserving A-P-S order',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'reduced', tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause'); await t.game('step', 10);
      // 1. Check #b-launch directional chevron & A-P-S physical order (CD-WF1-04)
      const launch = await t.page.evaluate(() => {
        const btn = document.querySelector('#b-launch');
        const dir = btn.querySelector('.pull-dir');
        const marks = [...btn.querySelectorAll('#skill i')].map((el) => ({ text: el.textContent, x: el.getBoundingClientRect().left }));
        const br = btn.getBoundingClientRect(), dr = dir ? dir.getBoundingClientRect() : null;
        return {
          ready: btn.classList.contains('ready'),
          order: marks.sort((a, b) => a.x - b.x).map((m) => m.text).join('-'),
          hasDir: !!dir && dr.width > 8 && dr.height > 4 && dr.left >= br.left && dr.right <= br.right + 1,
          bg: dir ? getComputedStyle(dir).backgroundImage : '',
          clipped: btn.scrollWidth > btn.clientWidth + 1,
        };
      });
      t.expect(launch.ready, 'Launch button ready on serve');
      t.equal(launch.order, 'A-P-S', 'skill lane marks preserve physical A-P-S order (CD-WF1-04)');
      t.expect(launch.hasDir && launch.bg.includes('data:image/svg+xml'), 'subtle soft->hard chevron cue is visible inside #b-launch');
      t.expect(!launch.clipped, '#b-launch is not clipped');
      // 2. Check 3D Mountain Tower overhead crown glow across Levels 0-3
      const crowns = [];
      for (const lv of [0, 1, 2, 3]) {
        await t.game('setState', { features: { towerLevel: lv } });
        await t.waitFrames(3);
        const info = (await t.game('modeInfo')).tower;
        crowns.push(info.crown);
        if (lv === 0 || lv === 3) await shot(t, `w1-s5-03-tower-lv${lv}`);
      }
      t.expect(crowns[0] === 0 && crowns[1] > 0.2 && crowns[2] > crowns[1] + 0.2 && crowns[3] > crowns[2] + 0.2, 'Mountain Tower overhead crown glow steps monotonically across Levels 0-3: ' + JSON.stringify(crowns));
    },
  },
];
