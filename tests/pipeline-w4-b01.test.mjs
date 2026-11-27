// Pipeline wave 4, batch W4-B01: WF-1 vision pillars (W1-S1-01 Target Experience & spec sync; W1-S1-02 already_done in 41630a8/dd8352e/6099069).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spec } from '../src/js/sim/table-spa-city.js';
import { TAP_PULL, TAP_STRENGTH, MIN_STRENGTH } from '../src/js/sim/physics.js';
import { DIFFICULTY, EB_CAP, LADDER, WIZARD, HEAT, COMBO_MAX } from '../src/js/sim/rules.js';
import { IDLE_ARROW } from '../src/js/sim/lamps.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(GAME, f), 'utf8');

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W1-S1-01
  {
    name: 'W1-S1-01 PRD.md formalizes Primary (Mastery of Skill), Secondary (Thrill & Sensation), and Explicit Anti-Goals, and syncs Mystery rules',
    node: true,
    async run(t) {
      const prd = read('PRD.md');
      t.expect(/Primary Target Experience[^.\n]*Mastery of Skill/i.test(prd), 'PRD §1 locks Primary Target Experience: Mastery of Skill');
      t.expect(/Secondary Target Experience[^.\n]*Thrill & Sensation/i.test(prd), 'PRD §1 locks Secondary Target Experience: Thrill & Sensation');
      t.expect(/Anti-Goals/i.test(prd), 'PRD §1 lists Explicit Anti-Goals');
      t.expect(/CD-WF1-03/.test(prd) && /CD-WF1-05/.test(prd) && /CD-WF0-08/.test(prd) && /CD-WF1-07/.test(prd), 'PRD §1 Anti-Goals cite binding closed doors (win-gated Wizard, Expert integrity, no voiced call-outs, no Riviera palms)');

      const mysterySec = prd.slice(prd.indexOf('### 4.5 Mystery award'), prd.indexOf('## 5. Hot Springs content map')).replace(/\s+/g, ' ');
      t.expect(/ineligible awards are filtered/i.test(mysterySec), 'PRD §4.5 documents W1-P-N02 Mystery eligibility filtering');
      t.expect(/Expert/.test(mysterySec) && /Boil/.test(mysterySec) && /5×/.test(mysterySec), 'PRD §4.5 names filtered cases (Expert save, Boil heat, 5x bonus)');
      t.expect(prd.includes('+' + HEAT.bumper + ' °F') && prd.includes(WIZARD.secs + ' s') && prd.includes('LADDER.ebWins = ' + LADDER.ebWins) && prd.includes('LADDER.wizardWins = ' + LADDER.wizardWins) && prd.includes('capped at ' + COMBO_MAX + '×'), 'PRD §4 stays synced with shipped rules.js constants');
      t.equal(IDLE_ARROW, 0.12, 'lamps.js IDLE_ARROW remains at 0.12 (W2-S1-01, lowered from 0.35)');
    },
  },
  {
    name: 'W1-S1-01 MECHANICS.md §3 and §6 stay synchronized with shipped flipper, plunger, kickback, mode-clock, and save specs',
    node: true,
    async run(t) {
      const doc = read('MECHANICS.md');
      const flip = spec.flippers[0];
      const pl = spec.plunger;
      const maxVelMs = (pl.maxVel / 1000).toFixed(2);

      // §3 physics table matches shipped table-spa-city.js & physics.js constants
      const s3 = doc.slice(doc.indexOf('## 3. Physics model'), doc.indexOf('## 4. Table'));
      t.expect(!/82 mm long/.test(s3), 'MECHANICS §3 no longer states stale 82 mm flippers');
      t.expect(s3.includes(flip.len + ' mm long'), 'MECHANICS §3 states shipped ' + flip.len + ' mm flipper length');
      t.expect(!/105 mm\/s|2\.25 m\/s/.test(s3), 'MECHANICS §3 no longer states stale 105 mm/s or 2.25 m/s plunger');
      t.expect(s3.includes(pl.pullRate + ' mm/s to ' + pl.maxPull + ' mm'), 'MECHANICS §3 states shipped plunger pullRate ' + pl.pullRate + ' mm/s to ' + pl.maxPull + ' mm');
      t.expect(s3.includes(maxVelMs + ' m/s'), 'MECHANICS §3 states shipped plunger maxVel ' + maxVelMs + ' m/s');
      t.expect(s3.includes(TAP_PULL + ' mm') && s3.includes(String(TAP_STRENGTH)) && s3.includes(MIN_STRENGTH.toFixed(2)), 'MECHANICS §3 documents quick-tap (' + TAP_PULL + ' mm -> ' + TAP_STRENGTH + ') and guaranteed-clear min strength (' + MIN_STRENGTH.toFixed(2) + ')');

      // §2 slow motion accurately reflects visual-only relief (CD-WF4-01)
      const s2 = doc.slice(doc.indexOf('## 2. Loop and timing'), doc.indexOf('## 3. Physics model'));
      t.expect(/visual/i.test(s2) && /1\.0×/.test(s2), 'MECHANICS §2 clarifies ball-save slowmo is visual-only while physics stays at 1.0x (CD-WF4-01)');

      // §6 rules engine drops phantom modes.js and reflects shipped rules
      const s6 = doc.slice(doc.indexOf('## 6. Rules engine'), doc.indexOf('## 7. Input'));
      t.expect(!/modes\.js/.test(s6), 'MECHANICS §6 does not reference non-existent modes.js');
      t.expect(s6.includes(DIFFICULTY.standard.kickbacks + ' per side per ball on Standard') && s6.includes(DIFFICULTY.easy.kickbacks + ' on Easy') && /none on Expert/.test(s6), 'MECHANICS §6 states outlane kickbacks per difficulty (CD-WF0-05)');
      t.expect(/0\.8 s/.test(s6) && /saucer/i.test(s6) && /Restart Multiball/.test(s6) && /cooldown/.test(s6), 'MECHANICS §6 documents bonus skip (0.8 s), mode-clock pause in saucers/ramps, Restart Multiball, and post-Wizard cooldown');

      // §10 save keys reflect scores5, daily, resume, difficulty partitioning, and newer-version protection
      const s10 = doc.slice(doc.indexOf('## 10. Save format'), doc.indexOf('## 11. `window.__game`'));
      t.expect(s10.includes('scores5') && s10.includes('daily') && s10.includes('resume') && /v > 1|newer version/i.test(s10), 'MECHANICS §10 lists scores5, daily, resume and newer-version preservation (CD-WF0-01)');
      t.equal(EB_CAP, 2, 'EB_CAP remains 2');
    },
  },
  // ------------------------------------------------------------------------------------------------------ Ruling 56
  {
    name: 'Ruling 56 README.md and MECHANICS.md §7 describe current touch and mouse controls matching in-game Help (14f3270 / c8b9781)',
    node: true,
    async run(t) {
      const readme = read('README.md');
      const playSec = readme.slice(readme.indexOf('## Play'), readme.indexOf('## Build')).replace(/\s+/g, ' ');
      t.expect(/lower left or right half/i.test(playSec), 'README.md ## Play states lower left or right half flips on touch');
      t.expect(/top part of the table/i.test(playSec) && /two fingers together on one side/i.test(playSec), 'README.md ## Play documents upper-table tap/click nudge and same-side two-finger nudge');
      t.expect(/tilt warnings/i.test(playSec), 'README.md ## Play states repeated nudges earn tilt warnings');
      t.expect(!/two-finger swipe|top strip/i.test(playSec), 'README.md ## Play drops stale two-finger swipe / top strip wording');

      const mech = read('MECHANICS.md');
      const s7 = mech.slice(mech.indexOf('## 7. Input'), mech.indexOf('## 8. Rendering')).replace(/\s+/g, ' ');
      t.expect(!/two-finger swipe|drag down on the plunger|top strip/i.test(s7), 'MECHANICS.md §7 drops stale pre-c8b9781 touch controls');
      t.expect(/lower left half/i.test(s7) && /lower right half/i.test(s7), 'MECHANICS.md §7 states lower left/right half of the table for touch flips');
      t.expect(/hold Launch/i.test(s7) && /quick tap/i.test(s7), 'MECHANICS.md §7 states Hold Launch / quick tap for touch plunger');
      t.expect(/top part of the table/i.test(s7) && /two fingers together on one side/i.test(s7), 'MECHANICS.md §7 states top part of the table and two-finger chord for touch nudge');
      t.expect(/middle-click/i.test(s7) && /tilt warnings/i.test(s7), 'MECHANICS.md §7 documents mouse upper-table / middle-click nudge and tilt warnings');
    },
  },
];
