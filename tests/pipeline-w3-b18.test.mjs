// Pipeline wave 3, batch W3-B18: vision cohesion (W6-S1-01 verified already_done, W6-S1-02 spec/Help sync, W6-S1-03 per-mode music & soak ambience).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEAT, LADDER, WIZARD, COMBO_MAX, DIFFICULTY } from '../src/js/sim/rules.js';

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
];
