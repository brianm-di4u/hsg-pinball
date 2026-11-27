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
  // ---------------------------------------------------------------------------------------------- W5-S4-02
  {
    name: 'W5-S4-02 Bathhouse Brass-Detent motion tokens, <50 ms :active tactile press depression & transitions across controls, interruptible 180 ms modal transitions (instant under reduced motion), armed confirmOn pulse + depleting bar, and in-place DOM updates in scores() and entry()',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });
      await t.game('scene', 'title');
      await t.waitFrames(2);

      // 1. Shared motion tokens on :root + active/hover/transition rules in stylesheet
      const cssCheck = await t.page.evaluate(() => {
        const rs = getComputedStyle(document.documentElement);
        const tokens = {
          durPress: rs.getPropertyValue('--dur-press').trim(),
          durUi: rs.getPropertyValue('--dur-ui').trim(),
          durModal: rs.getPropertyValue('--dur-modal').trim(),
          easeSnap: rs.getPropertyValue('--ease-snap').trim(),
          easeSettle: rs.getPropertyValue('--ease-settle').trim(),
        };
        const rules = [];
        for (const sheet of document.styleSheets) {
          try {
            for (const r of sheet.cssRules) rules.push(r.cssText);
          } catch { /* ignore */ }
        }
        const joined = rules.join('\n');
        const btnCs = getComputedStyle(document.getElementById('b-play'));
        const mgCs = getComputedStyle(document.querySelector('#modegrid li'));
        const launchCs = getComputedStyle(document.getElementById('b-launch'));
        const scrCs = getComputedStyle(document.querySelector('.screen'));
        const scrsCs = getComputedStyle(document.getElementById('screens'));
        return {
          tokens,
          hasBtnActive: /\.btn:active[^{]*\{[^}]*translateY\(1px\)[^}]*scale\(0\.985\)/.test(joined),
          hasSelectActive: /select:active[^{]*\{[^}]*translateY\(1px\)[^}]*scale\(0\.985\)/.test(joined),
          hasThumbActive: /slider-thumb[^{]*\{[^}]*transition/.test(joined) && /:active::-webkit-slider-thumb/.test(joined),
          hasLaunchActive: /\.btn\.launch\.ready:active/.test(joined),
          btnTrans: btnCs.transitionProperty,
          mgTrans: mgCs.transitionProperty,
          launchTrans: launchCs.transitionProperty,
          screenAnim: [scrCs.animationName, scrCs.animationDuration],
          screensAnim: [scrsCs.animationName, scrsCs.animationDuration],
        };
      });
      t.equal(cssCheck.tokens, {
        durPress: '70ms',
        durUi: '140ms',
        durModal: '180ms',
        easeSnap: 'cubic-bezier(0.2, 0.9, 0.3, 1)',
        easeSettle: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }, 'shared Bathhouse Brass-Detent motion tokens defined on :root');
      t.equal([cssCheck.hasBtnActive, cssCheck.hasSelectActive, cssCheck.hasThumbActive, cssCheck.hasLaunchActive], [true, true, true, true], ':active press depression and thumb/launch transitions present');
      t.expect(/transform/.test(cssCheck.btnTrans) && /border-color/.test(cssCheck.btnTrans), '.btn has transform & border-color transitions: ' + cssCheck.btnTrans);
      t.expect(/border-color/.test(cssCheck.mgTrans) && /transform/.test(cssCheck.mgTrans), '.mode-grid li has state transitions: ' + cssCheck.mgTrans);
      t.expect(/transform/.test(cssCheck.launchTrans), '#b-launch has transform transition: ' + cssCheck.launchTrans);
      t.equal(cssCheck.screenAnim, ['screen-in', '0.18s'], '.screen runs 180 ms scale/fade modal entrance');
      t.equal(cssCheck.screensAnim, ['screens-in', '0.18s'], '.screens runs 180 ms backdrop fade entrance');

      // Verify < 50 ms live :active depression on pointerdown
      const playBox = await t.page.locator('#b-play').boundingBox();
      await t.page.mouse.move(playBox.x + playBox.width / 2, playBox.y + playBox.height / 2);
      await t.page.mouse.down();
      const activeStyle = await t.page.evaluate(() => {
        const b = document.getElementById('b-play'), cs = getComputedStyle(b);
        return { matchesActive: b.matches(':active'), dur: cs.transitionDuration, shadow: cs.boxShadow };
      });
      await t.page.mouse.up();
      t.equal(activeStyle.matchesActive, true, 'pointerdown puts #b-play into :active');
      t.expect(parseFloat(activeStyle.dur) <= 0.05 && parseFloat(activeStyle.dur) > 0, ':active depression duration is < 50 ms (' + activeStyle.dur + ')');
      t.expect(/inset/.test(activeStyle.shadow), ':active applies inset highlight shadow: ' + activeStyle.shadow);

      // 2. Reduced motion disables modal & armed animations instantaneously
      await t.game('applySettings', { motion: 'reduced' });
      await t.game('scene', 'settings');
      const redModal = await t.page.evaluate(() => {
        const sc = getComputedStyle(document.querySelector('.screen')), wr = getComputedStyle(document.getElementById('screens'));
        const sel = getComputedStyle(document.getElementById('s-sound'));
        return { scAnim: sc.animationName, wrAnim: wr.animationName, selTrans: sel.transitionDuration };
      });
      t.equal(redModal, { scAnim: 'none', wrAnim: 'none', selTrans: '0s' }, 'body.reduced renders instant modals and disables control transitions');
      await t.game('applySettings', { motion: 'full' });

      // 3. confirmOn() .armed pulse + depleting countdown bar on Pause Quit button
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('scene', 'pause');
      await t.waitFrames(2);
      await t.page.click('#b-quit');
      const armedCheck = await t.page.evaluate(() => {
        const b = document.getElementById('b-quit');
        const cs = getComputedStyle(b), af = getComputedStyle(b, '::after');
        return {
          armed: b.classList.contains('armed'),
          confirmMs: b.style.getPropertyValue('--confirm-ms').trim(),
          btnAnim: cs.animationName,
          barAnim: af.animationName,
          barDur: af.animationDuration,
          barH: parseFloat(af.height),
        };
      });
      t.equal([armedCheck.armed, armedCheck.confirmMs, armedCheck.btnAnim, armedCheck.barAnim, armedCheck.barDur], [true, '6500ms', 'armed-pulse', 'armed-drain', '6.5s'], 'confirmOn arms with pulse + depleting countdown bar');
      t.expect(armedCheck.barH >= 2, 'depleting bar has visible height: ' + armedCheck.barH);
      await shot(t, 'w5-s4-02-pause-armed');
      await t.checkLayout();

      // 4. In-place DOM updates in screens.scores() (no modal section rebuild on 3/5-ball or difficulty toggle)
      await t.game('scene', 'scores');
      await t.waitFrames(2);
      await t.page.evaluate(() => { window.__scoresSec = document.querySelector('#screens .screen'); window.__scoresTable = document.querySelector('.scores'); });
      await t.page.click('[data-balls="5"]');
      await t.page.click('[data-diff="expert"]');
      const scoresInPlace = await t.page.evaluate(() => ({
        sameSec: document.querySelector('#screens .screen') === window.__scoresSec,
        sameTable: document.querySelector('.scores') === window.__scoresTable,
        active5: document.querySelector('[data-balls="5"]').getAttribute('aria-pressed'),
        activeExp: document.querySelector('[data-diff="expert"]').getAttribute('aria-pressed'),
      }));
      t.equal(scoresInPlace, { sameSec: true, sameTable: true, active5: 'true', activeExp: 'true' }, 'screens.scores() patches tbody & tab states in place without rebuilding modal DOM');

      // 5. In-place DOM updates in screens.entry() (no modal section rebuild on ▲/▼ arrow steps)
      await t.game('newGame', { balls: 3, seed: 7 });
      await t.game('pause');
      await t.game('setState', { player: { ball: 3, score: 9999990 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.page.waitForFunction(() => window.__game.getState().screen === 'entry', null, { timeout: 8000 });
      await t.page.evaluate(() => { window.__entrySec2 = document.querySelector('#screens .screen'); window.__entrySpans2 = [...document.querySelectorAll('.initials .ini span')]; });
      await t.page.click('[data-up="0"]');
      const entryInPlace = await t.page.evaluate(() => ({
        sameSec: document.querySelector('#screens .screen') === window.__entrySec2,
        sameSpans: [...document.querySelectorAll('.initials .ini span')].every((s, i) => s === window.__entrySpans2[i]),
        letters: [...document.querySelectorAll('.initials .ini span')].map((s) => s.textContent).join(''),
      }));
      t.equal(entryInPlace, { sameSec: true, sameSpans: true, letters: 'BAA' }, 'screens.entry() patches letter spans in place without rebuilding modal DOM');
      await shot(t, 'w5-s4-02-entry');
    },
  },
];
