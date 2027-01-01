// Pipeline wave 3, batch W3-B02: UX architecture (W5-S1-04 active-play telemetry; W5-S3-05 grouped Settings & Ambience volume).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../src/js/save.js';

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
        coT: document.querySelector('#co-t').textContent,
        coS: document.querySelector('#co-s').textContent,
        coM: document.querySelector('#co-m').textContent,
        tilt: { hidden: document.querySelector('#tiltwarn').hidden, text: document.querySelector('#tiltwarn').textContent },
        dmdLine: window.__game.getState().dmd.line,
        grid: [...document.querySelectorAll('#modegrid li')].map((li) => ({
          cls: li.className,
          label: li.getAttribute('aria-label'),
          cur: li.getAttribute('aria-current'),
        })),
      }));

      // 1. Arlington Multiball alone: DMD shows RAMP JP LIT -> JP VIA ORBIT/RESERVE; #modeline mirrors jackpot readiness live while entry #callout stays concise (W5-S3-05 / W2-S5-04)
      await fresh(21);
      await t.game('setState', { player: { score: 88500 } });
      await t.game('act', 'multiball', 'arlington');
      await t.game('step', 2);
      let h = await readHud();
      t.equal(h.dmdLine, 'RAMP JP LIT', 'Arlington DMD shows RAMP JP LIT');
      if (t.viewport === 'desktop') {
        t.expect(/Arlington Multiball · Ramp JP lit/.test(h.modeline), 'desktop #modeline shows Arlington Ramp JP lit: ' + h.modeline);
        t.equal([h.coT, h.coS, h.coM], ['ARLINGTON MULTIBALL', '', ''], 'W5-S3-05: Arlington entry #callout avoids a 3rd redundant ramp copy');
      } else {
        t.equal(h.score, '88,500', 'portrait #score stays numeric score');
        t.expect(/Arlington Multiball · Ramp JP lit/.test(h.modeline), 'portrait pill shows Arlington Multiball and Ramp JP lit: ' + h.modeline);
      }
      await shot(t, 'w5-s1-04-arlington-lit');

      await t.game('act', 'switch', 'rampMade');
      await t.game('step', 2);
      h = await readHud();
      t.equal(h.dmdLine, 'JP VIA ORBIT/RESERVE', 'after jackpot, DMD shows JP VIA ORBIT/RESERVE');
      if (t.viewport === 'desktop') {
        t.expect(/Arlington Multiball · JP via Orbit\/Reserve/.test(h.modeline), 'desktop #modeline flips to JP via Orbit/Reserve: ' + h.modeline);
        t.expect(/Arlington Multiball · JP via Orbit\/Reserve/.test(h.coM), 'desktop #co-m flips to JP via Orbit/Reserve: ' + h.coM);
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
        t.expect(/Tower · 1\/3 · \d+s · Arlington · JP via Orbit\/Reserve/.test(h.modeline), 'desktop stacked updates both mode count and JP via Orbit/Reserve: ' + h.modeline);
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
  // ---------------------------------------------------------------------------------------------- W5-S3-05
  {
    name: 'W5-S3-05 save.js persists ambienceVol cleanly, preserves legacy saves at full 1.0, and clamps or repairs invalid values',
    node: true,
    async run(t) {
      t.equal(DEFAULT_SETTINGS.ambienceVol, 1, 'DEFAULT_SETTINGS.ambienceVol defaults to 1');
      const mem = {};
      globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
      try {
        // Legacy v1 save without ambienceVol keeps full 1.0
        mem['hsg-pinball:settings'] = JSON.stringify({ v: 1, sound: true, music: true, ambience: true, volume: 0.75, sfxVol: 0.8, musicVol: 0.6 });
        let s = loadSettings();
        t.equal([s.ambienceVol, s.volume, s.sfxVol, s.musicVol], [1, 0.75, 0.8, 0.6], 'legacy save defaults missing ambienceVol to 1 without altering other fields');
        // Valid ambienceVol persists
        s.ambienceVol = 0.45;
        saveSettings(s);
        t.equal(loadSettings().ambienceVol, 0.45, 'ambienceVol round-trips cleanly');
        // Out-of-range clamps and corrupted falls back to 1
        mem['hsg-pinball:settings'] = JSON.stringify({ v: 1, ambienceVol: 3.5 });
        t.equal(loadSettings().ambienceVol, 1, 'above-1 ambienceVol clamps to 1');
        mem['hsg-pinball:settings'] = JSON.stringify({ v: 1, ambienceVol: -0.4 });
        t.equal(loadSettings().ambienceVol, 0, 'negative ambienceVol clamps to 0');
        mem['hsg-pinball:settings'] = JSON.stringify({ v: 1, ambienceVol: 'loud' });
        t.equal(loadSettings().ambienceVol, 1, 'corrupted ambienceVol falls back to 1');
      } finally {
        delete globalThis.localStorage;
      }
    },
  },
  {
    name: 'W5-S3-05 Settings groups into Audio / Table & Rules / Display & Accessibility / Keys with persisted Ambience volume slider, live % output, filled track, rate-limited input preview, scroll-body fade + ResizeObserver cue, right-aligned Records numbers, and Title difficulty pill + rules chip',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      // Unlock WebAudio with a real gesture on Title
      await t.page.click('#b-settings');
      await t.page.waitForSelector('#s-ambvol');
      await t.waitFrames(2);

      // 1. Grouped <h3 class="sub"> headings and exact control placement
      const meta = await t.page.evaluate(() => {
        const sec = document.querySelector('.screen');
        const form = document.querySelector('.form');
        const headings = [...form.querySelectorAll('h3.sub')].map((h) => h.textContent.trim());
        const sliders = ['s-vol', 's-sfxvol', 's-musvol', 's-ambvol'].map((id) => {
          const inp = document.getElementById(id), out = document.getElementById(id + '-out');
          return {
            id,
            val: inp && inp.value,
            vt: inp && inp.getAttribute('aria-valuetext'),
            pct: inp && inp.style.getPropertyValue('--pct'),
            out: out && out.textContent.trim(),
            tab: out && getComputedStyle(out).fontVariantNumeric,
          };
        });
        const diffHint = document.getElementById('s-diff-hint');
        const cueDisplay = getComputedStyle(document.querySelector('.screen .menu'), '::before').display;
        const formStyle = getComputedStyle(form);
        return {
          headings,
          sliders,
          scrollDialog: sec.classList.contains('scroll-dialog'),
          overflows: form.scrollHeight > form.clientHeight + 1,
          fits: sec.classList.contains('fits'),
          cueDisplay,
          mask: formStyle.webkitMaskImage || formStyle.maskImage,
          diffLive: diffHint && diffHint.getAttribute('aria-live'),
        };
      });
      const wantHeadings = t.viewport === 'desktop'
        ? ['Audio', 'Table & Rules', 'Display & Accessibility', 'Keys']
        : ['Audio', 'Table & Rules', 'Display & Accessibility'];
      t.equal(meta.headings, wantHeadings, 'Settings partitioned into canonical <h3 class="sub"> groups');
      t.equal(meta.sliders.map((s) => [s.id, s.out, s.vt, s.pct]), [
        ['s-vol', '80%', '80%', '80%'],
        ['s-sfxvol', '100%', '100%', '100%'],
        ['s-musvol', '100%', '100%', '100%'],
        ['s-ambvol', '100%', '100%', '100%'],
      ], 'all four volume sliders render live % <output>, aria-valuetext, and --pct track fill');
      t.expect(meta.sliders.every((s) => /tabular-nums/.test(s.tab)), 'slider % outputs use tabular-nums');
      t.equal(meta.scrollDialog, true, 'Settings uses shared flex scroll-dialog');
      t.equal(meta.diffLive, 'polite', '#s-diff-hint uses aria-live="polite"');
      if (meta.overflows) {
        t.equal(meta.fits, false, 'overflowing Settings is not marked .fits');
        t.expect(meta.cueDisplay !== 'none', 'Scroll for more cue visible while overflowing');
        t.expect(/gradient/.test(meta.mask), 'bottom fade mask active while overflowing: ' + meta.mask);
      }
      const contrast = await t.contrastReport({ selector: '#screens' });
      t.equal(contrast.fails.length, 0, 'Settings passes WCAG >= 4.5:1 contrast: ' + JSON.stringify(contrast.fails.slice(0, 3)));
      await shot(t, 'w5-s3-05-settings-top');
      await t.checkLayout({ allowScrollY: true });

      // 2. Live 'input' on Ambience volume slider: updates output/aria-valuetext/--pct/audio.ambienceLevel + rate-limited >= 180 ms preview ping (uiStep since W4-S5-01 / 6501911)
      const beforePlayed = (await t.state()).audio.played.filter((x) => x === 'uiStep').length;
      const t0 = await t.page.evaluate(() => {
        const start = performance.now();
        const n = document.getElementById('s-ambvol');
        for (const v of ['0.8', '0.7', '0.6', '0.5', '0.35']) {
          n.value = v;
          n.dispatchEvent(new Event('input', { bubbles: true }));
        }
        return start;
      });
      await t.waitFrames(2);
      let s = await t.state();
      const afterBurst = s.audio.played.filter((x) => x === 'uiStep').length;
      t.equal(afterBurst - beforePlayed, 1, '5 rapid input events fire strictly 1 rate-limited preview ping (>= 180 ms)');
      t.equal(s.settings.ambienceVol, 0.35, 'settings.ambienceVol updated live on input');
      t.expect(Math.abs(s.audio.ambienceLevel - 0.35) < 1e-6, 'audio.ambienceLevel scaled to 0.35: ' + s.audio.ambienceLevel);
      const ambDom = await t.page.evaluate(() => {
        const inp = document.getElementById('s-ambvol'), out = document.getElementById('s-ambvol-out');
        return [out.textContent.trim(), inp.getAttribute('aria-valuetext'), inp.style.getPropertyValue('--pct')];
      });
      t.equal(ambDom, ['35%', '35%', '35%'], 'Ambience slider output, aria-valuetext, and --pct updated live to 35%');

      // Wait for state: once the >= 180 ms cooldown elapses, the next slider input fires a second preview ping
      await t.page.waitForFunction(({ want }) => {
        const n = document.getElementById('s-ambvol');
        n.value = '0.4';
        n.dispatchEvent(new Event('input', { bubbles: true }));
        return window.__game.getState().audio.played.filter((x) => x === 'uiStep').length >= want;
      }, { want: afterBurst + 1 }, { timeout: 2000 });
      const elapsed = await t.page.evaluate((start) => performance.now() - start, t0);
      s = await t.state();
      t.expect(elapsed >= 175, 'rate-limit held the second preview ping for the cooldown: ' + Math.round(elapsed) + ' ms');
      t.equal(s.settings.ambienceVol, 0.4, 'ambienceVol updated to 0.4');

      // Ambience Off shuts bus to 0 regardless of ambienceVol; turning back on restores 0.4
      await t.page.selectOption('#s-ambience', '0');
      t.equal((await t.state()).audio.ambienceLevel, 0, 'Ambience Off zeroes ambienceLevel');
      await t.page.selectOption('#s-ambience', '1');
      t.expect(Math.abs((await t.state()).audio.ambienceLevel - 0.4) < 1e-6, 'Ambience On restores ambienceLevel to 0.4');

      // Scroll to bottom of Settings -> .at-end clears fade mask and scroll cue; capture Table & Rules view too
      await t.page.evaluate(() => {
        const f = document.querySelector('.form');
        f.scrollTop = f.scrollHeight;
        f.dispatchEvent(new Event('scroll'));
      });
      await t.waitFrames(2);
      const endState = await t.page.evaluate(() => {
        const sec = document.querySelector('.screen'), f = document.querySelector('.form');
        return {
          atEnd: sec.classList.contains('at-end'),
          cue: getComputedStyle(document.querySelector('.screen .menu'), '::before').display,
          mask: getComputedStyle(f).webkitMaskImage || getComputedStyle(f).maskImage,
        };
      });
      t.equal([endState.atEnd, endState.cue, endState.mask], [true, 'none', 'none'], 'scrolling to end clears scroll cue and fade mask');
      await t.page.evaluate(() => document.getElementById('s-difficulty').scrollIntoView({ block: 'center' }));
      await t.waitFrames(2);
      await shot(t, 'w5-s3-05-settings-rules');

      // Reload verifies ambienceVol persists and populates slider readout on reopen
      await t.reload();
      await t.waitIdle(30000);
      t.equal((await t.state()).settings.ambienceVol, 0.4, 'ambienceVol survives reload');
      await t.page.click('#b-settings');
      await t.page.waitForSelector('#s-ambvol-out');
      t.equal((await t.page.textContent('#s-ambvol-out')).trim(), '40%', 'reopened Settings displays saved 40% Ambience volume');
      await t.page.click('#b-back');

      // 3. Records .keys numeric values are right-aligned with tabular-nums
      await t.page.click('#b-records');
      await t.page.waitForSelector('.records-screen .keys td');
      const recAlign = await t.page.evaluate(() => {
        const td = document.querySelector('.records-screen .keys td'), cs = getComputedStyle(td);
        return { align: cs.textAlign, tab: cs.fontVariantNumeric };
      });
      t.equal(recAlign.align, 'right', 'Records .keys td numeric values are right-aligned');
      t.expect(/tabular-nums/.test(recAlign.tab), 'Records .keys td uses tabular-nums');
      await t.page.click('#b-back');

      // 4. Title interactive 1-row Easy|Standard|Expert pill + clickable 5-ball/Practice chip (CD-WF5-01)
      await t.page.click('#t-diff [data-tdiff="expert"]');
      t.equal((await t.state()).settings.difficulty, 'expert', 'Title difficulty pill switches to Expert in 1 click');
      await t.game('applySettings', { balls: 5, practice: true, difficulty: 'standard', ambienceVol: 1 });
      await t.game('scene', 'title');
      await t.page.waitForSelector('#b-rules-chip');
      t.expect(/5-BALL/.test(await t.page.textContent('#b-rules-chip')) && /PRACTICE/.test(await t.page.textContent('#b-rules-chip')), 'Title shows passive clickable 5-ball / Practice chip');
      await t.game('applySettings', { balls: 3, practice: false });
    },
  },
];
