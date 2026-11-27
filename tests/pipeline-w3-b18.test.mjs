// Pipeline wave 3, batch W3-B18: vision cohesion (W6-S1-01 verified already_done, W6-S1-02 spec/Help sync, W6-S1-03 per-mode music & soak ambience).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEAT, LADDER, WIZARD, COMBO_MAX, DIFFICULTY, MODES } from '../src/js/sim/rules.js';
import * as music from '../src/js/ui/music.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W6-S1-02
  {
    name: 'W6-S1-02 PRD.md and art-src/PROMPTS.md stay synchronized with shipped rules and the protected v1.1.0 backglass (CD-WF1-06, CD-WF2-01)',
    node: true,
    async run(t) {
      const prd = fs.readFileSync(path.join(GAME, 'PRD.md'), 'utf8');
      t.expect(!/Three played modes light/.test(prd), 'PRD no longer states stale Three played modes extra-ball rule');
      t.expect(!/All six played lights the wizard mode/.test(prd), 'PRD no longer states stale All six played wizard rule');
      t.expect(!/hidden slot machines/.test(prd), 'PRD no longer calls Bathhouse Row Raid targets hidden slot machines (CD-WF1-02)');
      t.expect(!/each hit \+1 °F/.test(prd), 'PRD no longer states stale +1 F bumper heat');
      t.expect(prd.includes('+' + HEAT.bumper + ' °F per bumper hit'), 'PRD states current +' + HEAT.bumper + ' F bumper heat');
      t.expect(/2× playfield multiplier/.test(prd), 'PRD documents 143 F Boil as 2x playfield multiplier (CD-WF1-06)');
      t.expect(prd.includes('Two won modes') && prd.includes('LADDER.ebWins = ' + LADDER.ebWins), 'PRD states 2-win Extra Ball ladder');
      t.expect(prd.includes('Four won modes') && prd.includes('LADDER.wizardWins = ' + LADDER.wizardWins), 'PRD states 4-win Valley wizard ladder');
      t.expect(prd.includes(WIZARD.secs + ' s') && prd.includes(WIZARD.maxMult + '×'), 'PRD states Valley ' + WIZARD.secs + ' s duration and ' + WIZARD.maxMult + 'x cap');
      t.expect(prd.includes('capped at ' + COMBO_MAX + '×') && /100,000/.test(prd), 'PRD states combo cap');
      t.expect(/Daily table/.test(prd) && /Easy \/ Standard \/ Expert/.test(prd), 'PRD documents Daily table and Easy/Standard/Expert difficulty tables');
      t.expect(prd.includes(DIFFICULTY.standard.kickbacks + ' per side per ball on Standard'), 'PRD states Standard 1 kickback per side per ball');
      t.expect(/modes won × 15,000/.test(prd) && /modes only played × 5,000/.test(prd), 'PRD states won vs played end-of-ball mode bonus');

      const prompts = fs.readFileSync(path.join(GAME, 'art-src', 'PROMPTS.md'), 'utf8');
      t.expect(/v1\.1\.0/.test(prompts) && /CD-WF2-01/.test(prompts), 'PROMPTS.md documents the v1.1.0 backglass repaint protected by CD-WF2-01');
      t.expect(/Arlington Hotel/.test(prompts) && /Central Avenue/.test(prompts) && /Bathhouse Row/.test(prompts), 'PROMPTS.md describes the v1.1.0 aerial Central Avenue / Bathhouse Row / Arlington Hotel scene');
      t.expect(/zero Riviera palms/.test(prompts), 'PROMPTS.md records zero Riviera palms in the v1.1.0 backglass (CD-WF1-07)');
    },
  },
  {
    name: 'W6-S1-02 Help copy reflects active plunge control, soft-A to hard-S order, 2x Boil playfield points, and Reserve Street/Boil combo rules',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('scene', 'help');
      await t.page.waitForSelector('#help-scoring', { state: 'attached' });
      const tableText = await t.page.textContent('.hp-b-table');
      const scoreText = await t.page.textContent('#help-scoring');
      t.expect(/soft A to hard S/.test(tableText), 'Skill shot copy clarifies physically truthful soft A to hard S order (CD-WF1-04)');
      if (t.viewport === 'desktop') t.expect(/Hold Space/.test(tableText) && /or Launch/.test(tableText), 'Desktop Skill shot copy names the active plunge key');
      else t.expect(/Hold Launch/.test(tableText), 'Touch Skill shot copy names Launch');
      t.expect(/2× playfield points/.test(tableText), 'Thermal springs Help copy promises 2x playfield points (CD-WF1-06)');
      t.expect(/Reserve Street/.test(scoreText) && /2× during Boil/.test(scoreText) && /100,000/.test(scoreText), 'Combo Help copy names Reserve Street, 100,000 cap, and 2x during Boil');
      if (t.viewport === 'mobile') await t.page.click('#ht-b');
      await t.waitFrames(2);
      await t.checkLayout();
    },
  },
  // ------------------------------------------------------------------------------------------------------ W6-S1-03
  {
    name: 'W6-S1-03 data-only MODE_SCORES differentiate all 6 Vapors modes and SCENES.soak covers Bathhouse Soak while honoring CD-WF4-04/05/06',
    node: true,
    async run(t) {
      const { SCORES, MODE_SCORES, scoreFor, SCENES, AMBIENCE_FOR, MUSIC_LEVEL, AMBIENCE_LEVEL } = music;
      const ids = MODES.map((m) => m.id);
      t.equal(Object.keys(SCORES), ['title', 'main', 'mode', 'multiball', 'wizard', 'results'], 'SCORES keeps the 6 canonical pieces (CD-WF4-04)');
      t.equal(MUSIC_LEVEL, 0.4, 'MUSIC_LEVEL remains 0.4 (CD-WF4-04)');
      t.equal(AMBIENCE_LEVEL, 1, 'AMBIENCE_LEVEL remains 1 (CD-WF4-04)');
      t.equal(SCORES.wizard.bpm, 132, 'SCORES.wizard remains at heavy 132 BPM (CD-WF4-05)');
      t.expect(SCENES.raid.spots.some((s) => typeof s.make === 'function' && s.make.name === 'coins'), 'SCENES.raid preserves custom coins Foley spot (CD-WF4-06)');
      t.expect(!!MODE_SCORES && typeof scoreFor === 'function', 'music.js exports MODE_SCORES and scoreFor');
      if (!MODE_SCORES || typeof scoreFor !== 'function') return;

      const sigs = new Set();
      for (const id of ids) {
        const sc = MODE_SCORES[id];
        t.expect(!!sc, 'MODE_SCORES defines ' + id);
        t.equal(scoreFor('mode', id), sc, 'scoreFor("mode", ' + id + ') resolves MODE_SCORES.' + id);
        t.expect(sc !== SCORES.mode, id + ' overrides base SCORES.mode');
        sigs.add([sc.bpm, sc.key, sc.lead.inst, (sc.scale || []).join(',')].join('|'));
        t.equal(AMBIENCE_FOR['mode:' + id], id, 'AMBIENCE_FOR routes mode:' + id + ' to ' + id);
        t.expect(!!SCENES[id] && SCENES[id].beds.length >= 2 && SCENES[id].spots.length >= 2, 'SCENES.' + id + ' has beds and spots');
      }
      t.equal(sigs.size, 6, 'all 6 modes have distinct tempo/key/scale/lead musical signatures');
      t.expect(MODE_SCORES.soak.bpm < MODE_SCORES.coaster.bpm && MODE_SCORES.raid.scale.includes(3), 'Soak is gentler than Coaster and Raid uses minor third');
    },
  },
  {
    name: 'W6-S1-03 all 6 per-mode music overrides and soak ambience render inside mix limits, switch live per mode, and hold headroom at full volume',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      for (let i = 0; i < 40; i++) { if ((await t.state()).audio.ctx) break; await t.page.waitForTimeout(50); }
      const render = (name, secs, inten = 0) => t.page.evaluate(([n, s, i]) => window.__game.audioRender(n, s, false, i), [name, secs, inten]);

      // 1. Offline mix-limit verification for every per-mode override
      const ids = ['soak', 'derby', 'raid', 'tower', 'tub', 'coaster'];
      for (const id of ids) {
        const r = await render('mode:' + id, 60, 0);
        const hard = await render('mode:' + id, 30, 1);
        t.log(`mode:${id}: peak ${r.peak} rms ${r.rmsDb} dB, silence ${r.longestSilence} s, form ${r.built.formSeconds} s, ${r.built.distinctBars} bars, ${r.built.pitches} pitches, hard peak ${hard.peak}`);
        t.expect(r.peak >= 0.06 && r.peak <= 0.16, `mode:${id} peak ${r.peak} in [0.06, 0.16]`);
        t.expect(r.rmsDb >= -40 && r.rmsDb <= -28, `mode:${id} rms ${r.rmsDb} dBFS in [-40, -28]`);
        t.expect(r.longestSilence <= 2, `mode:${id} silence ${r.longestSilence} <= 2 s`);
        t.expect(r.built.formSeconds >= 45, `mode:${id} form ${r.built.formSeconds} >= 45 s`);
        t.expect(r.built.distinctBars >= 6 && r.built.pitches >= 6, `mode:${id} melodic variety (${r.built.distinctBars} bars, ${r.built.pitches} pitches)`);
        t.expect(hard.peak <= 0.2, `mode:${id} full intensity peak ${hard.peak} <= 0.20`);
      }

      // 2. Offline mix-limit verification for soak ambience
      const soakAmb = await render('soak', 30, 0.6);
      t.log(`soak ambience: peak ${soakAmb.peak}, rms ${soakAmb.rmsDb} dBFS, silence ${soakAmb.longestSilence} s`);
      t.expect(soakAmb.peak < 0.07, `soak ambience peak ${soakAmb.peak} < 0.07`);
      t.expect(soakAmb.rmsDb >= -52 && soakAmb.rmsDb <= -38, `soak ambience rms ${soakAmb.rmsDb} dBFS in [-52, -38]`);
      t.expect(soakAmb.longestSilence <= 2, `soak ambience silence ${soakAmb.longestSilence} <= 2 s`);

      // 3. Full-volume pile-up headroom check on busiest mode override
      const pile = await t.page.evaluate(() => window.__game.cueRender('superJackpot', { seconds: 4.5, vol: 1, under: 'mode:coaster', with: ['bumper', 'sling', 'kick', 'flipHit', 'wall'] }));
      t.log(`mode:coaster full-volume pile-up peak: ${pile.peak}`);
      t.expect(pile.peak <= 0.851, `full-volume pile-up under mode:coaster holds ceiling <= 0.851 (${pile.peak})`);

      // 4. Live mode switching activates each mode's distinct track & ambience bed
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      for (let i = 0; i < ids.length; i++) {
        await t.game('act', 'endMode', false);
        await t.game('act', 'mode', i);
        await t.game('step', 4);
        const s = await t.state();
        t.equal(s.audio.music, 'mode', ids[i] + ' reports canonical music="mode"');
        t.equal(s.audio.musicTrack, 'mode:' + ids[i], ids[i] + ' activates distinct track mode:' + ids[i]);
        t.equal(s.audio.ambience, ids[i], ids[i] + ' activates ambience bed ' + ids[i]);
      }
    },
  },
];
