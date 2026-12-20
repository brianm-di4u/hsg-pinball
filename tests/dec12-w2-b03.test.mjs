// Pipeline dec12 Wave 2, Batch W2-B03:
// - W2-S4-10 (merged W2-S1-09, W2-S2-06, W2-S3-09, W2-S5-12, W6-S2-07): touch upper/lower nudge & flip teaching + proportional Help zone diagram
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEPS, CONTEXT_TIPS, TIP_MAX_WORDS, KINDS, tipText, contextTipText } from '../src/js/ui/coach.js';
import * as INPUT from '../src/js/ui/input.js';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import * as RULES from '../src/js/sim/rules.js';
import * as LAMPS from '../src/js/sim/lamps.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const words = (s) => s.trim().split(/\s+/).length;

function rigInput(W = 400, H = 800) {
  const had = { window: globalThis.window, document: globalThis.document };
  const quiet = { addEventListener() {}, removeEventListener() {} };
  globalThis.window = quiet; globalThis.document = { ...quiet, hidden: false };
  const L = {}, evs = [], held = { flipL: false, flipR: false };
  const target = {
    addEventListener: (ty, f) => { (L[ty] ||= []).push(f); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
    setPointerCapture() {},
  };
  try {
    INPUT.createInput(target, {
      touchActive: () => true,
      wingsActive: () => false,
      action(a, down, ts, src) {
        evs.push({ a, down, ts, src });
        if (a in held) held[a] = down;
      },
    }, []);
  } finally {
    if (had.window === undefined) delete globalThis.window; else globalThis.window = had.window;
    if (had.document === undefined) delete globalThis.document; else globalThis.document = had.document;
  }
  const fire = (ty, e) => { for (const f of L[ty] || []) f({ currentTarget: target, target, preventDefault() {}, ...e }); };
  const touch = (ty, id, x, y, ts) => fire(ty, { changedTouches: [{ identifier: id, clientX: x, clientY: y }], timeStamp: ts });
  return { evs, held, touch };
}

export const tests = [
  {
    name: 'W2-S4-10 coach & input constants distinguish lower flips from upper 28% L/U/R nudges, preserve <=60 ms chord and <=12-word tips',
    node: true,
    async run(t) {
      t.expect(INPUT.TOUCH_ZONES && INPUT.TOUCH_ZONES.nudgeTop === 0.28 && INPUT.TOUCH_ZONES.chordMs === 60, 'input.js exports TOUCH_ZONES { nudgeTop: 0.28, chordMs: 60 }: ' + JSON.stringify(INPUT.TOUCH_ZONES));

      for (let i = 0; i < STEPS.length; i++) for (const k of KINDS) {
        const s = tipText(i, k);
        t.expect(words(s) >= 4 && words(s) <= TIP_MAX_WORDS && /[.]$/.test(s), `STEPS[${i}]/${k} fits <=${TIP_MAX_WORDS} words: "${s}" (${words(s)})`);
      }
      for (const id of Object.keys(CONTEXT_TIPS)) for (const k of KINDS) {
        const s = contextTipText(id, k);
        t.expect(words(s) >= 4 && words(s) <= TIP_MAX_WORDS && /[.]$/.test(s), `CONTEXT_TIPS.${id}/${k} fits <=${TIP_MAX_WORDS} words: "${s}" (${words(s)})`);
      }

      const flipTouch = tipText(1, 'touch');
      t.expect(/lower\s+left\s+or\s+right/i.test(flipTouch) && /top\s+nudge/i.test(flipTouch), 'opening touch flip tip distinguishes lower flips from top nudges: "' + flipTouch + '"');
      const laneTouch = contextTipText('lane', 'touch');
      t.expect(/lower\s+left\s+or\s+right/i.test(laneTouch) && /S·P·A/.test(laneTouch), 'lane-change touch tip specifies lower left or right: "' + laneTouch + '"');
      const nudgeTouch = contextTipText('nudge', 'touch');
      t.expect(/top/i.test(nudgeTouch) && /left/i.test(nudgeTouch) && /up|middle|center/i.test(nudgeTouch) && /right/i.test(nudgeTouch) && /two fingers/i.test(nudgeTouch) && /nudge/i.test(nudgeTouch) && /tilt/i.test(nudgeTouch),
        'nudge touch tip names top L/U/R, two fingers, nudge, and tilt cost: "' + nudgeTouch + '"');

      // Boundary check at 27% vs 29% across all horizontal thirds and same-side chord at 60 ms vs 61 ms
      const io = rigInput(390, 600);
      const yAbove = 600 * 0.27, yBelow = 600 * 0.29;
      io.touch('touchstart', 1, 390 * 0.16, yAbove, 10); io.touch('touchend', 1, 390 * 0.16, yAbove, 40);
      io.touch('touchstart', 2, 390 * 0.50, yAbove, 80); io.touch('touchend', 2, 390 * 0.50, yAbove, 110);
      io.touch('touchstart', 3, 390 * 0.84, yAbove, 150); io.touch('touchend', 3, 390 * 0.84, yAbove, 180);
      t.equal(io.evs.map((e) => [e.a, e.down]), [['nudgeL', true], ['nudgeU', true], ['nudgeR', true]], 'upper 27% thirds fire nudgeL/nudgeU/nudgeR without flipping');
      t.equal([io.held.flipL, io.held.flipR], [false, false], 'no flipper latched after upper-third taps');

      io.evs.length = 0;
      io.touch('touchstart', 4, 390 * 0.25, yBelow, 300);
      t.equal([io.held.flipL, io.held.flipR, io.evs[0].a], [true, false, 'flipL'], 'lower 29% left flips immediately');
      io.touch('touchend', 4, 390 * 0.25, yBelow, 350);
      io.touch('touchstart', 5, 390 * 0.75, yBelow, 400);
      t.equal([io.held.flipL, io.held.flipR, io.evs[io.evs.length - 1].a], [false, true, 'flipR'], 'lower 29% right flips immediately');
      io.touch('touchend', 5, 390 * 0.75, yBelow, 450);

      // Chord at 60 ms triggers nudgeL and releases flipL; at 61 ms keeps flipL held without nudge
      io.evs.length = 0;
      io.touch('touchstart', 6, 80, 420, 500);
      io.touch('touchstart', 7, 100, 420, 560);
      t.equal(io.held.flipL, false, '60 ms same-side chord releases flipL');
      t.expect(io.evs.some((e) => e.a === 'nudgeL' && e.down), '60 ms same-side chord fires nudgeL');
      io.touch('touchend', 6, 80, 420, 590); io.touch('touchend', 7, 100, 420, 595);

      io.evs.length = 0;
      io.touch('touchstart', 8, 80, 420, 700);
      io.touch('touchstart', 9, 100, 420, 761);
      t.equal(io.held.flipL, true, '61 ms second same-side finger keeps flipL held');
      t.expect(!io.evs.some((e) => e.a.startsWith('nudge')), '61 ms second same-side finger does not nudge');
      io.touch('touchend', 8, 80, 420, 800); io.touch('touchend', 9, 100, 420, 810);
    },
  },
  {
    name: 'W2-S4-10 live browser: Title hint, Help proportional 28% zone diagram & copy, upper/lower touch traces, Skip safety, outlane nudge tip, and pause/resume focus',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.waitIdle(30000);

      // 1. Title screen touch hint (on mobile touch viewport)
      if (t.viewport === 'mobile') {
        const titleHint = await t.page.evaluate(() => document.querySelector('.title .hint')?.textContent || '');
        t.expect(/lower\s+left\s+or\s+right/i.test(titleHint) && /top\s+nudge/i.test(titleHint), 'Title touch hint distinguishes lower flips from top nudges: "' + titleHint + '"');
      }

      // 2. Help proportional 28% / 72% zone diagram and updated copy across 320 portrait, 430 portrait, short landscape, and desktop
      const checkHelpAt = async (label, vp) => {
        if (vp) { await t.page.setViewportSize(vp); await t.waitFrames(6); }
        await t.game('scene', 'help');
        await t.page.waitForSelector('#help-zones');
        const info = await t.page.evaluate(() => {
          const table = document.querySelector('#help-zones .zm-table');
          const top = document.querySelector('#help-zones .zm-top');
          const bot = document.querySelector('#help-zones .zm-bot');
          const topCells = [...document.querySelectorAll('#help-zones .zm-top .zm-cell')].map((el) => ({ z: el.dataset.zone, r: el.getBoundingClientRect() }));
          const botCells = [...document.querySelectorAll('#help-zones .zm-bot .zm-cell')].map((el) => ({ z: el.dataset.zone, r: el.getBoundingClientRect() }));
          const tr = table.getBoundingClientRect(), topr = top.getBoundingClientRect(), botr = bot.getBoundingClientRect();
          const hpA = document.getElementById('hp-a');
          const rows = Object.fromEntries([...document.querySelectorAll('#hp-a > table.keys > tbody > tr')].map((r) => [r.querySelector('th').textContent, r.querySelector('td').textContent]));
          const scr = document.querySelector('#screens .screen');
          return {
            topRatio: topr.height / Math.max(1, tr.height),
            botRatio: botr.height / Math.max(1, tr.height),
            topW: topCells.map((c) => +(c.r.width / Math.max(1, topr.width)).toFixed(3)),
            botW: botCells.map((c) => +(c.r.width / Math.max(1, botr.width)).toFixed(3)),
            topZones: topCells.map((c) => c.z),
            botZones: botCells.map((c) => c.z),
            cap: document.getElementById('hz-cap')?.textContent || '',
            hpAText: hpA.textContent,
            rows,
            overflowX: scr.scrollWidth - scr.clientWidth,
            permNudgeBtn: !!document.querySelector('#stage button[id*="nudge"], #side button[id*="nudge"]'),
          };
        });
        t.expect(Math.abs(info.topRatio - 0.28) <= 0.03, `${label}: diagram top ratio ~0.28 (got ${info.topRatio.toFixed(3)})`);
        t.expect(Math.abs(info.botRatio - 0.72) <= 0.03, `${label}: diagram bottom ratio ~0.72 (got ${info.botRatio.toFixed(3)})`);
        t.equal(info.topZones, ['nudgeL', 'nudgeU', 'nudgeR'], `${label}: upper thirds L/U/R`);
        t.equal(info.botZones, ['flipL', 'flipR'], `${label}: lower halves L/R`);
        for (const w of info.topW) t.expect(Math.abs(w - 1 / 3) <= 0.03, `${label}: upper third width ~0.333 (got ${w})`);
        for (const w of info.botW) t.expect(Math.abs(w - 0.5) <= 0.03, `${label}: lower half width ~0.500 (got ${w})`);
        t.expect(/28%/.test(info.cap) && /left, up, right/i.test(info.cap), `${label}: caption explains 28% L/U/R: "${info.cap}"`);
        t.expect(!/top strip/i.test(info.hpAText), `${label}: no "top strip" wording in Help`);
        t.expect(info.overflowX <= 2, `${label}: Help has no horizontal overflow (${info.overflowX}px)`);
        t.equal(info.permNudgeBtn, false, `${label}: CD-WF5-03 no permanent HUD nudge button`);
        if (t.viewport === 'mobile') {
          t.expect(/^Tap the top part of the table/.test(info.rows.Nudge || '') && /60 ms/.test(info.rows.Nudge || '') && /Repeated nudges earn tilt warnings/.test(info.rows.Nudge || ''),
            `${label}: touch Help Nudge line names top part, 60 ms chord, and tilt warnings: "${info.rows.Nudge}"`);
        }
      };

      if (t.viewport === 'mobile') {
        await checkHelpAt('mobile 320x568', { width: 320, height: 568 });
        await checkHelpAt('mobile 430x932', { width: 430, height: 932 });
        await checkHelpAt('mobile landscape 844x390', { width: 844, height: 390 });
        await t.page.setViewportSize({ width: 390, height: 844 });
        await t.waitFrames(6);
      } else {
        await checkHelpAt('desktop 1280x800', null);
      }

      // 3. Live Expert Ball 1 touch/pointer zone tests, Skip safety, outlane nudge tip, and pause/resume focus
      await t.game('applySettings', { difficulty: 'expert', tipsSeen: false, motion: 'reduced' });
      await t.game('newGame', { balls: 3, seed: 19, difficulty: 'expert' });
      await t.game('pause');
      await t.game('step', 30);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'plunge', null, { timeout: 6000 });
      await t.game('act', 'plunge', 0.9);
      await t.game('step', 90);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'flip', null, { timeout: 6000 });
      const flipCoach = await t.page.evaluate(() => ({ c: window.__game.coach(), live: window.__game.liveState() }));
      if (t.viewport === 'mobile') {
        t.expect(/lower\s+left\s+or\s+right/i.test(flipCoach.c.text) && /top\s+nudge/i.test(flipCoach.c.text), 'live mobile flip tip distinguishes lower flips from top nudges: "' + flipCoach.c.text + '"');
        const said = flipCoach.live.text === flipCoach.c.text || flipCoach.live.pending.some((q) => q.text === flipCoach.c.text);
        t.expect(said, 'live aria region announces or queues flip tip: ' + JSON.stringify(flipCoach.live));
      }

      // Verify Skip button while visible skips tips without flipping or nudging
      await t.page.click('#coach-skip');
      await t.waitFrames(3);
      const afterSkip = await t.page.evaluate(() => ({ c: window.__game.coach(), s: window.__game.getState() }));
      t.equal([afterSkip.c.shown, afterSkip.s.player.bob, afterSkip.s.player.warnings], [false, 0, 0], 'Skip dismisses tips with zero nudge/warnings');
      t.expect(afterSkip.s.physics.flippers.every((f) => !f.held), 'Skip leaves both flippers released');

      // Test live upper-third nudges (L/U/R) and lower-half flips on resumed Expert Ball 1 at zero warnings
      const dispatchTableTouch = async (relX, relY) => t.page.evaluate(([rx, ry]) => {
        const el = document.getElementById('table');
        const r = el.getBoundingClientRect();
        const x = r.left + r.width * rx, y = r.top + r.height * ry;
        if (typeof Touch !== 'undefined') {
          const id = Math.floor(Math.random() * 1e6) + 1;
          const t0 = new Touch({ identifier: id, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
          el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t0], targetTouches: [t0], changedTouches: [t0] }));
          el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t0] }));
        } else {
          el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 11, button: 0, clientX: x, clientY: y }));
          el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 11, button: 0, clientX: x, clientY: y }));
        }
      }, [relX, relY]);

      // Reset to calm ball in mid-play, zero warnings; cabinet nudge left -> ball inertia right (+vx), up -> (-vy), right -> (-vx)
      for (const [label, rx, expVxSign, expVySign] of [['upper-left', 0.16, 1, 0], ['upper-center', 0.50, 0, -1], ['upper-right', 0.84, -1, 0]]) {
        await t.game('setState', { player: { bob: 0, warnings: 0, tilted: false }, ball: { inLane: false, saveUntil: 0 } });
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.game('step', 2);
        const before = await t.state();
        await dispatchTableTouch(rx, 0.20);
        await t.game('step', 2);
        const after = await t.state();
        const b = after.physics.balls[0];
        t.expect(after.player.bob > before.player.bob, `${label} tap at relY=0.20 nudges (bob ${before.player.bob} -> ${after.player.bob})`);
        t.equal([after.player.warnings, after.player.tilted], [0, false], `${label} isolated tap from rest triggers 0 warnings and no tilt`);
        t.expect(after.physics.flippers.every((f) => !f.held), `${label} tap leaves neither flipper latched`);
        if (expVxSign > 0) t.expect(b.vx > 20, `${label} nudges cabinet left (ball inertia +vx=${b.vx.toFixed(1)})`);
        if (expVxSign < 0) t.expect(b.vx < -20, `${label} nudges cabinet right (ball inertia -vx=${b.vx.toFixed(1)})`);
        if (expVySign < 0) t.expect(b.vy < -20, `${label} nudges cabinet up (ball inertia -vy=${b.vy.toFixed(1)})`);
      }

      // Lower 29% touch flips immediately without nudging (step enough ticks to cover paused RAF timestamp offset)
      await t.game('setState', { player: { bob: 0, warnings: 0, tilted: false } });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.page.evaluate(() => {
        const el = document.getElementById('table'), r = el.getBoundingClientRect();
        const x = r.left + r.width * 0.25, y = r.top + r.height * 0.29;
        const t0 = new Touch({ identifier: 77, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
        el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t0], targetTouches: [t0], changedTouches: [t0] }));
      });
      await t.game('step', 20);
      const lowL = await t.state();
      t.equal([lowL.physics.flippers[0].held, lowL.physics.flippers[1].held, lowL.player.bob], [true, false, 0], 'lower 29% left touch flips left immediately with zero nudge');
      await t.page.evaluate(() => {
        const el = document.getElementById('table'), r = el.getBoundingClientRect();
        const x = r.left + r.width * 0.25, y = r.top + r.height * 0.29;
        const t0 = new Touch({ identifier: 77, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t0] }));
      });
      await t.game('step', 20);

      // Pause & Resume returns focus to #table without latched input
      await t.page.click('#b-menu');
      await t.page.waitForSelector('#b-resume');
      await t.page.click('#b-resume');
      await t.waitFrames(4);
      const postRes = await t.page.evaluate(() => ({
        focusId: document.activeElement?.id || null,
        inp: window.__game.inputInfo(),
        flippers: window.__game.getState().physics.flippers.map((f) => f.held),
      }));
      t.equal(postRes.focusId, 'table', 'Resume restores focus to #table');
      t.equal([postRes.inp.keys, postRes.inp.touches, postRes.inp.mice], [0, 0, 0], 'Resume leaves zero latched inputs');
      t.equal(postRes.flippers, [false, false], 'Resume leaves both flippers released');

      // Outlane approach triggers contextual nudge tip cleanly with updated copy
      await t.game('applySettings', { tipsSeen: false });
      await t.page.evaluate(() => { const g = window.__game; g.newGame({ balls: 3, seed: 23, difficulty: 'standard' }); g.setState({ features: { lockLit: false } }); });
      await t.game('pause');
      await t.game('step', 30);
      await t.game('act', 'plunge', 0.9);
      await t.game('step', 90);
      await t.game('setState', { ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 40, 0, -1600);
      await t.game('step', 400);
      await t.waitFrames(4);
      await t.game('act', 'plunge', 0.9);
      await t.game('step', 90);
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('setState', { ball: { saveUntil: 0 } });
      await t.game('act', 'switch', 'outL');
      await t.game('step', 2);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'nudge', null, { timeout: 6000 });
      const nudgeTip = await t.game('coach');
      if (t.viewport === 'mobile') {
        t.expect(/top/i.test(nudgeTip.text) && /left/i.test(nudgeTip.text) && /up/i.test(nudgeTip.text) && /right/i.test(nudgeTip.text) && /tilt/i.test(nudgeTip.text),
          'mobile outlane nudge tip names top L/U/R and tilt cost: "' + nudgeTip.text + '"');
      } else {
        t.expect(/nudge/i.test(nudgeTip.text) && /tilt/i.test(nudgeTip.text), 'desktop outlane nudge tip names keys and tilt cost: "' + nudgeTip.text + '"');
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W2-S5-01
  {
    name: 'W2-S5-01 separate open-play rowOpenHintMask names only the final 1-2 missing houses, clears on completion, preserves 1.5x second Row and active mode rowLiveMask',
    node: true,
    async run(t) {
      t.expect(typeof LAMPS.rowOpenHintMask === 'function', 'lamps.js exports rowOpenHintMask');
      t.expect(LAMPS.ROW_HINT_TAG && typeof LAMPS.ROW_HINT_TAG.text === 'string', 'lamps.js exports ROW_HINT_TAG styling');
      const T = compileTable(spec);
      const mk = (seed = 31) => {
        const G = createGame(T, { seed }); newGame(G, { balls: 3, seed });
        Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
        Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 });
        return G;
      };
      const hitBh = (G, i) => {
        const b = G.w.balls[0];
        G.w.events.push({ t: 'target', sw: T.sw['bh' + BATHHOUSES[i]], speed: 1200, dir: 1, ball: b.id, x: 240, y: 500 });
        tick(G);
      };

      // Contrast of ROW_HINT_TAG text on dark fill >= 4.5:1
      const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
      const cr = (lum(LAMPS.ROW_HINT_TAG.text) + 0.05) / (lum('#0a0812') + 0.05);
      t.expect(cr >= 4.5, `ROW_HINT_TAG text contrast >= 4.5:1 (${cr.toFixed(2)}:1)`);

      // 5/8 control (3 missing) -> 0
      const G = mk(31);
      G.f.row = [1, 1, 1, 1, 1, 0, 0, 0];
      t.equal([LAMPS.rowOpenHintMask(G), LAMPS.rowLiveMask(G)], [0, 0], '5/8 control: neither hint nor live mask');

      // Each of the 8 houses last in turn (7/8) -> exact 1-bit open-play hint mask; rowLiveMask stays 0
      for (let i = 0; i < 8; i++) {
        G.f.row = BATHHOUSES.map((_, j) => (j === i ? 0 : 1));
        t.equal([LAMPS.rowOpenHintMask(G), LAMPS.rowLiveMask(G)], [1 << i, 0], `7/8 last house ${BATHHOUSES[i]}: exact hint bit, rowLiveMask=0`);
      }

      // Same-bank pairs (left bank 0+1, right bank 6+7) and mixed pair (3+4)
      for (const [label, pair] of [['left bank pair', [0, 1]], ['right bank pair', [6, 7]], ['mixed pair', [3, 4]]]) {
        G.f.row = BATHHOUSES.map((_, j) => (pair.includes(j) ? 0 : 1));
        const want = pair.reduce((m, j) => m | (1 << j), 0);
        t.equal([LAMPS.rowOpenHintMask(G), LAMPS.rowLiveMask(G)], [want, 0], `6/8 ${label}: exact 2-bit hint mask`);
      }

      // Completion clears hint mask, lights Grand Soak; second Row at 6/8 & 7/8 hints and completes to 1.5x
      G.f.row = [1, 1, 1, 1, 1, 1, 1, 0];
      t.equal(LAMPS.rowOpenHintMask(G), 1 << 7, '7/8 Lamar missing before completion');
      hitBh(G, 7);
      t.equal([LAMPS.rowOpenHintMask(G), G.f.grandSoakLit, G.f.grandSoakMult], [0, true, 1], '8th hit clears hint and lights Grand Soak 1x');
      G.f.row = [0, 1, 1, 1, 1, 1, 1, 0];
      t.equal(LAMPS.rowOpenHintMask(G), (1 << 0) | (1 << 7), 'second Row 6/8 while grandSoakLit shows both missing houses');
      hitBh(G, 0);
      t.equal(LAMPS.rowOpenHintMask(G), 1 << 7, 'second Row 7/8 shows final missing house');
      hitBh(G, 7);
      t.equal([LAMPS.rowOpenHintMask(G), G.f.grandSoakLit, G.f.grandSoakMult], [0, true, 1.5], 'second Row 8th hit clears hint and upgrades Grand Soak to 1.5x');

      // Active modes / multiballs retain their own masks and suppress open-play hint
      const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));
      for (const [label, setup] of [
        ['Raid', (g) => api.startMode(g, MODE.raid)],
        ['Soak', (g) => api.startMode(g, MODE.soak)],
        ['Grand Soak', (g) => api.startGrandSoak(g)],
        ['Valley', (g) => api.startValley(g)],
      ]) {
        const M = mk(41);
        M.f.row = [1, 1, 1, 1, 1, 1, 1, 0];
        setup(M);
        t.equal(LAMPS.rowOpenHintMask(M), 0, `${label}: open-play hint mask is 0`);
        t.expect(LAMPS.rowLiveMask(M) > 0, `${label}: rowLiveMask retains active mask (${LAMPS.rowLiveMask(M)})`);
      }
      G.f.row = [1, 1, 1, 1, 1, 1, 1, 0]; G.scene = 'attract';
      t.equal(LAMPS.rowOpenHintMask(G), 0, 'attract scene returns 0');
    },
  },
  {
    name: 'W2-S5-01 live browser (2D & 3D, full & reduced, 320/390/430 & desktop): final 1-2 missing houses show quiet readable tags >=9px clear of hardware, clear on completion, keep modes separate',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, callouts: false, motion: 'full' });
      const meets = (a, b) => a && b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
      const readTags = () => t.page.evaluate(() => {
        const g = window.__game; g.step(0);
        const info = g.tagInfo(), s = g.getState();
        let clear = info && info.clear;
        if (info && !clear) {
          const box = (x0, y0, x1, y1) => { const a = g.viewScreen(x0, y1), b = g.viewScreen(x1, y0); return [a[0], a[1], b[0], b[1]]; };
          clear = { arlington: box(213, 746, 272, 800), lock: box(224, 600, 262, 662), reserve: box(383, 683, 428, 762) };
        }
        return { ...info, clear, view: s.view, row: s.features.row, grandSoakLit: s.features.grandSoakLit, grandSoakMult: s.features.grandSoakMult };
      });
      const verifyHint = (label, info, wantIdx) => {
        t.equal(info.tags.map((q) => q.i), wantIdx, `${label}: exact missing houses ${wantIdx.map((i) => BATHHOUSES[i]).join(',') || 'none'}`);
        t.equal(info.liveMask, 0, `${label}: liveMask stays 0 in open play`);
        t.equal(info.hintMask, wantIdx.reduce((m, i) => m | (1 << i), 0), `${label}: hintMask matches`);
        for (const q of info.tags) {
          t.equal(q.kind, 'hint', `${label}: ${q.name} tagged as quiet hint`);
          t.expect(q.visible && q.px >= 9, `${label}: ${q.name} visible at >=9 CSS px (${q.px})`);
          for (const [k, b] of Object.entries(info.clear)) if (b) t.expect(!meets(q.rect, b), `${label}: ${q.name} clear of ${k}`);
        }
        for (const a of info.tags) for (const b of info.tags) if (a.i < b.i) t.expect(!meets(a.rect, b.rect), `${label}: ${a.name} and ${b.name} do not overlap`);
      };

      for (const tier of ['3d', '2d']) {
        if (tier === '2d') { await t.game('applySettings', { tier: '2d' }); await t.waitFrames(4); }
        const curView = (await t.state()).view;
        if (tier === '3d' && curView !== '3d') { t.log(`skipping 3d (view=${curView})`); continue; }

        await t.game('newGame', { balls: 3, seed: 51 });
        await t.game('pause'); await t.game('step', 241);
        await t.game('setState', { ball: { saveUntil: 0 } });

        // 5/8 control -> no tags
        await t.game('setState', { features: { row: [1, 1, 1, 1, 1, 0, 0, 0] } });
        await t.game('step', 1); await t.waitFrames(2);
        verifyHint(`${tier} 5/8 control`, await readTags(), []);

        // 6/8 same-bank pair (Superior + Hale) & mixed pair (Fordyce + Quapaw)
        await t.game('setState', { features: { row: [0, 0, 1, 1, 1, 1, 1, 1] } });
        await t.game('step', 1); await t.waitFrames(2);
        const sameBankFull = await readTags();
        verifyHint(`${tier} 6/8 same-bank`, sameBankFull, [0, 1]);

        await t.game('applySettings', { motion: 'reduced' });
        await t.waitFrames(2);
        const sameBankRed = await readTags();
        verifyHint(`${tier} 6/8 same-bank reduced`, sameBankRed, [0, 1]);
        t.equal(sameBankRed.tags.map((q) => q.rect), sameBankFull.tags.map((q) => q.rect), `${tier}: steady tag positions in full vs reduced motion`);
        await t.game('applySettings', { motion: 'full' });

        await t.game('setState', { features: { row: [1, 1, 1, 0, 0, 1, 1, 1] } });
        await t.game('step', 1); await t.waitFrames(2);
        verifyHint(`${tier} 6/8 mixed pair`, await readTags(), [3, 4]);

        // 7/8 single house (Lamar), then real switch completes Row -> clears tags and lights Grand Soak
        await t.game('setState', { features: { row: [1, 1, 1, 1, 1, 1, 1, 0] } });
        await t.game('step', 1); await t.waitFrames(2);
        verifyHint(`${tier} 7/8 Lamar`, await readTags(), [7]);
        await t.game('act', 'switch', 'bhLamar');
        await t.game('step', 2); await t.waitFrames(2);
        const after8 = await readTags();
        verifyHint(`${tier} after 8th hit`, after8, []);
        t.equal(after8.grandSoakLit, true, `${tier}: 8th hit lights Grand Soak`);

        // Second Row while Grand Soak already lit: 7/8 shows quiet tag, 8th hit clears and upgrades to 1.5x
        await t.game('setState', { features: { row: [0, 1, 1, 1, 1, 1, 1, 1] } });
        await t.game('step', 1); await t.waitFrames(2);
        verifyHint(`${tier} 2nd Row 7/8 Superior`, await readTags(), [0]);
        await t.game('act', 'switch', 'bhSuperior');
        await t.game('step', 2); await t.waitFrames(2);
        const after2nd = await readTags();
        verifyHint(`${tier} 2nd Row completed`, after2nd, []);
        t.equal(after2nd.grandSoakMult, 1.5, `${tier}: 2nd Row upgrades Grand Soak to 1.5x`);

        // Active modes (Raid, Grand Soak, Valley) retain their own live masks, separate from hintMask
        await t.game('setState', { features: { row: [1, 1, 1, 1, 1, 1, 1, 0] } });
        await t.game('act', 'mode', 2); await t.game('step', 300); await t.waitFrames(2);
        const raidInfo = await readTags();
        t.equal(raidInfo.hintMask, 0, `${tier} Raid: hintMask is 0`);
        t.expect(raidInfo.liveMask > 0 && raidInfo.tags.every((q) => q.kind === 'live'), `${tier} Raid: retains live mode tags`);
        await t.game('act', 'endMode', false); await t.game('step', 2);
        await t.game('act', 'multiball', 'soak'); await t.game('step', 30); await t.waitFrames(2);
        const soakInfo = await readTags();
        t.equal([soakInfo.hintMask, soakInfo.liveMask], [0, 0xff], `${tier} Grand Soak: all 8 live tags, hintMask=0`);
        await t.game('newGame', { balls: 3, seed: 53 });
        await t.game('pause'); await t.game('step', 241);
        await t.game('setState', { features: { row: [1, 0, 1, 1, 1, 1, 1, 0] } });
        await t.game('act', 'multiball', 'valley'); await t.game('step', 2); await t.waitFrames(2);
        const valInfo = await readTags();
        t.equal([valInfo.hintMask, valInfo.liveMask], [0, (1 << 1) | (1 << 7)], `${tier} Valley: retains live unhit Row tags, hintMask=0`);
      }

      // Check 320 and 430 mobile widths in 2D
      if (t.viewport === 'mobile') {
        await t.game('applySettings', { tier: '2d' });
        await t.game('newGame', { balls: 3, seed: 52 });
        await t.game('pause'); await t.game('step', 120);
        await t.game('setState', { ball: { inLane: false, saveUntil: 0 }, features: { row: [1, 1, 1, 0, 0, 1, 1, 1] } });
        for (const [w, h] of [[320, 568], [430, 932]]) {
          await t.page.setViewportSize({ width: w, height: h });
          await t.waitFrames(6);
          verifyHint(`mobile ${w}x${h} 2d mixed pair`, await readTags(), [3, 4]);
        }
        await t.page.setViewportSize({ width: 390, height: 844 });
        await t.waitFrames(4);
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W2-S5-02
  {
    name: 'W2-S5-02 single valleyCollectArmed predicate covers 5-shot, 6-shot, early Super Collect, ordinary & doubled payout once, timeout, cooldown, 5 lamp shapes, and <=3 Hz flashes',
    node: true,
    async run(t) {
      t.expect(typeof RULES.valleyCollectArmed === 'function', 'rules.js exports valleyCollectArmed');
      t.expect(LAMPS.VALLEY_COLLECT_RING && LAMPS.VALLEY_COLLECT_RING.light && LAMPS.VALLEY_COLLECT_RING.dark, 'lamps.js exports VALLEY_COLLECT_RING');
      const T = compileTable(spec), L = LAMPS.buildLamps();
      const shapes = [...new Set(L.map((l) => l.shape))].sort();
      t.equal(shapes, ['arrow', 'circle', 'rect', 'star', 'triangle'], 'all five playfield lamp shapes preserved');

      const mk = (seed = 61) => {
        const G = createGame(T, { seed }); newGame(G, { balls: 3, seed });
        Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
        Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 });
        return G;
      };
      const holdAll = (G) => { for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } }); };
      const hit = (G, name, kind = 'hit') => { G.w.events.push({ t: kind, sw: T.sw[name], speed: 1200, dir: 1, ball: G.w.balls[0].id, x: 240, y: 500 }); tick(G); };
      const sink = (G, hole) => { const h = T.holes.find((q) => q.name === hole), b = G.w.balls[0]; b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y; G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 }); tick(G); };
      const TIMES = Array.from({ length: 480 }, (_, i) => i / 120);

      // 1. 5-shot Valley (without Super): unarmed, all routes contribute
      const G = mk(61);
      api.startValley(G); tick(G); holdAll(G); G.lampShow = null;
      for (let i = 0; i < 5; i++) hit(G, 'orbitTop');
      t.equal([G.mb.shots, G.mb.superCollect, RULES.valleyCollectArmed(G)], [5, false, false], '5 shots without Super: unarmed');
      const s5 = LAMPS.lampStates(G, L, 0.1, true);
      t.equal([s5.arrowRamp, s5.arrowOrbit, s5.arrowReserve, s5.arrowLock, s5.arrowVapors], [1, 1, 1, 1, 1], '5 shots: all 5 routes contribute at full');

      // 2. 6-shot Valley: armed, other routes stay visible, flash rate <= 3 Hz, payout pays 1x pot once and clears
      hit(G, 'orbitTop');
      t.equal([G.mb.shots, RULES.valleyCollectArmed(G)], [6, true], '6 shots: valleyCollectArmed is true');
      for (const showName of [null, 'wizard']) {
        G.lampShow = showName ? { name: showName, until: G.t + 5 } : null;
        let ups = 0, prev = false;
        for (const tt of TIMES) {
          const st = LAMPS.lampStates(G, L, tt, false);
          for (const n of ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowLock']) t.expect(st[n] >= 0.12, `armed ${showName || 'plain'} t=${tt.toFixed(2)}: ${n} stays visible (${st[n]})`);
          const hi = st.arrowVapors > 0.5;
          if (!prev && hi) ups++;
          prev = hi;
        }
        t.expect(ups <= 13, `armed ${showName || 'plain'}: arrowVapors flash rate <= 3 Hz over 4 s (${ups} rises)`);
      }
      G.lampShow = null; G.ball.combo = 0; G.ball.lastMajor = { t: -10, side: '' };
      const pot1 = G.mb.total, scBefore1 = G.player.score;
      sink(G, 'vapors');
      t.equal(G.player.score - scBefore1, 5000 + pot1, '6-shot ordinary collect pays 1x pot + 5,000 scoop');
      t.equal([RULES.valleyCollectArmed(G), G.mb.total, G.mb.shots], [false, 0, 0], 'ordinary collect clears armed state and pot');
      // Repeat scoop entry right after does not pay pot again
      const scRepeat = G.player.score;
      sink(G, 'vapors');
      t.expect(G.player.score - scRepeat <= 5000 + RULES.WIZARD.shot * 8, 'repeat Vapors entry after payout feeds new pot instead of re-paying old pot');

      // 3. Early Super Collect through Bathhouse Row (< 6 shots before Row completes) -> armed immediately -> 2x payout once -> clears
      const S = mk(62);
      S.f.row = [1, 1, 1, 1, 1, 1, 1, 0];
      api.startValley(S); tick(S); holdAll(S); S.lampShow = null;
      hit(S, 'bhLamar', 'target');
      t.equal([S.mb.superCollect, RULES.valleyCollectArmed(S)], [true, true], 'early Row Super Collect arms valleyCollectArmed immediately');
      S.mb.shots = 2; t.equal(RULES.valleyCollectArmed(S), true, 'superCollect alone arms valleyCollectArmed even if shots < 6');
      S.ball.combo = 0; S.ball.lastMajor = { t: -10, side: '' };
      const pot2 = S.mb.total, scBefore2 = S.player.score;
      sink(S, 'vapors');
      t.equal(S.player.score - scBefore2, 5000 + pot2 * 2, 'Super Collect pays 2x pot + 5,000 scoop');
      t.equal([RULES.valleyCollectArmed(S), S.mb.superCollect, S.mb.total], [false, false, 0], 'Super Collect clears armed state and flag');

      // 4. Cooldown and expiry (timeout) clear valleyCollectArmed
      S.mb.shots = 6;
      t.equal(RULES.valleyCollectArmed(S), true, 're-armed at 6 shots');
      S.mb.cooldown = true;
      t.equal(RULES.valleyCollectArmed(S), false, 'cooldown clears valleyCollectArmed');
      S.mb.cooldown = false; S.mb.end = S.t - 1;
      tick(S);
      t.equal(RULES.valleyCollectArmed(S), false, 'timeout clears valleyCollectArmed');
    },
  },
  {
    name: 'W2-S5-02 live browser (3D & 2D, desktop & mobile, rim off/on, full/reduced): steady dark-backed scoop contour stays readable in grayscale across 4s blink/show phases, clears on payout/cooldown/expiry',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, callouts: false, motion: 'full', litRim: false });

      // Sample actual rendered grayscale & color pixels around the Vapors scoop ring on the active canvas
      const sampleScoopGray = async (is3d) => {
        const buf = await t.page.locator(is3d ? '#gl' : '#c2d').screenshot();
        const meta = await t.page.evaluate((use3d) => {
          const g = window.__game; g.step(0);
          const info = g.collectMarkInfo();
          const el = document.getElementById(use3d ? 'gl' : 'c2d');
          const r = el.getBoundingClientRect();
          return { info, w: r.width, h: r.height, dpr: window.devicePixelRatio || 1 };
        }, is3d);
        // Decode PNG in browser canvas to measure exact rendered grayscale luminance on the ring vs dark backing & baseline
        return t.page.evaluate(([b64, m]) => new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => {
            const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
            const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
            const d = ctx.getImageData(0, 0, c.width, c.height).data;
            const sx = c.width / m.w, sy = c.height / m.h;
            const grayAt = (px, py) => {
              const x = Math.max(0, Math.min(c.width - 1, Math.round(px * sx)));
              const y = Math.max(0, Math.min(c.height - 1, Math.round(py * sy)));
              const i = (y * c.width + x) * 4;
              return 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
            };
            const [cx, cy] = m.info.screen, r = m.info.rPx;
            // Sample front open arc of the scoop (16 angles around the full ring; take top-quartile bright pixels so hood occlusion on the back arc doesn't mask the open front arc)
            const ringVals = [], outerVals = [];
            for (let k = 0; k < 24; k++) {
              const a = (k / 24) * Math.PI * 2;
              ringVals.push(grayAt(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
              outerVals.push(grayAt(cx + Math.cos(a) * (r + 4), cy + Math.sin(a) * (r + 4)));
            }
            ringVals.sort((a, b) => b - a);
            const top6 = ringVals.slice(0, 6).reduce((s, v) => s + v, 0) / 6;
            const minOuter = Math.min(...outerVals);
            res({ info: m.info, top6Gray: +top6.toFixed(1), minOuterGray: +minOuter.toFixed(1) });
          };
          img.onerror = rej;
          img.src = 'data:image/png;base64,' + b64;
        }), [buf.toString('base64'), meta]);
      };

      for (const tier of ['3d', '2d']) {
        if (tier === '2d') { await t.game('applySettings', { tier: '2d' }); await t.waitFrames(4); }
        const is3d = (await t.state()).view === '3d';
        if (tier === '3d' && !is3d) { t.log('skipping 3d (view=' + (await t.state()).view + ')'); continue; }

        await t.game('applySettings', { motion: 'full', litRim: false });
        await t.game('newGame', { balls: 3, seed: 71 });
        await t.game('pause'); await t.game('step', 241);
        await t.game('act', 'multiball', 'valley'); await t.game('step', 2);
        // Hold all balls still so Valley stays alive across phases
        await t.page.evaluate(() => { const g = window.__game, p = g.getState().physics; g.setState({ physics: { ...p, balls: p.balls.map((b) => ({ ...b, vx: 0, vy: 0, held: { sw: -2, since: 0 } })) } }); g.step(1); });

        // 5 real orbit shots (unarmed): mark hidden
        for (let i = 0; i < 5; i++) { await t.game('act', 'switch', 'orbitTop'); await t.game('step', 1); }
        await t.game('act', 'clock', 10000); await t.game('step', 1); await t.waitFrames(2);
        const st5 = await t.state();
        const base5 = await sampleScoopGray(is3d);
        t.equal([st5.mb.shots, base5.info.armed, base5.info.visible], [5, false, false], `${tier} 5-shot: collect mark hidden`);

        // 6th real orbit shot (armed, litRim OFF): sample during active wizard show AND across 4 s blink phases (including 0.15 trough)
        await t.game('act', 'switch', 'orbitTop'); await t.game('step', 1);
        const showPhase = await sampleScoopGray(is3d);
        t.equal([showPhase.info.armed, showPhase.info.visible], [true, true], `${tier} 6-shot wizard-show (rim off): collect mark visible`);
        t.expect(showPhase.top6Gray >= 170 && showPhase.top6Gray > base5.top6Gray + 25, `${tier} 6-shot wizard-show grayscale ring bright (${showPhase.top6Gray} vs 5-shot ${base5.top6Gray})`);
        // Let the 0.7 s wizard show finish, then sample arrowVapors high & trough phases across 4 s
        await t.game('step', 120);
        const phases = [
          ['trough-0s', 10000],  // floor(10*6)=60 even -> arrowVapors trough (0.15)
          ['high-0.2s', 10200],  // floor(10.2*6)=61 odd -> arrowVapors high (1.0)
          ['trough-2s', 12000],  // +2s trough
          ['trough-3.8s', 13800], // +3.8s trough
        ];
        for (const [label, ms] of phases) {
          await t.game('act', 'clock', ms); await t.game('step', 1); await t.waitFrames(2);
          const s = await sampleScoopGray(is3d);
          t.equal([s.info.armed, s.info.visible], [true, true], `${tier} 6-shot ${label} (rim off): collect mark visible`);
          t.expect(s.top6Gray >= 170 && s.top6Gray > base5.top6Gray + 25, `${tier} 6-shot ${label} grayscale ring bright (${s.top6Gray} vs 5-shot ${base5.top6Gray})`);
        }

        // Reduced motion & litRim ON keep steady visible mark
        await t.game('applySettings', { motion: 'reduced', litRim: true });
        await t.game('act', 'clock', 14000); await t.game('step', 1); await t.waitFrames(2);
        const redRim = await sampleScoopGray(is3d);
        t.equal([redRim.info.armed, redRim.info.visible], [true, true], `${tier} reduced + rim ON: collect mark visible`);
        t.expect(redRim.top6Gray >= 170, `${tier} reduced + rim ON grayscale ring bright (${redRim.top6Gray})`);
        await t.game('applySettings', { motion: 'full', litRim: false });

        // Sink Vapors on 6-shot collect -> pays out and clears mark & shots
        await t.game('act', 'switch', 'vapors', 'hole');
        await t.game('step', 2); await t.waitFrames(2);
        const after6Pay = await t.state();
        const markAfter6 = await t.page.evaluate(() => window.__game.collectMarkInfo());
        t.equal([after6Pay.mb.shots, markAfter6.armed, markAfter6.visible], [0, false, false], `${tier} 6-shot payout clears shots and scoop collect mark`);

        // Early Super Collect via Row completion (0 shots before Row complete) -> armed -> Vapors scoop pays 2x pot once and clears mark
        await t.game('setState', { features: { row: [1, 1, 1, 1, 1, 1, 1, 0] }, ball: { combo: 0, lastMajor: { t: -10, side: '' } } });
        await t.game('step', 1);
        t.equal((await t.page.evaluate(() => window.__game.collectMarkInfo())).visible, false, `${tier} before Row complete: mark hidden`);
        await t.game('act', 'switch', 'bhLamar');
        await t.game('step', 2); await t.waitFrames(2);
        const supState = await t.state();
        const supMark = await sampleScoopGray(is3d);
        t.equal([supState.mb.superCollect, supMark.info.visible], [true, true], `${tier} early Row Super Collect arms steady mark`);
        t.expect(supMark.top6Gray >= 170, `${tier} early Super grayscale ring bright (${supMark.top6Gray})`);

        // Sink Vapors -> pays 2x pot + 5,000 once and clears mark
        const potBefore = supState.mb.total, scoreBefore = supState.player.score;
        await t.game('act', 'switch', 'vapors', 'hole');
        await t.game('step', 2); await t.waitFrames(2);
        const afterPay = await t.state();
        const payMark = await t.page.evaluate(() => window.__game.collectMarkInfo());
        t.equal(afterPay.player.score - scoreBefore, 5000 + potBefore * 2, `${tier} Vapors Super Collect pays 2x pot (${potBefore * 2}) + 5,000`);
        t.equal([payMark.armed, payMark.visible], [false, false], `${tier} Super Collect payout clears scoop collect mark`);

        // Re-arm with 6 real shots, then let Valley expire into cooldown (62s) -> clears mark
        for (let i = 0; i < 6; i++) { await t.game('act', 'switch', 'orbitTop'); await t.game('step', 1); }
        await t.page.evaluate(() => { const g = window.__game, p = g.getState().physics; g.setState({ physics: { ...p, balls: p.balls.map((b) => ({ ...b, vx: 0, vy: 0, held: { sw: -2, since: 0 } })) } }); g.step(1); });
        await t.waitFrames(2);
        t.equal((await t.page.evaluate(() => window.__game.collectMarkInfo())).visible, true, `${tier} re-armed before cooldown`);
        await t.game('step', 7600); await t.waitFrames(2);
        const cdState = await t.state();
        const cdMark = await t.page.evaluate(() => window.__game.collectMarkInfo());
        t.expect(!cdState.mb || cdState.mb.cooldown, `${tier} Valley reached cooldown/end`);
        t.equal([cdMark.armed, cdMark.visible], [false, false], `${tier} cooldown/expiry clears scoop collect mark`);
        t.log(`${tier}: 5-shot gray=${base5.top6Gray}, 6-shot show gray=${showPhase.top6Gray}, reduced+rim gray=${redRim.top6Gray}, super gray=${supMark.top6Gray}`);
        await t.game('act', 'clock', null);
      }
    },
  },
];
