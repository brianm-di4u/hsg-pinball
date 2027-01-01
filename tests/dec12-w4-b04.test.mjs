// Pipeline Dec 12 Wave 4, Batch W4-B04 (WF-2 discovery & sightlines):
// - W2-S5-04 (pin-s5-jp-choice): paired Orbit/Reserve Arlington jackpot relight cue in DMD, #modeline, #callout, and Help,
//   preserving ramp emphasis on relight, Reserve's Mystery award, ball save time, and stacked mode status.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, IDLE_ARROW, MYSTERY_PULSE } from '../src/js/sim/lamps.js';
import { textWidth, DW } from '../src/js/ui/dmd.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const LAMPS = buildLamps();
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));
const SHOTS = process.env.W4_B04_SHOTS || '';

const saveShot = async (t, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await t.page.screenshot({ path: path.join(SHOTS, `${name}-${t.viewport}.png`) });
};

const clearSave = async (t) => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
};

const fire = (G, name, type = 'hit') => {
  const b = G.w.balls.find((q) => !q.held) || G.w.balls[0];
  G.w.events.push({ t: type, sw: T.sw[name], speed: 1000, dir: 1, ball: b ? b.id : 1, x: 242 });
  tick(G);
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W2-S5-04 (Node)
  {
    name: 'W2-S5-04 (pin-s5-jp-choice) Node: Arlington relight rules, lamp priorities, Mystery benefit, DMD fit, and Help copy cover both Orbit and Reserve',
    node: true,
    async run(t) {
      // 1. Source contract & DMD width check (<= 128 px / 21 chars)
      const mainSrc = fs.readFileSync(path.join(GAME, 'src', 'js', 'main.js'), 'utf8');
      const screensSrc = fs.readFileSync(path.join(GAME, 'src', 'js', 'ui', 'screens.js'), 'utf8');
      t.expect(textWidth('JP VIA ORBIT/RESERVE') <= DW, 'JP VIA ORBIT/RESERVE fits 128 px DMD: ' + textWidth('JP VIA ORBIT/RESERVE'));
      t.expect(textWidth('RAMP JP LIT') <= DW, 'RAMP JP LIT fits 128 px DMD: ' + textWidth('RAMP JP LIT'));
      t.expect(/JP VIA ORBIT\/RESERVE/.test(mainSrc), 'mbStatus names paired JP VIA ORBIT/RESERVE');
      t.expect(/JP via Orbit\/Reserve/.test(mainSrc), 'mbWords names paired JP via Orbit/Reserve');
      t.expect(!/ORBIT LIGHTS JP|Orbit lights JP/.test(mainSrc), 'single-route Orbit-only relight strings removed from main.js');
      const arlHelp = screensSrc.match(/<li><b>The Arlington:<\/b>[\s\S]*?<\/li>/);
      t.expect(!!arlHelp && /Central Avenue orbit/i.test(arlHelp[0]) && /Reserve Street/i.test(arlHelp[0]) && /relight/i.test(arlHelp[0]),
        'Help Arlington entry names both Central Avenue orbit and Reserve Street as jackpot relights');

      // 2. Deterministic rules + lamp cycle: Arlington standalone AND stacked with Tower Climb
      for (const stacked of [false, true]) {
        const tag = stacked ? 'stacked(Tower+Arlington)' : 'standalone(Arlington)';
        const G = createGame(T, { seed: stacked ? 12 : 11 });
        newGame(G, { balls: 3, difficulty: 'standard' });
        for (let i = 0; i < 40; i++) tick(G);
        G.ball.inLane = false; G.ball.launched = true; G.ball.saveUntil = 1e9;
        if (G.w.balls[0]) G.w.balls[0].held = { sw: -2, since: G.t };
        if (stacked) {
          api.startMode(G, MODE.tower);
          for (let i = 0; i < 300; i++) tick(G);
        }
        api.startArlington(G);
        G.f.mysteryLit = false;
        G.ball.saveUntil = G.t + 14;
        const saveBefore = G.ball.saveUntil;
        G.cues.length = 0;

        // Initial: jackpot lit -> ramp emphasized
        let L = lampStates(G, LAMPS, 0.25, false);
        t.equal(G.mb.jackpotLit, true, `${tag}: starts with jackpotLit=true`);
        t.equal(L.arrowRamp, 1, `${tag}: arrowRamp emphasized on start`);
        t.equal([L.arrowOrbit, L.arrowReserve], [IDLE_ARROW, IDLE_ARROW], `${tag}: orbit & reserve idle while JP lit`);

        // Collect 1st ramp jackpot -> jackpotLit=false, BOTH orbit & reserve arrows light, stacked mode advances, save preserved
        const jp1Val = G.mb.jackpot;
        fire(G, 'rampMade');
        t.equal([G.mb.jackpotLit, G.f.jackpots, G.mb.jackpot], [false, 1, jp1Val + 25000], `${tag}: 1st ramp jackpot collected and value stepped`);
        t.equal(G.ball.saveUntil, saveBefore, `${tag}: save timer preserved on 1st jackpot`);
        if (stacked) t.equal([G.mode.id, G.mode.progress], ['tower', 1], `${tag}: stacked Tower advances to 1/3`);
        L = lampStates(G, LAMPS, 0.2, false);
        t.equal([L.arrowOrbit, L.arrowReserve], [1, 1], `${tag}: BOTH arrowOrbit and arrowReserve light for relight`);
        if (!stacked) t.expect(L.arrowRamp < L.arrowOrbit, `${tag}: ramp steps below relight arrows when unlit`);
        const Lred = lampStates(G, LAMPS, 0, true);
        t.equal([Lred.arrowOrbit, Lred.arrowReserve], [1, 1], `${tag}: reduced motion holds both relight arrows steady`);

        // Relight via Reserve -> jackpotLit=true, Reserve still earns Mystery, ramp regains emphasis, save & mode intact
        G.cues.length = 0;
        fire(G, 'reserve');
        t.equal([G.mb.jackpotLit, G.f.mysteryLit], [true, true], `${tag}: Reserve relights JP AND preserves separate Mystery award`);
        t.expect(G.cues.some((c) => c.k === 'dmd' && c.text === 'JACKPOT IS LIT' && c.sub === 'SHOOT THE RAMP'), `${tag}: Reserve emits JACKPOT IS LIT / SHOOT THE RAMP`);
        t.expect(G.cues.some((c) => c.k === 'sound' && c.name === 'jpLit'), `${tag}: Reserve emits jpLit sound`);
        t.equal(G.ball.saveUntil, saveBefore, `${tag}: save timer preserved on Reserve relight`);
        if (stacked) t.equal([G.mode.id, G.mode.progress], ['tower', 1], `${tag}: stacked Tower stays intact on Reserve relight`);
        L = lampStates(G, LAMPS, 0.25, false);
        t.equal([L.arrowRamp, L.arrowOrbit, L.arrowReserve], [1, IDLE_ARROW, IDLE_ARROW], `${tag}: Reserve relight returns emphasis to ramp`);
        t.expect(L.arrowVapors >= MYSTERY_PULSE.lo - 0.01, `${tag}: Reserve Mystery pulses arrowVapors (${L.arrowVapors})`);

        // Collect 2nd ramp jackpot -> jackpotLit=false, stacked Tower advances to 2/3
        fire(G, 'rampMade');
        t.equal([G.mb.jackpotLit, G.f.jackpots], [false, 2], `${tag}: 2nd ramp jackpot collected`);
        if (stacked) t.equal([G.mode.id, G.mode.progress], ['tower', 2], `${tag}: stacked Tower advances to 2/3`);

        // Relight via Orbit -> jackpotLit=true, ramp regains emphasis
        G.cues.length = 0;
        fire(G, 'orbitTop');
        t.equal(G.mb.jackpotLit, true, `${tag}: Orbit relights JP`);
        t.expect(G.cues.some((c) => c.k === 'dmd' && c.text === 'JACKPOT IS LIT' && c.sub === 'SHOOT THE RAMP'), `${tag}: Orbit emits JACKPOT IS LIT / SHOOT THE RAMP`);
        t.equal(G.ball.saveUntil, saveBefore, `${tag}: save timer preserved on Orbit relight`);
        if (stacked) t.equal([G.mode.id, G.mode.progress], ['tower', 2], `${tag}: stacked Tower stays intact on Orbit relight`);
        L = lampStates(G, LAMPS, 0.25, false);
        t.equal([L.arrowRamp, L.arrowOrbit, L.arrowReserve], [1, IDLE_ARROW, IDLE_ARROW], `${tag}: Orbit relight returns emphasis to ramp`);
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- W2-S5-04 (Browser)
  {
    name: 'W2-S5-04 (pin-s5-jp-choice) live browser: Arlington standalone and stacked with Tower Climb cycle Orbit/Reserve relight across DMD, #modeline, #callout, lamps, and Help on desktop & mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true, callouts: true, motion: 'full', textScale: 1 });

      const fresh = async (seed) => {
        await t.game('newGame', { balls: 3, seed });
        await t.game('pause');
        await t.game('act', 'clock', 10000);
        await t.game('step', 40);
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 1e9 } });
        await t.game('act', 'dmdClear');
        await t.game('step', 2);
      };

      const snap = () => t.page.evaluate(() => {
        const st = window.__game.getState();
        const ml = document.getElementById('modeline');
        return {
          dmdText: st.dmd.text,
          dmdSub: st.dmd.sub,
          dmdLine: st.dmd.line,
          modeline: ml.textContent,
          mlOver: ml.scrollWidth - ml.clientWidth,
          coT: document.getElementById('co-t').textContent,
          coS: document.getElementById('co-s').textContent,
          coM: document.getElementById('co-m').textContent,
          mysteryLit: st.features.mysteryLit,
          jackpots: st.features.jackpots,
          jackpotLit: st.mb ? st.mb.jackpotLit : null,
          mode: st.mode ? { id: st.mode.id, progress: st.mode.progress, need: st.mode.need } : null,
          saveUntil: st.ball.saveUntil,
          t: st.t,
          lamps: {
            ramp: st.lamps.arrowRamp,
            orbit: st.lamps.arrowOrbit,
            reserve: st.lamps.arrowReserve,
            vapors: st.lamps.arrowVapors,
          },
        };
      });

      // --- Part 1: Arlington standalone (with ball save) ---
      await fresh(41);
      await t.game('setState', { player: { score: 92000 }, features: { mysteryLit: false } });
      await t.game('act', 'multiball', 'arlington');
      await t.page.evaluate(() => { const g = window.__game; g.setState({ ball: { saveUntil: g.getState().t + 14 } }); });
      await t.game('act', 'clock', 10250);
      await t.game('step', 2);
      let s = await snap();
      t.equal(s.dmdLine, 'RAMP JP LIT', 'standalone start: DMD shows RAMP JP LIT');
      t.expect(/Arlington(?: Multiball)? · Ramp JP lit/.test(s.modeline) && /SAVE \d+s/.test(s.modeline), 'standalone start: #modeline shows Ramp JP lit + SAVE: ' + s.modeline);

      // Take ramp jackpot -> paired Orbit/Reserve relight cue
      await t.game('setState', { ball: { combo: 0, lastMajor: { t: -10, side: '' } } });
      await t.game('act', 'switch', 'rampMade');
      await t.game('act', 'clock', 10200);
      await t.game('step', 2);
      s = await snap();
      t.equal(s.dmdLine, 'JP VIA ORBIT/RESERVE', 'after 1st jackpot: DMD shows JP VIA ORBIT/RESERVE');
      t.expect(/Arlington(?: Multiball)? · JP via Orbit\/Reserve/.test(s.modeline) && /SAVE \d+s/.test(s.modeline), 'after 1st jackpot: #modeline shows paired JP via Orbit/Reserve + SAVE: ' + s.modeline);
      t.expect(s.mlOver <= 1, 'after 1st jackpot: #modeline does not clip (ov=' + s.mlOver + ')');
      if (t.viewport === 'desktop') t.expect(/JP via Orbit\/Reserve/.test(s.coM), 'desktop #co-m mirrors JP via Orbit/Reserve: ' + s.coM);
      t.expect(s.lamps.orbit > 0.5 && s.lamps.reserve > 0.5, 'both orbit & reserve arrows light together: ' + JSON.stringify(s.lamps));
      await saveShot(t, 'w2-s5-04-relight-standalone');

      // Relight via Reserve -> restores ramp cue AND earns Mystery
      await t.game('setState', { ball: { combo: 0, lastMajor: { t: -10, side: '' } } });
      await t.game('act', 'switch', 'reserve');
      await t.game('act', 'clock', 12400);
      await t.game('step', 2);
      s = await snap();
      t.equal([s.jackpotLit, s.mysteryLit], [true, true], 'Reserve relights JP and earns Mystery');
      t.equal(s.dmdLine, 'RAMP JP LIT', 'Reserve relight restores DMD RAMP JP LIT');
      t.expect(/Arlington(?: Multiball)? · Ramp JP lit/.test(s.modeline) && /SAVE \d+s/.test(s.modeline), 'Reserve relight restores Ramp JP lit + SAVE on #modeline: ' + s.modeline);
      t.expect(s.lamps.ramp > 0.5 && s.lamps.orbit < 0.2 && s.lamps.reserve < 0.2 && s.lamps.vapors >= 0.34, 'Reserve relight restores ramp emphasis and pulses Mystery at Vapors: ' + JSON.stringify(s.lamps));

      // Take 2nd ramp jackpot -> relight via Orbit -> restores ramp cue
      await t.game('setState', { ball: { combo: 0, lastMajor: { t: -10, side: '' } } });
      await t.game('act', 'switch', 'rampMade');
      await t.game('act', 'clock', 12600);
      await t.game('step', 2);
      s = await snap();
      t.equal([s.jackpotLit, s.jackpots, s.dmdLine], [false, 2, 'JP VIA ORBIT/RESERVE'], '2nd ramp jackpot returns to JP VIA ORBIT/RESERVE');

      await t.game('setState', { ball: { combo: 0, lastMajor: { t: -10, side: '' } } });
      await t.game('act', 'switch', 'orbitTop');
      await t.game('act', 'clock', 14800);
      await t.game('step', 2);
      s = await snap();
      t.equal([s.jackpotLit, s.dmdLine], [true, 'RAMP JP LIT'], 'Orbit relight restores RAMP JP LIT');
      t.expect(/Arlington(?: Multiball)? · Ramp JP lit/.test(s.modeline), 'Orbit relight restores Ramp JP lit on #modeline: ' + s.modeline);

      // --- Part 2: Stacked Tower Climb + Arlington Multiball (full status alternation cycle + ball save) ---
      await fresh(42);
      await t.game('act', 'mode', 3); // Tower Climb
      await t.game('step', 300);
      await t.game('setState', { features: { mysteryLit: false } });
      await t.game('act', 'multiball', 'arlington');
      await t.page.evaluate(() => { const g = window.__game; g.setState({ ball: { saveUntil: g.getState().t + 14 } }); });
      await t.game('act', 'dmdClear');
      await t.game('act', 'switch', 'rampMade'); // 1st jackpot + Tower 1/3
      await t.game('step', 2);
      await t.game('act', 'dmdClear');

      // Sample both halves of BOTH_SECS = 2 s status cycle: even 2s bucket -> mode, odd 2s bucket -> mb
      await t.game('act', 'clock', 20000);
      await t.game('step', 1);
      const sMode = await snap();
      await t.game('act', 'clock', 22000);
      await t.game('step', 1);
      const sMb = await snap();
      t.equal(sMb.dmdText, null, 'stacked base screen active on DMD (no callout blocking)');
      t.expect(/^TOWER \d+s · 1\/3$/.test(sMode.dmdLine), 'stacked cycle even bucket shows Tower 1/3: ' + sMode.dmdLine);
      t.equal(sMb.dmdLine, 'JP VIA ORBIT/RESERVE', 'stacked cycle odd bucket shows JP VIA ORBIT/RESERVE');
      if (t.viewport === 'desktop') {
        t.expect(/Tower · 1\/3 · \d+s · Arlington · JP via Orbit\/Reserve · SAVE \d+s/.test(sMb.modeline), 'desktop stacked #modeline carries Tower, JP via Orbit/Reserve, and SAVE: ' + sMb.modeline);
      } else {
        t.expect(/SAVE \d+s · Tower · 1\/3 · \d+s · Arlington/.test(sMb.modeline), 'mobile portrait stacked #modeline keeps SAVE, Tower 1/3, and Arlington unclipped: ' + sMb.modeline);
        t.expect(sMb.mlOver <= 1, 'mobile portrait stacked #modeline unclipped (ov=' + sMb.mlOver + ')');
      }
      await saveShot(t, 'w2-s5-04-relight-stacked');

      // Relight via Reserve while stacked -> Mystery earned, Ramp JP restored, Tower 1/3 and SAVE preserved
      await t.game('setState', { ball: { combo: 0, lastMajor: { t: -10, side: '' } } });
      await t.game('act', 'switch', 'reserve');
      await t.game('act', 'dmdClear');
      await t.game('act', 'clock', 22200);
      await t.game('step', 1);
      const sRes = await snap();
      t.equal([sRes.jackpotLit, sRes.mysteryLit, sRes.dmdLine, sRes.mode && sRes.mode.progress], [true, true, 'RAMP JP LIT', 1], 'stacked Reserve relights Ramp JP, earns Mystery, keeps Tower 1/3');
      if (t.viewport === 'desktop') t.expect(/Tower · 1\/3 · \d+s · Arlington · Ramp JP lit · SAVE \d+s/.test(sRes.modeline), 'desktop stacked #modeline returns to Ramp JP lit + SAVE: ' + sRes.modeline);

      // Collect 2nd jackpot while stacked -> Tower 2/3, then relight via Orbit -> Ramp JP restored, Tower 2/3 preserved
      await t.game('setState', { ball: { combo: 0, lastMajor: { t: -10, side: '' } } });
      await t.game('act', 'switch', 'rampMade');
      await t.game('act', 'dmdClear');
      await t.game('act', 'clock', 22400);
      await t.game('step', 1);
      const sJp2 = await snap();
      t.equal([sJp2.jackpotLit, sJp2.dmdLine, sJp2.mode && sJp2.mode.progress], [false, 'JP VIA ORBIT/RESERVE', 2], 'stacked 2nd ramp jackpot sets JP VIA ORBIT/RESERVE and Tower 2/3');

      await t.game('setState', { ball: { combo: 0, lastMajor: { t: -10, side: '' } } });
      await t.game('act', 'switch', 'orbitTop');
      await t.game('act', 'dmdClear');
      await t.game('act', 'clock', 22600);
      await t.game('step', 1);
      const sOrb = await snap();
      t.equal([sOrb.jackpotLit, sOrb.dmdLine, sOrb.mode && sOrb.mode.progress], [true, 'RAMP JP LIT', 2], 'stacked Orbit relights RAMP JP LIT and preserves Tower 2/3');

      // --- Part 3: Narrow portrait (320x568 @ 130%) & phone landscape (844x390) fit check ---
      if (t.viewport === 'mobile') {
        const origVp = t.page.viewportSize();
        await fresh(43);
        await t.game('act', 'multiball', 'arlington');
        await t.page.evaluate(() => { const g = window.__game; g.setState({ ball: { saveUntil: g.getState().t + 14 } }); });
        await t.game('act', 'switch', 'rampMade');
        await t.game('act', 'dmdClear');
        for (const [w, h, ts] of [[320, 568, 1], [320, 568, 1.3], [844, 390, 1]]) {
          await t.page.setViewportSize({ width: w, height: h });
          await t.game('applySettings', { textScale: ts });
          await t.waitFrames(3);
          await t.game('step', 1);
          const m = await snap();
          t.expect(/Arlington(?: Multiball)? · JP via Orbit\/Reserve/.test(m.modeline) && /SAVE \d+s/.test(m.modeline), `${w}x${h}@${Math.round(ts * 100)}%: shows JP via Orbit/Reserve + SAVE: ${m.modeline}`);
          t.expect(m.mlOver <= 1, `${w}x${h}@${Math.round(ts * 100)}%: #modeline fits without clipping (ov=${m.mlOver})`);
        }
        await t.game('applySettings', { textScale: 1 });
        await t.page.setViewportSize(origVp);
      }

      // --- Part 4: Help screen Arlington explanation names both routes ---
      await t.game('act', 'clock', null);
      await t.game('scene', 'help');
      await t.page.waitForSelector('.hp-b-table', { state: 'attached' });
      if (t.viewport === 'mobile') { await t.page.click('#ht-b'); await t.waitFrames(2); }
      const arlText = await t.page.evaluate(() => {
        const li = [...document.querySelectorAll('.hp-b-table li')].find((n) => n.textContent.startsWith('The Arlington:'));
        return li ? li.textContent : '';
      });
      t.expect(/Central Avenue orbit/i.test(arlText) && /Reserve Street/i.test(arlText) && /relight/i.test(arlText),
        'Help Arlington entry explains both Orbit and Reserve relight routes: ' + arlText);
      await t.checkLayout({ allowScrollY: true });
    },
  },
];
