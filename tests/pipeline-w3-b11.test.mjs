// Pipeline wave 3, batch W3-B11: WF-5 ui_mograph (W5-P-N04, W5-S4-02, W5-S5-16).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DMD, DW, DH, textWidth } from '../src/js/ui/dmd.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b11', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const clearSave = async (t) => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W5-P-N04 (Node)
  {
    name: 'W5-P-N04 scrollLine anchors at x = 2 - off (readable at left margin during 400 ms hold) and scrollMs computes full scroll duration for silhouette-art callouts wider than DW - 44',
    node: true,
    async run(t) {
      // 1. scrollLine(): long subtitle (> 21 chars) is immediately visible near x = 2 at age = 0 and age = 350 ms (NOT off-screen at x = 128!)
      const sub = 'SUPERIOR 1916: GREEN TILE MEDALLIONS';
      const d = new DMD();
      const calls = [];
      const origText = d.text.bind(d);
      d.text = (s, x, y, sc = 1, v = 3) => { calls.push({ s, x, y, sc, v }); return origText(s, x, y, sc, v); };
      d.push({ text: 'SUPERIOR', sub, ms: 1500, prio: 1 });
      d.frame(0, () => {}, false);
      const at0 = calls.find((c) => c.s === sub);
      t.expect(at0 && at0.x === 2, 'at age=0 scrollLine anchors at x=2 (got ' + JSON.stringify(at0) + ')');
      // Verify visible lit dots on the left side of the buffer during the 400 ms hold (y=21..27, x=2..30)
      let litAt0 = 0;
      for (let y = 21; y < 28; y++) for (let x = 2; x < 30; x++) if (d.buf[y * DW + x] >= 2) litAt0++;
      t.expect(litAt0 > 20, 'long subtitle has visible dots at left margin at age=0 (not blank): ' + litAt0);

      calls.length = 0;
      d.frame(350, () => {}, false);
      const at350 = calls.find((c) => c.s === sub);
      t.equal(at350 && at350.x, 2, 'during 400 ms hold (age=350) subtitle stays anchored at x=2');

      calls.length = 0;
      d.frame(400 + 28 * 10, () => {}, false);
      const atScroll = calls.find((c) => c.s === sub);
      t.equal(atScroll && atScroll.x, -8, 'after 400 ms hold, subtitle scrolls left as x = 2 - off (-8 at +280 ms)');

      // Reduced motion: wraps statically into visible rows inside [0, DW] without scrolling
      const dStill = new DMD();
      dStill.push({ text: 'SUPERIOR', sub, ms: 1500, prio: 1 });
      dStill.frame(0, () => {}, true);
      const snap0 = dStill.buf.join('');
      dStill.frame(600, () => {}, true);
      t.equal(dStill.buf.join(''), snap0, 'under reduced motion, long subtitle wraps statically without scrolling');

      // 2. scrollMs() for silhouette-art callouts: returns > 2200 ms when textWidth(c.sub) > DW - 44 (84 px) and 0 when <= 84 px
      const dArt = new DMD();
      dArt.art.raid = new Uint8Array(40 * 32).fill(2);
      dArt.art.multiball = new Uint8Array(40 * 32).fill(2);
      const raidCue = { text: 'RAID! 1967', sub: 'HIT 3 LIT TARGETS', ms: 2200, prio: 3, anim: { kind: 'mode', id: 'raid' } };
      const wRaid = textWidth(raidCue.sub);
      t.expect(wRaid > DW - 44, `HIT 3 LIT TARGETS width ${wRaid} > ${DW - 44}`);
      const raidScroll = dArt.scrollMs(raidCue);
      t.equal(raidScroll, 500 + 30 * (wRaid + 30), 'scrollMs computes full pass for wide silhouette-art sub');
      dArt.push(raidCue);
      t.equal(dArt.cur.ms, raidScroll, 'push() extends art callout duration so wide sub finishes scrolling without mid-scroll cutoff');
      // Short art callout (fits in 84 px): scrollMs stays 0
      const mbCue = { text: 'ARLINGTON MULTIBALL', sub: 'RAMP JACKPOTS', ms: 2600, prio: 3, anim: 'multiball' };
      t.equal(dArt.scrollMs(mbCue), 0, 'short art callout RAMP JACKPOTS (<= 84 px) does not stretch duration');
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-P-N04 (Browser)
  {
    name: 'W5-P-N04 browser: DMD clock freezes while paused or modal is open, toastTimer pauses behind Pause/modals without expiring, and confirmOn pauses across hidden tabs',
    viewports: ['desktop'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });

      // 1. DMD clock freezes when a modal (screens.current) opens during a live game, even without Pause
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('act', 'plunge', 0.9);
      await t.waitFrames(4);
      await t.game('act', 'switch', 'bhFordyce', 'target');
      await t.waitFrames(2);
      const beforeModal = await t.page.evaluate(() => ({ s: window.__game.getState(), ti: window.__game.timingInfo() }));
      t.expect(!!beforeModal.s.dmd.text, 'active DMD callout present before opening modal: ' + beforeModal.s.dmd.text);
      await t.game('scene', 'settings');
      await t.waitFrames(3);
      const t0 = (await t.game('timingInfo')).clock;
      await t.page.waitForTimeout(1800);
      await t.waitFrames(4);
      const afterModal = await t.page.evaluate(() => ({ s: window.__game.getState(), ti: window.__game.timingInfo() }));
      t.equal(afterModal.ti.clock, t0, 'DMD render clock stays frozen while Settings modal is open during a game');
      t.equal(afterModal.s.dmd.text, beforeModal.s.dmd.text, 'active DMD callout does not expire behind open modal');

      // 2. Toast timer freezes/holds behind Pause for > 3.5 s (longer than 3.4 s TOAST_SEC) and resumes cleanly without expiring
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);
      await t.game('setState', { player: { skillShots: 1 } });
      await t.game('step', 1);
      await t.page.waitForFunction(() => window.__game.toast().shown, null, { timeout: 5000 });
      t.expect((await t.game('toast')).left > 2.5, 'toast active with pause-frozen countdown: ' + JSON.stringify(await t.game('toast')));
      // Real Pause for 3.6 s (> 3.4 s toast lifetime): toast must wait and NOT expire
      await t.game('resume');
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      await t.waitFrames(2);
      t.equal((await t.game('toast')).shown, false, 'toast hidden while Pause is open');
      t.equal((await t.game('toast')).waiting[0], 'skill', 'toast returned to queue while paused');
      await t.page.waitForTimeout(3600);
      await t.waitFrames(2);
      t.equal((await t.game('toast')).waiting[0], 'skill', 'toast still waiting after 3.6 s (> 3.4 s) behind Pause (never expired on wall clock)');
      // Resume: toast reappears cleanly with full lifetime
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
      await t.page.waitForFunction(() => window.__game.toast().shown, null, { timeout: 3000 });
      const resumedToast = await t.game('toast');
      t.equal(resumedToast.goal, 'skill', 'toast reappears after Pause closes');
      t.expect(resumedToast.left > 2.5, 'resumed toast gets fresh unpaused duration: ' + resumedToast.left);

      // 3. confirmOn pauses its timer while tab is hidden (visibilitychange) and resumes when visible
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      const visRes = await t.page.evaluate(() => {
        const origST = window.setTimeout, origCT = window.clearTimeout;
        let cleared = 0; const scheduled = [];
        window.setTimeout = (fn, ms, ...a) => { scheduled.push(ms); return origST.call(window, fn, ms, ...a); };
        window.clearTimeout = (id) => { cleared++; return origCT.call(window, id); };
        const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
        try {
          const btn = document.getElementById('b-quit');
          btn.focus();
          btn.click();
          const armed1 = btn.classList.contains('armed');
          cleared = 0; scheduled.length = 0;
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
          document.dispatchEvent(new Event('visibilitychange'));
          const clearedOnHide = cleared;
          const armedWhileHidden = btn.classList.contains('armed');
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
          document.dispatchEvent(new Event('visibilitychange'));
          return { armed1, clearedOnHide, armedWhileHidden, scheduled };
        } finally {
          window.setTimeout = origST;
          window.clearTimeout = origCT;
          if (desc) Object.defineProperty(Document.prototype, 'hidden', desc);
          else delete document.hidden;
        }
      });
      t.equal([visRes.armed1, visRes.armedWhileHidden], [true, true], 'confirmOn stays armed when tab hides');
      t.expect(visRes.clearedOnHide >= 1, 'confirmOn clears pending timeout when tab hides');
      t.expect(visRes.scheduled.some((ms) => ms >= 5000 && ms <= 6500), 'confirmOn reschedules remaining timeout when tab returns: ' + JSON.stringify(visRes.scheduled));
    },
  },
];
