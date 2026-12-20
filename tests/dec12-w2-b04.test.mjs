// Pipeline dec12 Wave 2, Batch W2-B04:
// - W2-S4-03 (merged W5-S4-06, W6-S2-02, W6-S5-05, W6-S4-07): Title Play & Daily actions expose resolved rule terms visibly & accessibly before commit
// - W2-P-N02 (merged W4-S3-05): Multiball rescue lamps resolved after ordinary priorities with steady matching arrow cues and retained two-hole countdown
import { todayKey, dailySeed } from '../src/js/progress.js';
import { createGame, newGame, tick, api, multiballRescueActive, valleyCollectArmed } from '../src/js/sim/rules.js';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { buildLamps, lampStates, IDLE_ARROW, RESCUE_MARK, VALLEY_COLLECT_RING } from '../src/js/sim/lamps.js';

export const tests = [
  {
    name: 'W2-S4-03 Title Play and Daily buttons expose resolved rule terms visibly and accessibly before commit across desktop, 320px @ 130% guarded portrait, Practice, Continue replace confirm, and served runs',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.waitIdle(30000);

      const mobile = t.viewport === 'mobile';
      const readTitle = () => t.page.evaluate(() => {
        const q = (s) => document.querySelector(s);
        const play = q('#b-play'), daily = q('#b-daily'), cont = q('#b-continue');
        const diff = q('#t-diff'), cap = q('#t-diff-cap'), live = q('#t-diff-live');
        const card = q('.screen.title');
        const rb = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
        const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
        const acc = (el) => {
          if (!el) return '';
          const al = el.getAttribute('aria-label');
          if (al) return al.trim();
          return txt(el);
        };
        const overBtns = [...card.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 2).map((b) => b.id || b.dataset.tdiff);
        const smallBtns = [...card.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 43.9 || r.height < 43.9; }).map((b) => b.id || b.dataset.tdiff);
        const extraRuleInputs = [...card.querySelectorAll('input, select, [role="switch"], [data-balls], [data-practice]')].length;
        return {
          playText: txt(play), playAcc: acc(play), playMeta: txt(q('#t-play-meta')),
          dailyText: txt(daily), dailyAcc: acc(daily), dailyMeta: txt(q('#t-daily-meta')),
          contText: txt(cont), contPrimary: !!(cont && cont.classList.contains('primary')),
          playPrimary: !!(play && play.classList.contains('primary')),
          capText: txt(cap), diffLive: txt(live),
          diffCount: diff ? diff.querySelectorAll('[data-tdiff]').length : 0,
          extraRuleInputs,
          playBox: rb(play), dailyBox: rb(daily), contBox: rb(cont), diffBox: rb(diff),
          overX: document.documentElement.scrollWidth - innerWidth,
          cardOverX: card.scrollWidth - card.clientWidth,
          overBtns, smallBtns,
        };
      });

      // 1. Expert + 5-ball preference (standard ranked)
      await t.game('applySettings', { difficulty: 'expert', balls: 5, practice: false, tipsSeen: true, textScale: 1 });
      if (mobile) {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.game('backGuard', { android: true });
        await t.game('applySettings', { textScale: 1.3 });
      }
      await t.game('scene', 'title');
      await t.waitFrames(4);

      const exp5 = await readTitle();
      t.expect(/Play/i.test(exp5.playText) && /Expert/i.test(exp5.playText) && /5-ball/i.test(exp5.playText) && !/Practice/i.test(exp5.playText),
        'Play visibly states Expert + 5-ball before commit: ' + JSON.stringify(exp5.playText));
      t.expect(/Expert/i.test(exp5.playAcc) && /5-ball/i.test(exp5.playAcc),
        'Play accessible name states Expert + 5-ball: ' + JSON.stringify(exp5.playAcc));
      t.expect(/Daily table/i.test(exp5.dailyText) && /Standard/i.test(exp5.dailyText) && /3-ball/i.test(exp5.dailyText),
        'Daily visibly states fixed Standard + 3-ball before commit: ' + JSON.stringify(exp5.dailyText));
      t.expect(/Standard/i.test(exp5.dailyAcc) && /3-ball/i.test(exp5.dailyAcc),
        'Daily accessible name states fixed Standard + 3-ball: ' + JSON.stringify(exp5.dailyAcc));
      t.expect(/Play/i.test(exp5.diffLive) && /Expert table/i.test(exp5.diffLive) && /5-ball/i.test(exp5.diffLive),
        'difficulty live summary binds Play to Expert 5-ball: ' + JSON.stringify(exp5.diffLive));
      t.equal([exp5.diffCount, exp5.extraRuleInputs, exp5.playPrimary], [3, 0, true], 'single difficulty row, zero extra selectors (CD-WF5-01), Play is primary');
      t.expect(exp5.overX <= 0 && exp5.cardOverX <= 1, `no horizontal overflow (${exp5.overX}, ${exp5.cardOverX})`);
      t.equal(exp5.overBtns, [], 'no button text overflows horizontally: ' + JSON.stringify(exp5.overBtns));
      t.equal(exp5.smallBtns, [], 'all title buttons >= 44x44 px: ' + JSON.stringify(exp5.smallBtns));

      // Verify contrast passes WCAG >= 4.5:1 on both Play and Daily buttons
      const contrast1 = await t.contrastReport({ selector: '#screens' });
      t.equal(contrast1.fails.length, 0, 'Title with Play/Daily rule terms passes WCAG contrast: ' + JSON.stringify(contrast1.fails.slice(0, 3)));

      // Live in-place difficulty switch updates Play's visible/accessible terms while leaving Daily fixed at Standard 3-ball
      await t.page.evaluate(() => { window.__playNode = document.getElementById('b-play'); });
      await t.page.click('[data-tdiff="easy"]');
      const afterEasy = await readTitle();
      t.expect(await t.page.evaluate(() => document.getElementById('b-play') === window.__playNode), 'difficulty pill updates Play terms in place without rebuilding DOM');
      t.expect(/Easy/i.test(afterEasy.playText) && /5-ball/i.test(afterEasy.playText), 'Play terms update live to Easy 5-ball: ' + afterEasy.playText);
      t.expect(/Standard/i.test(afterEasy.dailyText) && /3-ball/i.test(afterEasy.dailyText), 'Daily terms stay fixed at Standard 3-ball: ' + afterEasy.dailyText);
      await t.page.click('[data-tdiff="expert"]');

      // Keyboard Tab reaches both Play and Daily cleanly with distinct focused accessible names
      const tabSeen = [];
      await t.page.locator('#b-play').focus();
      for (let i = 0; i < 4; i++) {
        tabSeen.push(await t.page.evaluate(() => {
          const a = document.activeElement;
          return { id: a && a.id, text: a ? a.textContent.replace(/\s+/g, ' ').trim() : '' };
        }));
        await t.page.keyboard.press('Tab');
      }
      t.expect(tabSeen.some((x) => x.id === 'b-play' && /Expert/i.test(x.text) && /5-ball/i.test(x.text)), 'keyboard focus reaches Play with Expert 5-ball: ' + JSON.stringify(tabSeen));
      t.expect(tabSeen.some((x) => x.id === 'b-daily' && /Standard/i.test(x.text) && /3-ball/i.test(x.text)), 'keyboard focus reaches Daily with Standard 3-ball: ' + JSON.stringify(tabSeen));

      // 2. Practice + Expert + 5-ball: Play exposes Practice, Daily remains Standard 3-ball
      await t.game('applySettings', { difficulty: 'expert', balls: 5, practice: true });
      await t.game('scene', 'title');
      await t.waitFrames(3);
      const prac = await readTitle();
      t.expect(/Expert/i.test(prac.playText) && /5-ball/i.test(prac.playText) && /Practice/i.test(prac.playText),
        'Play exposes Practice alongside Expert 5-ball: ' + prac.playText);
      t.expect(/Standard/i.test(prac.dailyText) && /3-ball/i.test(prac.dailyText) && !/Practice/i.test(prac.dailyText),
        'Daily remains fixed Standard 3-ball (not Practice): ' + prac.dailyText);
      t.expect(prac.overX <= 0 && prac.cardOverX <= 1 && prac.overBtns.length === 0 && prac.smallBtns.length === 0,
        'Practice title fits guarded layout cleanly: ' + JSON.stringify({ overX: prac.overX, cardOverX: prac.cardOverX, overBtns: prac.overBtns, smallBtns: prac.smallBtns }));

      // Start Play from Practice Expert 5-ball -> verify served rules match
      await t.page.click('#b-play');
      await t.waitFrames(4);
      const servedPrac = await t.state();
      t.equal([servedPrac.scene, servedPrac.demo, servedPrac.difficulty, servedPrac.player.ballsPerGame, servedPrac.practice, !!servedPrac.daily],
        ['game', false, 'expert', 5, true, false], 'served Play run matches Expert 5-ball Practice');

      // 3. Reload with Expert 5-ball (ranked) + valid Continue checkpoint: Continue stays primary, replace confirmation arms & restores rule terms on cancel
      await t.game('applySettings', { difficulty: 'expert', balls: 5, practice: false });
      await t.game('newGame', { balls: 5, difficulty: 'expert', seed: 12 });
      await t.game('pause');
      await t.game('setState', { player: { ball: 1, score: 42000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.page.waitForFunction(() => !window.__game.boundaryPending, null, { timeout: 6000 });
      await t.reload();
      await t.waitIdle(30000);
      if (mobile) {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.game('backGuard', { android: true });
      }
      await t.waitFrames(4);

      const withRes = await readTitle();
      t.equal([withRes.contPrimary, withRes.playPrimary, withRes.extraRuleInputs], [true, false, 0], 'Continue has primary priority with zero extra selectors');
      t.expect(/Expert/i.test(withRes.playText) && /5-ball/i.test(withRes.playText), 'Play keeps Expert 5-ball terms beside Continue: ' + withRes.playText);
      t.expect(/Standard/i.test(withRes.dailyText) && /3-ball/i.test(withRes.dailyText), 'Daily keeps Standard 3-ball terms beside Continue: ' + withRes.dailyText);

      // Arm replace confirmation on Play, press Escape to cancel -> Play terms restored intact!
      await t.page.click('#b-play');
      await t.waitFrames(2);
      const armedText = await t.page.locator('#b-play').textContent();
      t.expect(/Tap again/i.test(armedText), 'first tap on Play with Continue arms replace confirm: ' + armedText);
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      const disarmed = await readTitle();
      t.expect(/Play/i.test(disarmed.playText) && /Expert/i.test(disarmed.playText) && /5-ball/i.test(disarmed.playText),
        'cancelling replace confirm restores Play rule terms intact: ' + disarmed.playText);

      // Two-tap Daily replace confirmation -> launches Daily Standard 3-ball on dealt date, preserving saved Expert 5-ball preference afterward
      await t.page.click('#b-daily');
      await t.waitFrames(2);
      await t.page.click('#b-daily');
      await t.waitFrames(4);
      const servedDaily = await t.state();
      const today = todayKey();
      t.equal([servedDaily.scene, servedDaily.demo, servedDaily.difficulty, servedDaily.player.ballsPerGame, servedDaily.practice, servedDaily.daily, servedDaily.seed],
        ['game', false, 'standard', 3, false, today, dailySeed(today)], 'Daily serves fixed Standard 3-ball on dealt date');

      // Return to Title -> saved Expert 5-ball preference is preserved on Play!
      await t.game('scene', 'title');
      await t.waitFrames(3);
      const afterDaily = await readTitle();
      t.expect(/Expert/i.test(afterDaily.playText) && /5-ball/i.test(afterDaily.playText),
        'previous Expert 5-ball preference preserved on Play after a Daily: ' + afterDaily.playText);
      t.expect(/Standard/i.test(afterDaily.dailyText) && /3-ball/i.test(afterDaily.dailyText),
        'Daily stays Standard 3-ball after returning to Title: ' + afterDaily.dailyText);

      if (mobile) {
        await t.game('backGuard', { android: false });
        await t.game('applySettings', { textScale: 1 });
        await t.page.setViewportSize({ width: 390, height: 844 });
      }
    },
  },
  {
    name: 'W2-P-N02 node: rescue lamps resolve after ordinary/coach priorities across full 10s sweeps, honor Arlington/Vapors/Grand Soak/held 4th win/Raid, clear on spend/expiry/tilt, and stay <= 3 Hz',
    node: true,
    async run(t) {
      const T = compileTable(spec), LAMPS = buildLamps();
      t.expect(!!RESCUE_MARK && Array.isArray(RESCUE_MARK.band) && RESCUE_MARK.band[1] < 1, 'RESCUE_MARK exported with nested arrow band');
      t.expect(!!VALLEY_COLLECT_RING && VALLEY_COLLECT_RING.rMid < VALLEY_COLLECT_RING.rMid2, 'VALLEY_COLLECT_RING distinct circle contour remains intact');

      const openRescue = (kind = 'arlington', extra = {}) => {
        const G = createGame(T, { seed: 42 });
        newGame(G, { balls: 3, seed: 42 });
        for (let i = 0; i < 10; i++) tick(G);
        G.ball.inLane = false; G.ball.saveUntil = 0;
        const b = G.w.balls[0]; b.x = 250; b.y = 500; b.vx = 0; b.vy = 0;
        G.f.locksLit = 0; G.f.lockLit = false; G.f.wizardLit = false; G.f.grandSoakLit = false; G.f.ebsLit = 0; G.f.ebLit = false;
        if (extra.features) Object.assign(G.f, extra.features);
        if (extra.raid2) { api.startMode(G, 2); G.mode.t0 = G.t; G.mode.phase = 2; G.mode.lit = []; G.mode.data.value = 200000; }
        G.ball.mbRestart = { kind, until: G.t + 10, jackpot: 100000, hit: kind === 'soak' ? [1, 1, 1, 1, 1, 1, 1, 0] : null, superLit: false, mult: 1, tickSec: null };
        return G;
      };

      // 1. Ordinary 10s Arlington rescue with 1 ball, no mode, no awards lit: sweep EVERY tick (1200 ticks) in normal & reduced motion, with coach steps & light shows
      {
        const G = openRescue('arlington');
        let mismatches = 0, transitionsLock = 0, transitionsVap = 0, prevL = null, prevV = null, activeTicks = 0;
        for (let step = 0; step < 1200; step++) {
          const clk = step / 120;
          if (!multiballRescueActive(G)) break;
          activeTicks++;
          for (const coach of [null, 'goal', 'row', 'vapors', 'lock']) {
            const st = lampStates(G, LAMPS, clk, false, coach);
            const fastExp = (Math.floor(clk * 6) % 2) ? 1 : 0.15;
            if (Math.abs(st.arrowLock - fastExp) > 1e-6 || Math.abs(st.arrowVapors - fastExp) > 1e-6) mismatches++;
            const red = lampStates(G, LAMPS, clk, true, coach);
            if (red.arrowLock !== 1 || red.arrowVapors !== 1) mismatches++;
          }
          const st0 = lampStates(G, LAMPS, clk, false, null);
          const hiL = st0.arrowLock > 0.5, hiV = st0.arrowVapors > 0.5;
          if (prevL !== null && hiL !== prevL) transitionsLock++;
          if (prevV !== null && hiV !== prevV) transitionsVap++;
          prevL = hiL; prevV = hiV;
          G.t += 1 / 120;
        }
        t.expect(activeTicks >= 1190, 'rescue stays active across full 10s sweep: ' + activeTicks);
        t.equal(mismatches, 0, 'arrowLock and arrowVapors match fast pattern on every tick across coach steps and both motion modes');
        // 3 Hz blink = 6 edges/sec -> <= 60 edges over 10s (30 full cycles -> 3.0 Hz)
        t.expect(transitionsLock <= 62 && transitionsVap <= 62 && transitionsLock === transitionsVap,
          `both arrows blink identically at <= 3 Hz (lock=${transitionsLock}, vap=${transitionsVap} edges in 10s)`);
      }

      // 2. Repeat after Grand Soak, under held 4th win (wizardLit), and alongside Raid Phase 2 collect
      const hitHole = (G, name) => {
        const h = T.holes.find((q) => q.name === name);
        const b = G.w.balls[0];
        b.x = h.x; b.y = h.y; b.vx = 0; b.vy = 0; b.held = null;
        for (let i = 0; i < 6; i++) tick(G);
      };

      for (const [label, opts] of [
        ['ordinary Arlington', { kind: 'arlington' }],
        ['Grand Soak 7/8', { kind: 'soak' }],
        ['Grand Soak + held 4th win (wizardLit)', { kind: 'soak', features: { wizardLit: true, modesWon: [1, 1, 1, 1, 0, 0] } }],
        ['Arlington + Raid Phase 2', { kind: 'arlington', raid2: true }],
      ]) {
        // Branch A: Enter Arlington -> spends rescue once
        const gA = openRescue(opts.kind, opts);
        const sA0 = lampStates(gA, LAMPS, 0.25, false, null);
        t.equal([multiballRescueActive(gA), sA0.arrowLock, sA0.arrowVapors], [true, 1, 1], label + ' both arrows fast before Arlington entry');
        hitHole(gA, 'lock');
        t.expect(gA.mb && gA.mb.kind === opts.kind && gA.mb.restarted === true && !gA.ball.mbRestart && !multiballRescueActive(gA),
          label + ' Arlington spends rescue once and clears rescue state');
        if (opts.features && opts.features.wizardLit) t.equal(gA.f.wizardLit, true, label + ' Arlington preserves held fourth win');

        // Branch B: Enter Vapors -> spends rescue once (even under held wizardLit; and alongside Raid Phase 2 collects Raid too)
        const gV = openRescue(opts.kind, opts);
        const sV0 = lampStates(gV, LAMPS, 0.25, false, null);
        t.equal([multiballRescueActive(gV), sV0.arrowLock, sV0.arrowVapors], [true, 1, 1], label + ' both arrows fast before Vapors entry');
        hitHole(gV, 'vapors');
        t.expect(gV.mb && gV.mb.kind === opts.kind && gV.mb.restarted === true && !gV.ball.mbRestart && !multiballRescueActive(gV),
          label + ' Vapors spends rescue once and clears rescue state');
        if (opts.features && opts.features.wizardLit) t.equal(gV.f.wizardLit, true, label + ' Vapors preserves held fourth win instead of discarding rescue');
        if (opts.raid2) t.equal(gV.f.modesWon[2], 1, label + ' Vapors also collects Raid Phase 2 win');

        // Branch C: Real 10 s expiry retires both rescue marks, leaving only eligible underlying signals
        const gE = openRescue(opts.kind, opts);
        for (let i = 0; i < 1210; i++) {
          const b = gE.w.balls[0]; b.x = 250; b.y = 500; b.vx = 0; b.vy = 0;
          tick(gE);
        }
        t.equal(multiballRescueActive(gE), false, label + ' expiry clears multiballRescueActive');
        const stE = lampStates(gE, LAMPS, 0.25, false, null);
        if (opts.features && opts.features.wizardLit) {
          t.equal(stE.arrowVapors, 1, label + ' expiry leaves underlying wizardLit fast on Vapors');
          t.equal(stE.arrowLock, IDLE_ARROW, label + ' expiry retires Arlington rescue lamp to idle');
          hitHole(gE, 'vapors');
          t.expect(gE.mb && gE.mb.kind === 'valley', label + ' after expiry Vapors launches banked Valley');
        } else if (!opts.raid2) {
          t.equal(stE.arrowLock, IDLE_ARROW, label + ' expiry retires Arlington lamp to idle');
        }

        // Branch D: Tilt retires both rescue marks
        const gT = openRescue(opts.kind, opts);
        api.tilt(gT);
        t.equal([multiballRescueActive(gT), gT.ball.mbRestart], [false, null], label + ' tilt retires rescue immediately');
      }

      // 3. Armed Valley collect stays distinct (rescue false, valleyCollectArmed true)
      const gVal = createGame(T, { seed: 42 });
      newGame(gVal, { balls: 3, seed: 42 });
      api.startValley(gVal);
      gVal.mb.shots = 6;
      t.equal([multiballRescueActive(gVal), valleyCollectArmed(gVal)], [false, true], 'armed Valley collect has rescue false and valleyCollectArmed true');
    },
  },
  {
    name: 'W2-P-N02 browser (flat 2D): steady dark-backed rescue detail on both arrows across peak/trough, rims on/off, reduced motion, grayscale crop delta vs 1-lock start, DMD/modeline retention, and distinct Valley collect',
    url: 'index.html?tier=2d',
    async run(t) {
      await runRescueBrowserCheck(t, '2d');
    },
  },
  {
    name: 'W2-P-N02 browser (3D High): steady dark-backed rescue detail on both arrows across peak/trough, rims on/off, reduced motion, grayscale crop delta vs 1-lock start, DMD/modeline retention, and distinct Valley collect',
    async run(t) {
      await runRescueBrowserCheck(t, '3d');
    },
  },
];

async function runRescueBrowserCheck(t, kind) {
  const is3d = kind === '3d';
  await t.waitIdle(30000);
  await t.game('applySettings', { tipsSeen: true, callouts: true, litRim: false, motion: 'reduced' });
  await t.game('newGame', { balls: 3, seed: 505 });
  await t.game('pause');
  await t.game('step', 10);

  const sampleCrops = async (pts) => {
    const buf = await t.page.locator(is3d ? '#gl' : '#c2d').screenshot();
    const rect = await t.page.evaluate((use3d) => {
      const r = document.getElementById(use3d ? 'gl' : 'c2d').getBoundingClientRect();
      return { w: r.width, h: r.height };
    }, is3d);
    return t.page.evaluate(([b64, points, rc]) => new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const sx = img.width / rc.w, sy = img.height / rc.h;
        res(points.map(([x, y]) => {
          const cx = Math.round(x * sx), cy = Math.round(y * sy), rad = Math.max(6, Math.round(12 * sx));
          const x0 = Math.max(0, cx - rad), y0 = Math.max(0, cy - rad);
          const d = ctx.getImageData(x0, y0, Math.min(img.width - x0, rad * 2), Math.min(img.height - y0, rad * 2)).data;
          const lum = [];
          for (let i = 0; i < d.length; i += 4) lum.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
          return lum;
        }));
      };
      img.onerror = () => rej(new Error('crop decode failed'));
      img.src = 'data:image/png;base64,' + b64;
    }), [buf.toString('base64'), pts, rect]);
  };

  const meanAbsDiff = (a, b) => {
    const n = Math.min(a.length, b.length); let sum = 0;
    for (let i = 0; i < n; i++) sum += Math.abs(a[i] - b[i]);
    return n ? sum / n : 0;
  };

  // Baseline: ordinary 1-lock start (no rescue) in reduced motion, rims OFF
  await t.game('setState', { features: { locks: 0, locksLit: 1, lockLit: true, wizardLit: false, grandSoakLit: false, ebsLit: 0, ebLit: false }, ball: { inLane: false, saveUntil: 0, mbRestart: null } });
  await t.game('act', 'placeBall', 250, 420, 0, 0);
  await t.game('step', 1);
  await t.waitFrames(2);
  const baseInfo = await t.game('rescueMarkInfo');
  t.equal(baseInfo && baseInfo.visible, false, `${kind} ordinary 1-lock start has no rescue marks`);
  const pts = baseInfo.marks.map((m) => m.screen);
  t.equal(pts.length, 2, `${kind} rescueMarkInfo exposes both arrowLock and arrowVapors screen coordinates`);
  const baseCrops = await sampleCrops(pts);

  // Open a 10s Arlington rescue (1 ball, no mode, held wizardLit to verify rescue precedence too)
  const st0 = await t.state();
  await t.game('setState', {
    features: { locks: 0, locksLit: 0, lockLit: false, wizardLit: true, grandSoakLit: false, ebsLit: 0, ebLit: false },
    ball: { inLane: false, saveUntil: 0, mbRestart: { kind: 'arlington', until: st0.t + 10, jackpot: 100000, hit: null, superLit: false, mult: 1, tickSec: null } },
  });
  await t.game('act', 'dmdClear');
  await t.game('step', 1);
  await t.waitFrames(2);

  // Check steady rescue marks across peak & trough blink phases, rims OFF & ON, reduced & full motion
  for (const [label, settings, clk] of [
    ['reduced + rims OFF', { motion: 'reduced', litRim: false }, 0.25],
    ['reduced + rims ON', { motion: 'reduced', litRim: true }, 0.25],
    ['full peak + rims OFF', { motion: 'full', litRim: false }, 0.25],
    ['full trough + rims OFF', { motion: 'full', litRim: false }, 0.05],
    ['full trough + rims ON', { motion: 'full', litRim: true }, 0.05],
  ]) {
    await t.game('applySettings', settings);
    await t.game('act', 'clock', clk);
    await t.game('step', 0);
    await t.waitFrames(2);
    const info = await t.game('rescueMarkInfo');
    t.equal([info.active, info.visible, info.marks.every((m) => m.visible && m.shape === 'arrow' && m.rPx > 2)],
      [true, true, true], `${kind} (${label}) steady rescue detail visible on both arrows: ` + JSON.stringify(info));
    const st = await t.state();
    t.expect(Math.abs(st.lamps.arrowLock - st.lamps.arrowVapors) < 1e-6,
      `${kind} (${label}) both arrows share identical lamp level (${st.lamps.arrowLock} vs ${st.lamps.arrowVapors})`);
    if (label === 'reduced + rims OFF' || label === 'full trough + rims OFF') {
      const rescueCrops = await sampleCrops(pts);
      const dLock = meanAbsDiff(baseCrops[0], rescueCrops[0]);
      const dVap = meanAbsDiff(baseCrops[1], rescueCrops[1]);
      t.expect(dLock >= 4 && dVap >= 4, `${kind} (${label}) grayscale crop differs from ordinary 1-lock start on BOTH holes (dLock=${dLock.toFixed(1)}, dVap=${dVap.toFixed(1)})`);
    }
  }
  await t.game('act', 'clock', null);

  // DMD line & #modeline retain both destinations and live countdown after opening callout clears / competing callout
  await t.game('act', 'switch', 'jet1');
  await t.game('step', 1);
  await t.game('act', 'dmdClear');
  await t.game('step', 1);
  await t.waitFrames(2);
  const stLine = await t.state();
  t.expect(/^RESTART ARL\/VAP \d+s$/.test(stLine.dmd.line), `${kind} DMD line retains both destinations & countdown: ${stLine.dmd.line}`);
  const sideText = await t.page.evaluate(() => document.querySelector('#modeline').textContent);
  t.expect(/Restart MB · \d+s · (Arlington or Vapors|Arl\/Vap)/.test(sideText), `${kind} #modeline retains both destinations & countdown: ${sideText}`);

  // Spend rescue via Vapors even with held wizardLit -> restarts Arlington, clears rescue marks, keeps wizardLit
  await t.game('act', 'switch', 'vapors', 'hole');
  await t.game('step', 2);
  await t.waitFrames(2);
  const afterSpend = await t.state();
  const infoAfter = await t.game('rescueMarkInfo');
  t.equal([afterSpend.mb && afterSpend.mb.kind, afterSpend.mb && afterSpend.mb.restarted, afterSpend.features.wizardLit, infoAfter.visible],
    ['arlington', true, true, false], `${kind} Vapors spends rescue, preserves held wizardLit, and clears both rescue marks`);

  // Separately armed Valley collect (rims OFF, dimmest phase) shows Valley circle contour, NOT rescue marks
  await t.game('applySettings', { litRim: false, motion: 'full' });
  await t.game('newGame', { balls: 3, seed: 506 });
  await t.game('pause');
  await t.game('act', 'multiball', 'valley');
  for (let i = 0; i < 6; i++) { await t.game('act', 'switch', 'orbitTop'); await t.game('step', 1); }
  await t.game('act', 'clock', 0.05);
  await t.game('step', 0);
  await t.waitFrames(2);
  const valInfo = await t.game('collectMarkInfo');
  const resValInfo = await t.game('rescueMarkInfo');
  t.equal([valInfo.visible, resValInfo.visible], [true, false], `${kind} armed Valley collect keeps steady scoop ring distinct with rescue marks off`);
  await t.game('act', 'clock', null);
}

