// Every Hot Springs fact the game shows must carry a source key (src/js/sim/facts.js → research/town-content.md),
// fit the 128×32 DMD (≤ 40 characters), and no other source file may hard-code a year outside facts.js unless the
// line is marked `fact:` with the facts.js key it relies on. Exit 1 on any problem.
//   node tools/check-facts.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACTS, FACT_WHERE } from '../src/js/sim/facts.js';
import { reachable } from './lib/fact-reach.mjs';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];
for (const [k, f] of Object.entries(FACTS)) {
  if (!f.src || f.src.length < 4) problems.push(`facts.${k}: no source`);
  if (f.text.length > 40) problems.push(`facts.${k}: ${f.text.length} chars (max 40)`);
}
const tc = fs.readFileSync(path.join(GAME, 'research', 'town-content.md'), 'utf8');
for (const [k, f] of Object.entries(FACTS)) {
  const sec = (f.src.match(/tc§(\d+)/) || [])[1];
  if (sec && !new RegExp('^## ' + sec + '\.', 'm').test(tc)) problems.push(`facts.${k}: town-content section ${sec} not found`);
}
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const f of walk(path.join(GAME, 'src', 'js')).filter((p) => p.endsWith('.js') && !p.endsWith('facts.js'))) {
  fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    const strs = line.match(/(['"`])(?:\.|(?!\1).)*\1/g) || [];
    for (const s of strs) if (/\b(18[3-9]\d|19\d\d|20[0-2]\d)\b/.test(s) && !/fact:/.test(line) && !/^['"`]\d{4}-\d\d-\d\d['"`]$/.test(s)) problems.push(`${path.relative(GAME, f)}:${i + 1}: year in a string without a fact: marker: ${s.slice(0, 60)}`);
  });
}
// W6-S2-03 (CD-WF6-16): the Scrapbook counts every key, so every key must be shown in play, by a fact() or factTurn() call in rules.js.
// A call reaches the keys written in it as strings, the keys of a `const NAME = [...]` list it names, and 'bh' + a bathhouse for 'bh' + name.
// The attract screen does not count: the Scrapbook records only what a ranked game shows. Each key also needs its Scrapbook hint.
const reach = reachable(fs.readFileSync(path.join(GAME, 'src', 'js', 'sim', 'rules.js'), 'utf8'));
for (const k of Object.keys(FACTS)) {
  if (!reach.has(k)) problems.push(`facts.${k}: no fact() site in src/js/sim/rules.js shows it in play, so the Scrapbook can never find it`);
  if (!FACT_WHERE[k]) problems.push(`facts.${k}: no Scrapbook hint in FACT_WHERE`);
}
for (const k of Object.keys(FACT_WHERE)) if (!FACTS[k]) problems.push(`FACT_WHERE.${k}: not a fact`);
if (problems.length) { console.log(problems.join('\n')); process.exitCode = 1; }
else console.log(`check-facts: ${Object.keys(FACTS).length} facts, all sourced, every one shown in play and hinted in the Scrapbook; no unmarked years in src/js`);
