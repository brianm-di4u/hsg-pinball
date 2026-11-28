// Pipeline wave 4, batch W4-B22: WF-6 agency_discovery (W6-S2-04 — off-SDTM Arlington saucer kickout + ARLINGTON CHECK-IN DMD/fact cue,
// and focusable/tappable played Daily calendar buttons in Records; Hot Springs Scrapbook & post-game/Daily replay loops verified already_done in 5b6793c, 9793282, f9c747f, 7d26e79).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createWorld, addBall, step, kickOut } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import { FACTS } from '../src/js/sim/facts.js';
import { textWidth, DW } from '../src/js/ui/dmd.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));

const shot = async (t, name) => {
  await t.waitForAnimations();
  const d = path.resolve(GAME, 'screenshots', 'w4-b22', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const clearSave = async (t, day = '2026-11-14') => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
  await t.game('setToday', day);
};

function inPlay(seed = 41) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  G.f.locksLit = 0;   // clear opening Lock 1 so Arlington is unlit
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: null });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}

function sinkLock(G) {
  const h = T.holes.find((q) => q.name === 'lock');
  const b = G.w.balls[0];
  Object.assign(b, { x: h.x, y: h.y, px: h.x, py: h.y, vx: 0, vy: 0, held: { sw: h.sw, since: G.t } });
  G.w.events.push({ t: 'hole', sw: h.sw, speed: 500, dir: 1, ball: b.id, x: h.x, y: h.y });
  tick(G);
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-S2-04 (node)
  {
    name: 'W6-S2-04 unlit Arlington saucer kicks off-SDTM cleanly onto a flipper (never straight down the middle) and emits ARLINGTON CHECK-IN with cycling sourced Arlington facts',
    node: true,
    async run(t) {
      const h = T.holes.find((q) => q.name === 'lock');
      t.expect(Math.abs(h.kickAngle - (-Math.PI / 2)) >= 0.08, `Arlington kickAngle is angled off-SDTM (got ${h.kickAngle.toFixed(4)} vs ${(-Math.PI / 2).toFixed(4)})`);

      // Simulate kickout from Arlington with flippers at rest: must clear lock lane and strike a flipper instead of draining SDTM untouched, yet still drain when flippers stay dead
      const w = createWorld(T);
      const b = addBall(w, h.x, h.y);
      b.held = { sw: h.sw, since: 0 };
      kickOut(w, b, h.kickAngle, h.kickSpeed);
      let firstContact = null, drained = false;
      for (let i = 0; i < 600; i++) {
        step(w);
        for (const e of w.events.splice(0)) {
          if (!firstContact && (e.t === 'wall' || e.t === 'flipHit' || e.t === 'sling')) firstContact = { t: e.t, x: Math.round(b.x), y: Math.round(b.y) };
          if (e.t === 'drain') drained = true;
        }
        if (drained) break;
      }
      t.equal(firstContact && firstContact.t, 'flipHit', 'Arlington kickout clears the lane and contacts a flipper directly (not SDTM): ' + JSON.stringify(firstContact));
      t.equal(drained, true, 'dead-flipper kickout still drains cleanly (safe on tilt)');

      // Unlit Arlington check-in pays 2,500 and emits ARLINGTON CHECK-IN cycling through sourced Arlington FACTS
      t.expect(textWidth('ARLINGTON CHECK-IN') <= DW, 'ARLINGTON CHECK-IN fits 128 px DMD without scrolling');
      const G = inPlay(41);
      const expected = [FACTS.three.text, FACTS.arlington.text, FACTS.capone.text, FACTS.three.text];
      for (let k = 0; k < expected.length; k++) {
        G.cues.length = 0;
        const before = G.player.score;
        sinkLock(G);
        t.equal(G.player.score - before, 2500, `unlit Arlington check-in #${k + 1} pays 2,500`);
        const cue = G.cues.find((c) => c.k === 'dmd' && c.text === 'ARLINGTON CHECK-IN');
        t.expect(!!cue, `unlit Arlington check-in #${k + 1} emits ARLINGTON CHECK-IN DMD cue`);
        t.equal(cue && cue.sub, expected[k], `check-in #${k + 1} shows sourced Arlington fact`);
      }

      // Active mode + unlit Arlington dispatches modeEvent('lock') without stacking a redundant ARLINGTON CHECK-IN
      const M = inPlay(42);
      M.w.balls[0].held = { sw: -2, since: 0 };
      api.startMode(M, MODE.derby);
      for (let i = 0; i < 300; i++) tick(M);
      M.cues.length = 0;
      sinkLock(M);
      t.expect(M.cues.some((c) => c.k === 'dmd' && c.text === 'DERBY SURGE'), 'active mode still receives Arlington lock bonus callout');
      t.equal(M.cues.some((c) => c.k === 'dmd' && c.text === 'ARLINGTON CHECK-IN'), false, 'active mode suppresses redundant ARLINGTON CHECK-IN');
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S2-04 (browser)
  {
    name: 'W6-S2-04 played Daily calendar cells in Records are >=44px focusable buttons showing date, plays, and best score, and unlit Arlington check-in records its fact in Scrapbook',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const DAY = '2026-11-14';
      await clearSave(t, DAY);
      await t.game('applySettings', { tipsSeen: true });

      // Seed two played Daily days (Nov 12: 1 game, 118,400; Nov 14 today: 3 games, 245,900)
      await t.page.evaluate(() => {
        localStorage.setItem('hsg-pinball:daily', JSON.stringify({
          v: 1,
          days: {
            '2026-11-12': { best: 118400, plays: 1 },
            '2026-11-14': { best: 245900, plays: 3 },
          },
          longest: 1,
        }));
      });
      await t.reload();
      await t.waitIdle(30000);
      await t.game('setToday', DAY);

      // 1. Trigger an unlit Arlington check-in during a ranked game -> verifies ARLINGTON CHECK-IN feeds Hot Springs Scrapbook
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 1);
      await t.game('act', 'dmdClear');
      await t.game('setState', { features: { locksLit: 0 } });
      await t.game('act', 'placeBall', 242.5, 740, 0, 0);
      await t.game('act', 'switch', 'lock', 'hole');
      await t.game('step', 2);
      const sAfter = await t.state();
      t.equal(sAfter.dmd.text, 'ARLINGTON CHECK-IN', 'live DMD shows ARLINGTON CHECK-IN on unlit saucer');
      t.equal(sAfter.dmd.sub, FACTS.three.text, 'live DMD sub-line shows sourced Arlington fact');
      const prog = await t.game('progress');
      t.expect(prog.stats.facts.includes('three'), 'ARLINGTON CHECK-IN records fact into Hot Springs Scrapbook: ' + JSON.stringify(prog.stats.facts));

      // 2. Open Records -> inspect interactive Daily calendar buttons + Scrapbook entry
      await t.game('scene', 'records');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'records', 'Records opened');

      const calInfo = await t.page.evaluate(() => {
        const lis = [...document.querySelectorAll('.cal li')];
        const btns = [...document.querySelectorAll('.cal .cal-btn')];
        const smallBtns = [...document.querySelectorAll('#screens button')].filter((b) => b.getBoundingClientRect().height < 44).length;
        return {
          totalLis: lis.length,
          onLis: lis.filter((li) => li.classList.contains('on')).length,
          todayLis: lis.filter((li) => li.classList.contains('today')).length,
          liWithAriaLabel: lis.filter((li) => li.hasAttribute('aria-label')).length,
          liWithSrOnly: lis.filter((li) => { const s = li.querySelector('.sr-only'); return s && s.textContent.trim().length > 5; }).length,
          btnDays: btns.map((b) => b.dataset.day),
          btnSizes: btns.map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }),
          smallBtns,
          initialDetail: (document.querySelector('#r-cal-detail') || {}).textContent || '',
        };
      });
      t.equal([calInfo.totalLis, calInfo.onLis, calInfo.todayLis], [28, 2, 1], 'calendar keeps 28 cells, 2 played, 1 today');
      t.equal([calInfo.liWithAriaLabel, calInfo.liWithSrOnly], [0, 28], 'calendar preserves 0 li[aria-label] and 28 .sr-only spans');
      t.equal(calInfo.btnDays, ['2026-11-12', '2026-11-14'], 'only played days are focusable .cal-btn buttons');
      t.equal(calInfo.smallBtns, 0, 'every button in Records (including .cal-btn) is >= 44 px tall: ' + JSON.stringify(calInfo.btnSizes));
      t.expect(calInfo.btnSizes.every(([w, h]) => w >= 43 && h >= 44), 'played calendar buttons meet >=44 px target sizing: ' + JSON.stringify(calInfo.btnSizes));
      t.expect(calInfo.initialDetail.length > 0, 'calendar detail prompt shown when played days exist');

      // Keyboard focus on Nov 12 button reveals date, plays, and best score immediately
      await t.page.focus('.cal-btn[data-day="2026-11-12"]');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.dataset.day), '2026-11-12', 'played day cell is keyboard-focusable');
      t.equal((await t.page.textContent('#r-cal-detail')).trim(), 'Nov 12: 1 game · best 118,400', 'focusing Nov 12 shows date, singular play count, and best score');

      // Clicking/tapping Nov 14 button selects it (aria-pressed) and updates detail readout
      await t.page.click('.cal-btn[data-day="2026-11-14"]');
      t.equal(await t.page.locator('.cal-btn[data-day="2026-11-14"]').getAttribute('aria-pressed'), 'true', 'clicked day button sets aria-pressed=true');
      t.equal(await t.page.locator('.cal-btn[data-day="2026-11-12"]').getAttribute('aria-pressed'), 'false', 'other day button stays aria-pressed=false');
      t.equal((await t.page.textContent('#r-cal-detail')).trim(), 'Nov 14: 3 games · best 245,900', 'clicking Nov 14 shows date, plural play count, and best score');

      const contrast = await t.contrastReport({ selector: '#screens' });
      t.equal(contrast.fails.length, 0, 'Records with interactive Daily calendar passes WCAG contrast: ' + JSON.stringify(contrast.fails.slice(0, 3)));
      await t.checkLayout({ allowScrollY: true });
      await shot(t, 'w6-s2-04-records-cal');

      // Confirm Scrapbook displays the Arlington fact discovered above
      if (t.viewport === 'mobile') await t.page.click('#rt-c');
      t.expect((await t.page.textContent('#r-scrapbook')).includes(FACTS.three.text), 'Scrapbook reveals Arlington check-in fact');
    },
  },
];
