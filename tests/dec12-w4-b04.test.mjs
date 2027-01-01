// Pipeline Dec 12 Wave 4, Batch W4-B04 (WF-2 discovery & sightlines):
// - W2-S5-04 (pin-s5-jp-choice): paired Orbit/Reserve Arlington jackpot relight cue in DMD, #modeline, #callout, and Help,
//   preserving ramp emphasis on relight, Reserve's Mystery award, ball save time, and stacked mode status.
// - W2-S5-05 (pin-s5-fact-recovery): ranked Scrapbook facts earned on the event and highlighted as new on the next Records
//   visit even when rapid hits or major awards preempt the bounded DMD queue (including Practice control & blocked storage).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, IDLE_ARROW, MYSTERY_PULSE } from '../src/js/sim/lamps.js';
import { FACTS, FACT_WHERE } from '../src/js/sim/facts.js';
import { DMD, textWidth, DW } from '../src/js/ui/dmd.js';
import { loadStats, saveStats, refreshNewer } from '../src/js/save.js';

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

  // ---------------------------------------------------------------------------------------------- W2-S5-05 (Node)
  {
    name: 'W2-S5-05 (pin-s5-fact-recovery) Node: DMD keeps bounded priority queue (Hale displaced on 3-house burst), save.js sanitizes factsNew while preserving v1/v2 saves, and all 51 facts/hints stay intact',
    node: true,
    async run(t) {
      // 1. Bounded priority queue behavior preserved: Superior active, Hale queued then displaced by Maurice, prio-3 award preempts
      const d = new DMD();
      d.push({ text: 'SUPERIOR', sub: FACTS.bhSuperior.text, ms: 1500, prio: 1 });
      d.frame(0, () => {}, false);
      d.push({ text: 'HALE', sub: FACTS.bhHale.text, ms: 1500, prio: 1 });
      d.frame(100, () => {}, false);
      t.equal([d.cur.text, d.queue.map((q) => q.text)], ['SUPERIOR', ['HALE']], 'Superior active and Hale queued');
      d.push({ text: 'MAURICE', sub: FACTS.bhMaurice.text, ms: 1500, prio: 1 });
      d.frame(200, () => {}, false);
      t.equal([d.cur.text, d.queue.map((q) => q.text)], ['SUPERIOR', ['MAURICE']], 'bounded prio<=1 queue replaces queued Hale with Maurice');
      d.push({ text: 'JACKPOT', sub: '75,000', ms: 1800, prio: 3, anim: 'jackpot' });
      d.frame(250, () => {}, false);
      t.equal(d.cur.text, 'JACKPOT', 'prio-3 major award preempts immediately');
      t.expect(d.queue.length <= 3, 'DMD queue stays bounded <= 3');

      // 2. All 51 sourced facts and hints intact (CD-WF6-16)
      t.equal(Object.keys(FACTS).length, 51, '51 sourced facts preserved');
      t.equal(Object.keys(FACT_WHERE).length, 51, '51 Scrapbook hints preserved');

      // 3. save.js factsNew sanitization, uniqueness, legacy v1 compatibility, and CD-WF0-01 v2 preservation
      const mem = {};
      globalThis.localStorage = {
        getItem: (k) => (k in mem ? mem[k] : null),
        setItem: (k, v) => { mem[k] = String(v); },
        removeItem: (k) => { delete mem[k]; },
      };
      try {
        refreshNewer();
        mem['hsg-pinball:stats'] = JSON.stringify({ v: 1, games: 3, facts: ['bhSuperior'] });
        let st = loadStats();
        t.equal([st.facts, st.factsNew], [['bhSuperior'], undefined], 'legacy v1 stats without factsNew loads cleanly without factsNew');

        mem['hsg-pinball:stats'] = JSON.stringify({
          v: 1, games: 3,
          facts: ['bhSuperior', 'bhHale', 'bhSuperior', 'bhMaurice'],
          factsNew: ['bhHale', 'bhHale', 'bhFordyce', 'bogus', 7, 'bhMaurice'],
        });
        st = loadStats();
        t.equal(st.facts, ['bhSuperior', 'bhHale', 'bhMaurice'], 'facts keys deduplicated');
        t.equal(st.factsNew, ['bhHale', 'bhMaurice'], 'factsNew deduplicated, sanitized, and restricted to discovered facts');
        saveStats(st);
        const rt = loadStats();
        t.equal([rt.facts, rt.factsNew], [['bhSuperior', 'bhHale', 'bhMaurice'], ['bhHale', 'bhMaurice']], 'factsNew round-trips cleanly');

        // CD-WF0-01: v2 save stays untouched
        const v2 = JSON.stringify({ v: 2, games: 99, facts: ['tower'] });
        mem['hsg-pinball:stats'] = v2;
        refreshNewer();
        saveStats({ ...rt, facts: ['bhSuperior'], factsNew: ['bhSuperior'] });
        t.equal(mem['hsg-pinball:stats'], v2, 'CD-WF0-01: v2 stats key untouched in localStorage');
      } finally {
        delete globalThis.localStorage;
        refreshNewer();
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- W2-S5-05 (Browser)
  {
    name: 'W2-S5-05 (pin-s5-fact-recovery) live browser: rapid Superior/Hale/Maurice hits preempted by major award stay individually findable & marked new on next Records visit (with Practice control & blocked storage)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced', textScale: 1 });

      const hitThreeAndPreempt = async () => {
        const trace = [];
        const recordDmd = async (label) => {
          const st = await t.state();
          trace.push({ label, cur: st.dmd.text, sub: st.dmd.sub, queue: st.dmd.queue });
        };
        await t.game('act', 'dmdClear');
        await t.game('step', 1);
        await t.game('act', 'switch', 'bhSuperior', 'target');
        await t.game('step', 2);
        await recordDmd('afterSuperior');
        await t.game('act', 'switch', 'bhHale', 'target');
        await t.game('step', 2);
        await recordDmd('afterHale');
        await t.game('act', 'switch', 'bhMaurice', 'target');
        await t.game('step', 2);
        await recordDmd('afterMaurice');
        // Preempt queue with prio-3 major award (Arlington Multiball) and verify re-hitting Superior adds no duplicate
        await t.game('act', 'multiball', 'arlington');
        await t.game('step', 2);
        await recordDmd('afterMajorAward');
        await t.game('act', 'switch', 'bhSuperior', 'target');
        await t.game('step', 2);
        return trace;
      };

      // --- Part 1: Practice control — zero Scrapbook or factsNew credit ---
      await t.game('newGame', { balls: 3, seed: 5, practice: true });
      await t.game('pause');
      await t.game('step', 40);
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 1e9 } });
      await hitThreeAndPreempt();
      const pracProg = await t.game('progress');
      t.equal(pracProg.stats.facts, [], 'Practice control records zero Scrapbook facts');
      t.equal(pracProg.stats.factsNew || [], [], 'Practice control records zero factsNew');

      // --- Part 2: Fresh ranked game — rapid 3-house burst + major-award preemption ---
      await t.game('newGame', { balls: 3, seed: 5, practice: false });
      await t.game('pause');
      await t.game('step', 40);
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 1e9 } });
      const trace = await hitThreeAndPreempt();

      // Confirm Hale was displaced/preempted on the DMD queue while gameplay stayed uninterrupted
      t.equal(trace[0].cur, 'SUPERIOR', 'Superior took the DMD first');
      t.equal(trace[1].queue, ['HALE'], 'Hale entered bounded queue behind Superior');
      t.equal([trace[2].cur, trace[2].queue], ['SUPERIOR', ['MAURICE']], 'Maurice displaced queued Hale before Hale reached display');
      t.equal(trace[3].cur, 'ARLINGTON MULTIBALL', 'major award preempted DMD cleanly');
      const liveSt = await t.state();
      t.equal([liveSt.scene, liveSt.screen], ['game', null], 'play stays completely uninterrupted (no forced reading)');

      // Confirm unique stored keys in localStorage
      const stored = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:stats') || '{}'));
      t.equal(stored.facts, ['bhSuperior', 'bhHale', 'bhMaurice'], 'stored stats.facts holds all 3 unique keys despite Hale preemption');
      t.equal(stored.factsNew, ['bhSuperior', 'bhHale', 'bhMaurice'], 'stored stats.factsNew holds all 3 newly earned keys');

      // Reload before opening Records -> newly earned facts still identified on next Records visit
      await t.reload();
      await t.waitIdle(30000);
      await t.page.click('#b-records');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'records', 'Records opened after reload');

      if (t.viewport === 'mobile') {
        t.equal(await t.page.locator('.rec-tabs [role=tab]').allTextContents(), ['Overview', 'Goals', 'Scrapbook'], 'mobile Records keeps exact tab labels');
        t.equal(await t.page.locator('#rt-c').evaluate((el) => el.classList.contains('has-new')), true, 'mobile Scrapbook tab indicates new discoveries before visit');
        await t.page.click('#rt-c');
        await t.waitFrames(2);
        t.equal(await t.page.locator('#rt-c').evaluate((el) => el.classList.contains('has-new')), false, 'mobile Scrapbook tab clears indicator once opened');
      }

      const readScrapbook = () => t.page.evaluate(() => {
        const desc = (document.getElementById('r-scrapbook-desc') || {}).textContent || '';
        const newNote = (document.getElementById('r-scrapbook-new') || {}).textContent || '';
        const rows = [...document.querySelectorAll('#r-scrapbook li')].map((li) => ({
          fact: li.dataset.fact || '',
          got: li.classList.contains('got'),
          isNew: li.classList.contains('new') && li.dataset.new === '1',
          text: li.textContent.trim(),
          after: getComputedStyle(li, '::after').content,
        }));
        return { desc, newNote, rows };
      });

      const sb1 = await readScrapbook();
      t.expect(/earned through ranked play/i.test(sb1.desc) && !/spotted on the display/i.test(sb1.desc),
        'Scrapbook copy describes discoveries as earned through ranked play: ' + sb1.desc);
      t.expect(/3 new discoveries since your last visit/i.test(sb1.newNote), 'Scrapbook shows 3 new discoveries note: ' + sb1.newNote);
      const newRows = sb1.rows.filter((r) => r.isNew);
      t.equal(newRows.map((r) => r.fact), ['bhSuperior', 'bhHale', 'bhMaurice'], 'all 3 facts (including preempted Hale) marked new on next Records visit');
      for (const key of ['bhSuperior', 'bhHale', 'bhMaurice']) {
        const row = sb1.rows.find((r) => r.fact === key);
        t.expect(!!row && row.got && row.isNew && row.text === FACTS[key].text && /NEW/.test(row.after),
          `${key} row shows exact text + NEW badge: ${JSON.stringify(row)}`);
      }
      const contrast = await t.contrastReport({ selector: '#screens' });
      t.equal(contrast.fails.length, 0, 'Scrapbook with new-fact highlights passes WCAG contrast: ' + JSON.stringify(contrast.fails.slice(0, 3)));
      await t.checkLayout({ allowScrollY: true });
      await t.page.locator('#rp-c h3').scrollIntoViewIfNeeded();
      await t.waitFrames(2);
      await saveShot(t, 'w2-s5-05-scrapbook-top');
      await t.page.locator('#r-scrapbook li[data-fact="bhSuperior"]').scrollIntoViewIfNeeded();
      await t.waitFrames(2);
      await saveShot(t, 'w2-s5-05-scrapbook-new');

      // Guarded 320px @ 130% text layout check on mobile Scrapbook with new-fact rows
      if (t.viewport === 'mobile') {
        const origVp = t.page.viewportSize();
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.game('applySettings', { textScale: 1.3 });
        await t.waitFrames(3);
        const sb320 = await readScrapbook();
        t.equal(sb320.rows.filter((r) => r.isNew).map((r) => r.fact), ['bhSuperior', 'bhHale', 'bhMaurice'], 'new markers survive 320px/130% resize within same Records visit');
        await t.checkLayout({ allowScrollY: true });
        await t.game('applySettings', { textScale: 1 });
        await t.page.setViewportSize(origVp);
      }

      // Close & reopen Records -> facts stay discovered, new markers clear
      await t.page.click('#b-back');
      await t.waitFrames(2);
      const storedAfter = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:stats') || '{}'));
      t.equal(storedAfter.facts, ['bhSuperior', 'bhHale', 'bhMaurice'], 'discovered facts remain persisted');
      t.equal(storedAfter.factsNew, undefined, 'factsNew cleared from storage after Scrapbook visit');

      await t.page.click('#b-records');
      await t.waitFrames(2);
      if (t.viewport === 'mobile') {
        t.equal(await t.page.locator('#rt-c').evaluate((el) => el.classList.contains('has-new')), false, 'no new dot on subsequent Records visit');
        await t.page.click('#rt-c');
        await t.waitFrames(2);
      }
      const sb2 = await readScrapbook();
      t.equal([sb2.newNote, sb2.rows.filter((r) => r.isNew).length], ['', 0], 'subsequent Records visit clears new markers');
      t.equal(sb2.rows.filter((r) => r.got).map((r) => r.fact), ['bhSuperior', 'bhHale', 'bhMaurice'], 'all 3 facts remain individually findable on subsequent visit');

      // --- Part 3: Blocked-storage session ---
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced', textScale: 1 });
      await t.page.evaluate(() => {
        const err = () => { throw new DOMException('blocked', 'SecurityError'); };
        Storage.prototype.setItem = err;
        Storage.prototype.getItem = err;
      });
      await t.game('newGame', { balls: 3, seed: 7, practice: false });
      await t.game('pause');
      await t.game('step', 40);
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 1e9 } });
      await hitThreeAndPreempt();
      const blkProg = await t.game('progress');
      t.equal(blkProg.stats.facts, ['bhSuperior', 'bhHale', 'bhMaurice'], 'blocked-storage session keeps all 3 unique facts in memory');
      t.equal(blkProg.stats.factsNew, ['bhSuperior', 'bhHale', 'bhMaurice'], 'blocked-storage session keeps all 3 factsNew in memory');
      if (await t.page.locator('#save-notice').isVisible()) {
        await t.page.click('#save-notice-close');
        await t.waitFrames(1);
      }

      await t.game('scene', 'records');
      await t.waitFrames(2);
      if (t.viewport === 'mobile') { await t.page.click('#rt-c'); await t.waitFrames(2); }
      const sbBlk1 = await readScrapbook();
      t.equal(sbBlk1.rows.filter((r) => r.isNew).map((r) => r.fact), ['bhSuperior', 'bhHale', 'bhMaurice'], 'blocked-storage Records highlights all 3 newly earned facts');
      await t.page.click('#b-back');
      await t.waitFrames(2);
      await t.page.click('#b-records');
      await t.waitFrames(2);
      if (t.viewport === 'mobile') { await t.page.click('#rt-c'); await t.waitFrames(2); }
      const sbBlk2 = await readScrapbook();
      t.equal([sbBlk2.rows.filter((r) => r.got).map((r) => r.fact), sbBlk2.rows.filter((r) => r.isNew).length],
        [['bhSuperior', 'bhHale', 'bhMaurice'], 0], 'blocked-storage second visit keeps all 3 discovered and clears new markers');
    },
  },
];
