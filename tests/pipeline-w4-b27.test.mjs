// Pipeline wave 4, batch W4-B27: W1-S1-13 (actionable Hot Springs cues on idle DMD statusLine until a personal score is set + 6-mode music/ambience verification)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScores, addScore, hasPersonalScore, saveStats, loadStats, refreshNewer } from '../src/js/save.js';
import { MODES } from '../src/js/sim/rules.js';
import { MODE_SCORES, AMBIENCE_FOR, SCENES, MUSIC_LEVEL } from '../src/js/ui/music.js';
import { textWidth, DW } from '../src/js/ui/dmd.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w4-b27', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

export const tests = [
  {
    name: 'W1-S1-13 hasPersonalScore distinguishes seeded defaults from personal scores (including legacy & v>1 saves), all Hot Springs DMD cues fit <= 126 px, and all 6 modes have distinct scores & ambience beds',
    node: true,
    async run(t) {
      const mem = {};
      globalThis.localStorage = {
        getItem: (k) => (k in mem ? mem[k] : null),
        setItem: (k, v) => { mem[k] = String(v); },
        removeItem: (k) => { delete mem[k]; },
      };
      try {
        refreshNewer();
        // 1. Fresh profile: loadScores returns 10 seeded rows, but hasPersonalScore is false
        t.equal(loadScores(3, 'standard').length, 10, 'fresh profile has 10 seeded rows');
        t.equal(hasPersonalScore(), false, 'fresh profile has no personal score');

        // Empty/damaged scores table and 0-score stats still count as no personal score
        mem['hsg-pinball:scores'] = JSON.stringify({ v: 1, table: [] });
        saveStats({ ...loadStats(), games: 1, best: { easy: 0, standard: 0, expert: 0 } });
        t.equal(hasPersonalScore(), false, 'zero-score game with empty scores table is not a personal score');

        // 2. Finishing a ranked game with a non-zero personal best (even below Top-10) sets hasPersonalScore
        saveStats({ ...loadStats(), games: 1, best: { easy: 0, standard: 42000, expert: 0 } });
        t.equal(hasPersonalScore(), true, 'non-zero personal best in stats marks hasPersonalScore true');

        // 3. Clearing stats and saving a 3-ball or 5-ball High Score row marks hasPersonalScore true
        delete mem['hsg-pinball:stats'];
        delete mem['hsg-pinball:scores'];
        t.equal(hasPersonalScore(), false, 'cleared storage returns false');
        addScore('HSG', 300000, 'standard', 3);
        t.equal(hasPersonalScore(), true, '3-ball saved score marks hasPersonalScore true');
        delete mem['hsg-pinball:scores'];
        addScore('FVE', 500000, 'easy', 5);
        t.equal(hasPersonalScore(), true, '5-ball saved score marks hasPersonalScore true');

        // 4. Legacy v1 scores save without stats or difficulty field still counts as personal score
        delete mem['hsg-pinball:scores5'];
        mem['hsg-pinball:scores'] = JSON.stringify({ v: 1, table: [{ initials: 'OLD', score: 180000, date: '2026-10-01' }] });
        t.equal(hasPersonalScore(), true, 'legacy v1 scores save counts as personal score');

        // 5. Newer-version save (v > 1, CD-WF0-01) is untouched and starts with hasPersonalScore false
        delete mem['hsg-pinball:scores'];
        const newerRaw = JSON.stringify({ v: 2, table: [{ initials: 'FUT', score: 9999999 }] });
        mem['hsg-pinball:scores'] = newerRaw;
        refreshNewer();
        t.equal(hasPersonalScore(), false, 'v>1 save does not unlock seeded TO BEAT before a visit score');
        t.equal(mem['hsg-pinball:scores'], newerRaw, 'v>1 save left untouched in storage (CD-WF0-01)');

        // 6. Every Hot Springs statusLine cue fits inside the 128-dot DMD without clipping (<= DW - 2)
        const cues = [
          'VALLEY AT THE VAPORS', 'GRAND SOAK AT VAPORS', 'EXTRA BALL AT VAPORS',
          'LOCK 1 AT ARLINGTON', 'LOCK 2 AT ARLINGTON', 'LOCK 3 AT ARLINGTON',
          '1 RAMP TO LOCK', '2 RAMPS TO LOCK',
          '1 BATH TO GRAND SOAK', '2 BATHS TO GRAND SOAK',
          ...MODES.map((m) => 'SHOOT VAPORS: ' + m.short),
        ];
        for (const s of cues) {
          t.expect(textWidth(s) <= DW - 2, `DMD cue "${s}" fits (${textWidth(s)} <= ${DW - 2})`);
        }

        // 7. All 6 modes have distinct data-only MODE_SCORES and dedicated ambience scenes (CD-WF4-04)
        const ids = MODES.map((m) => m.id);
        t.equal(MUSIC_LEVEL, 0.4, 'approved quiet MUSIC_LEVEL = 0.4 preserved (CD-WF4-04)');
        const sigs = new Set();
        for (const id of ids) {
          const sc = MODE_SCORES[id];
          t.expect(!!sc, `MODE_SCORES.${id} exists`);
          sigs.add(`${sc.bpm}:${sc.key}:${sc.lead.inst}:${(sc.scale || []).join(',')}`);
          const amb = AMBIENCE_FOR['mode:' + id];
          t.equal(amb, id, `mode:${id} routes to dedicated ambience scene "${id}"`);
          t.expect(!!SCENES[amb], `SCENES.${amb} exists`);
        }
        t.equal(sigs.size, 6, 'all 6 modes have distinct tempo/key/lead/scale signatures');
      } finally {
        delete globalThis.localStorage;
        refreshNewer();
      }
    },
  },
  {
    name: 'W1-S1-13 idle DMD statusLine shows actionable Hot Springs cues until the player sets a personal score, then switches to TO BEAT / NEW BEST (including cross-tab sync)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.waitIdle(30000);

      // 1. Fresh profile in ranked open play: alternates BALL 1 with actionable Hot Springs cues, never seeded TO BEAT
      await t.game('applySettings', { practice: false });
      await t.game('newGame', { balls: 3, seed: 5, difficulty: 'standard' });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, launched: true }, player: { score: 1000 } });
      await t.game('act', 'dmdClear');
      const line = async (ms) => { await t.game('act', 'clock', ms); await t.waitFrames(2); return (await t.state()).dmd.line; };

      t.equal(await line(1000), 'BALL 1', 'slot 0 (0-3 s) shows BALL 1');
      const cue0 = await line(4000);
      t.equal(cue0, 'SHOOT VAPORS: SOAK', 'slot 1 (3-6 s) shows next Vapors mode instead of seeded TO BEAT: ' + cue0);
      t.expect(!/TO BEAT/.test(cue0), 'no seeded TO BEAT before a personal score');
      await shot(t, 'w1-s1-13-cue-soak');
      await t.checkLayout();

      // Slot 2 (9-12 s): Lock 1 is lit at game start (OQ-WF7-W2-01) -> LOCK 1 AT ARLINGTON
      t.equal(await line(10000), 'LOCK 1 AT ARLINGTON', 'second odd slot surfaces lit Arlington lock');

      // When no lock is lit and locks < 3, surfaces ramps needed to light next lock
      await t.game('setState', { features: { locks: 1, locksLit: 0, lockRamps: 0, nextMode: 2 } });
      t.equal(await line(4000), 'SHOOT VAPORS: RAID', 'tracks rotating nextMode on ladder');
      t.equal(await line(10000), '1 RAMP TO LOCK', 'surfaces ramps needed to light next lock');

      // When <= 2 bathhouses remain, rotates Bathhouse Row cue too
      await t.game('setState', { features: { row: [1, 1, 1, 1, 1, 1, 0, 0] } });
      t.equal(await line(16000), '2 BATHS TO GRAND SOAK', 'surfaces 2 remaining bathhouses for Grand Soak');

      // Lit Vapors major awards take top priority over ordinary mode/lock rotation
      await t.game('setState', { features: { ebLit: true, grandSoakLit: false, wizardLit: false } });
      t.equal(await line(4000), 'EXTRA BALL AT VAPORS', 'lit Extra Ball takes top priority');
      await t.game('setState', { features: { grandSoakLit: true, wizardLit: false } });
      t.equal(await line(4000), 'GRAND SOAK AT VAPORS', 'lit Grand Soak takes priority over Extra Ball');
      await t.game('setState', { features: { wizardLit: true } });
      t.equal(await line(4000), 'VALLEY AT THE VAPORS', 'lit Valley Wizard takes highest priority');

      // Tilted table never prompts playfield shots
      await t.game('setState', { player: { tilted: true } });
      t.equal(await line(4000), 'BALL 1', 'tilted table falls back to BALL 1');

      // 2. Finish a ranked game below Top-10 (50,000) -> sets personal best in stats -> unlocks TO BEAT / NEW BEST
      await t.game('act', 'clock', null);
      await t.game('resume');
      await t.game('newGame', { balls: 3, seed: 5, difficulty: 'standard' });
      await t.game('setState', { player: { ball: 3, score: 50000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.page.waitForFunction(() => window.__game.getState().scene === 'over', null, { timeout: 15000 });
      await t.page.waitForSelector('#b-again', { timeout: 15000 });

      await t.game('newGame', { balls: 3, seed: 5, difficulty: 'standard' });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, launched: true }, player: { score: 1000 } });
      t.equal(await line(1000), 'BALL 1', 'with personal score, slot 0 still shows BALL 1');
      t.equal(await line(4000), 'TO BEAT 250,000', 'after setting a personal score, slot 1 switches to TO BEAT');
      await t.game('setState', { player: { score: 3000000 } });
      t.equal(await line(4000), 'NEW BEST', 'past top score shows NEW BEST');

      // 3. Cross-tab storage event refreshes personalBeat live without reload
      await t.page.evaluate(() => localStorage.clear());
      await t.game('newGame', { balls: 3, seed: 5, difficulty: 'standard' });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, launched: true }, player: { score: 1000 } });
      t.equal(await line(4000), 'SHOOT VAPORS: SOAK', 'cleared storage restores Hot Springs cue');
      await t.page.evaluate(() => {
        localStorage.setItem('hsg-pinball:stats', JSON.stringify({ v: 1, seed: 2, games: 1, best: { easy: 0, standard: 60000, expert: 0 } }));
        window.dispatchEvent(new StorageEvent('storage', { key: 'hsg-pinball:stats' }));
      });
      t.equal(await line(4000), 'TO BEAT 250,000', 'storage event unlocks TO BEAT live');

      // 4. Help Scoring block reflects the rule accurately
      await t.game('act', 'clock', null);
      await t.game('scene', 'help');
      await t.page.waitForSelector('#help-scoring', { state: 'attached' });
      const helpTxt = await t.page.textContent('#help-scoring');
      t.expect(/once you post a score.*next high score/i.test(helpTxt), 'Help Scoring explains Beat the table rule: ' + helpTxt.slice(-120));

      await t.page.evaluate(() => localStorage.clear());
    },
  },
];
