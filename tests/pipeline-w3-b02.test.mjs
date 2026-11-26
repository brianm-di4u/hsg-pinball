// Pipeline wave 3, batch W3-B02: UX architecture (W5-S1-04 active-play telemetry; W5-S3-05 grouped Settings & Ambience volume).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BATHHOUSES } from '../src/js/sim/table-spa-city.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b02', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const clearSave = async (t) => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W5-S1-04
  {
    name: 'W5-S1-04 active-play telemetry surfaces Arlington jackpot readiness and stacked Mode+MB progress on desktop #modeline/#callout, preserves portrait status pill alongside score, and syncs accessible #modegrid labels',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true, callouts: true, motion: 'full' });
      const fresh = async (seed) => {
        await t.game('newGame', { seed });
        await t.game('pause');
        await t.game('step', 241);
        await t.game('setState', { ball: { saveUntil: 0 } });
        await t.game('act', 'dmdClear');
        await t.game('step', 1);
      };
      const readHud = () => t.page.evaluate(() => ({
        modeline: document.querySelector('#modeline').textContent,
        score: document.querySelector('#score').textContent,
        coM: document.querySelector('#co-m').textContent,
        tilt: { hidden: document.querySelector('#tiltwarn').hidden, text: document.querySelector('#tiltwarn').textContent },
        dmdLine: window.__game.getState().dmd.line,
        grid: [...document.querySelectorAll('#modegrid li')].map((li) => ({
          cls: li.className,
          label: li.getAttribute('aria-label'),
          cur: li.getAttribute('aria-current'),
        })),
      }));

      // 1. Arlington Multiball alone: DMD shows RAMP JP LIT -> ORBIT LIGHTS JP; desktop #modeline & #co-m mirror jackpot readiness live
      await fresh(21);
      await t.game('setState', { player: { score: 88500 } });
      await t.game('act', 'multiball', 'arlington');
      await t.game('step', 2);
      let h = await readHud();
      t.equal(h.dmdLine, 'RAMP JP LIT', 'Arlington DMD shows RAMP JP LIT');
      if (t.viewport === 'desktop') {
        t.expect(/Arlington Multiball · Ramp JP lit/.test(h.modeline), 'desktop #modeline shows Arlington Ramp JP lit: ' + h.modeline);
        t.expect(/Arlington Multiball · Ramp JP lit/.test(h.coM), 'desktop #co-m mirrors Arlington Ramp JP lit: ' + h.coM);
      } else {
        t.equal(h.score, '88,500', 'portrait #score stays numeric score');
        t.expect(/Arlington Multiball/.test(h.modeline), 'portrait pill shows Arlington Multiball: ' + h.modeline);
      }
      await shot(t, 'w5-s1-04-arlington-lit');

      await t.game('act', 'switch', 'rampMade');
      await t.game('step', 2);
      h = await readHud();
      t.equal(h.dmdLine, 'ORBIT LIGHTS JP', 'after jackpot, DMD shows ORBIT LIGHTS JP');
      if (t.viewport === 'desktop') {
        t.expect(/Arlington Multiball · Orbit lights JP/.test(h.modeline), 'desktop #modeline flips to Orbit lights JP: ' + h.modeline);
        t.expect(/Arlington Multiball · Orbit lights JP/.test(h.coM), 'desktop #co-m flips to Orbit lights JP: ' + h.coM);
      }

      // 2. Stacked Mode + Multiball (Tower + Arlington, then Raid Phase 2 + Grand Soak)
      await fresh(22);
      await t.game('setState', { player: { score: 154000 } });
      await t.game('act', 'mode', 3);   // Tower Climb
      await t.game('step', 300);
      await t.game('act', 'multiball', 'arlington');
      await t.game('step', 2);
      h = await readHud();
      t.equal(h.grid[3].cls, 'on', 'active Tower mode marked on');
      t.equal(h.grid[3].label, 'Tower: active', 'active mode carries accessible aria-label');
      t.equal(h.grid[3].cur, 'true', 'active mode sets aria-current="true"');
      if (t.viewport === 'desktop') {
        t.expect(/Tower · 0\/3 · \d+s · Arlington · Ramp JP lit/.test(h.modeline), 'desktop stacked Mode+Arlington shows both mode and Ramp JP lit: ' + h.modeline);
      } else {
        t.expect(/Tower · 0\/3 · \d+s · Arlington/.test(h.modeline), 'portrait stacked pill shows mode and Arlington: ' + h.modeline);
        t.equal(h.score, '154,000', 'portrait score never overwritten by stacked mode+MB');
      }
      await t.game('act', 'switch', 'rampMade');
      await t.game('step', 2);
      h = await readHud();
      if (t.viewport === 'desktop') {
        t.expect(/Tower · 1\/3 · \d+s · Arlington · Orbit lights JP/.test(h.modeline), 'desktop stacked updates both mode count and Orbit lights JP: ' + h.modeline);
      }
      await shot(t, 'w5-s1-04-stacked-arlington');

      // Raid Phase 2 decaying hurry-up stacked with Grand Soak 1/8
      await fresh(23);
      await t.game('act', 'mode', 2);   // Raid! 1967
      await t.game('step', 300);
      for (const idx of (await t.state()).mode.lit) {
        await t.game('act', 'switch', 'bh' + BATHHOUSES[idx], 'target');
        await t.game('step', 2);
      }
      await t.game('act', 'multiball', 'soak');
      await t.game('step', 2);
      await t.game('act', 'switch', 'bhSuperior', 'target');
      await t.game('step', 2);
      h = await readHud();
      if (t.viewport === 'desktop') {
        t.expect(/Raid! 1967 · Hurry up [\d,]+ · \d+s · Grand Soak · 1\/8/.test(h.modeline), 'desktop stacked Raid Phase 2 + Grand Soak shows hurry-up and 1/8: ' + h.modeline);
      } else {
        t.expect(/Raid! 1967 · Hurry up [\d,]+ · \d+s · Grand Soak/.test(h.modeline), 'portrait stacked Raid Phase 2 + Grand Soak stays whole: ' + h.modeline);
      }

      // 3. Valley of the Vapors live countdown/mult/shots/pot + persistent tilt warnings + #modegrid next/won/played aria-labels
      await fresh(24);
      await t.game('setState', { features: { modesWon: [1, 0, 0, 0, 0, 0], modesPlayed: [1, 1, 0, 0, 0, 0], nextMode: 2 } });
      await t.game('step', 1);
      h = await readHud();
      t.equal(h.grid.map((x) => x.label), ['Soak: won', 'Derby: played', 'Raid: next', 'Tower: unplayed', 'Tubs: unplayed', 'Coaster: unplayed'], '#modegrid li carries dynamic aria-labels for won/played/next/unplayed');
      t.equal(h.grid.map((x) => x.cur), [null, null, null, null, null, null], 'no inactive mode has aria-current');

      await t.game('act', 'multiball', 'valley');
      await t.game('step', 2);
      for (let k = 0; k < 6; k++) { await t.game('act', 'switch', 'rampMade'); await t.game('step', 2); }
      for (let k = 0; k < 4 && (await t.state()).player.warnings === 0; k++) await t.game('act', 'nudge', 'up');
      await t.game('step', 1);
      h = await readHud();
      t.expect(/^VALLEY \d+s · VAPORS!$/.test(h.dmdLine), 'Valley DMD shows countdown and VAPORS!: ' + h.dmdLine);
      t.equal(h.tilt.hidden, false, 'tilt warning pips stay visible');
      t.equal(h.tilt.text, 'Tilt ●○', 'tilt warning shows 1 of 2');
      if (t.viewport === 'desktop') t.expect(/Valley of the Vapors · \d+s · \dx · Vapors! · pot 300,000/.test(h.modeline), 'desktop Valley #modeline shows countdown, mult, Vapors!, pot: ' + h.modeline);
      await t.checkLayout();
    },
  },
];
