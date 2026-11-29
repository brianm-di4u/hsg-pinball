// The measured lines REPORT.md quotes, so a release clerk pastes numbers instead of keeping them by hand (W6-S6-07): the sizes tests/m5.test.mjs
// AC33 holds to, the sourced facts tools/check-facts.mjs counts (AC35), and the last suite's test count from its report.json.
//   node tools/report-stats.mjs [--report screenshots/latest/report.json] [--json]
// The report defaults to the newest screenshots/<milestone>/report.json with the most tests (a full run, not a filtered one). Read-only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACTS } from '../src/js/sim/facts.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bytes = (f) => fs.statSync(path.join(GAME, f)).size;
const kb = (b) => (b / 1024).toFixed(1) + ' KB';
const FLAT_LIMIT_KB = 1536, HEADROOM_KB = 40;   // m5 AC33 (index.html + assets/art.js) and pipeline-w4-b13's headroom guard

/** The sizes m5 AC33 checks. */
export function sizes() {
  const packs = fs.readdirSync(path.join(GAME, 'assets')).filter((f) => f.endsWith('.js')).map((f) => ['assets/' + f, bytes('assets/' + f)]);
  const html = bytes('index.html'), art = bytes('assets/art.js'), vendor = bytes('vendor/three-r186.min.js');
  const packsB = packs.reduce((a, [, b]) => a + b, 0);
  return { html, art, vendor, packs: Object.fromEntries(packs), packsTotal: packsB, lazy: packsB + vendor, flat: html + art, flatLimit: FLAT_LIMIT_KB * 1024, headroom: FLAT_LIMIT_KB * 1024 - (html + art) };
}
/** A suite's report.json: the given one, else the newest full one under screenshots/. */
export function suite(file = null) {
  let f = file;
  if (!f) {
    const dir = path.join(GAME, 'screenshots');
    const all = fs.existsSync(dir) ? fs.readdirSync(dir).map((m) => path.join(dir, m, 'report.json')).filter((p) => fs.existsSync(p)) : [];
    const read = all.map((p) => { try { const r = JSON.parse(fs.readFileSync(p, 'utf8')); return { p, n: (r.tests || []).length, at: r.finished || r.started || '' }; } catch { return null; } }).filter(Boolean);
    read.sort((a, b) => b.n - a.n || b.at.localeCompare(a.at));
    f = read.length ? read[0].p : null;
  }
  if (!f || !fs.existsSync(f)) return null;
  const r = JSON.parse(fs.readFileSync(f, 'utf8')), tests = r.tests || [];
  const by = (v) => tests.filter((x) => x.viewport === v).length;
  return { file: path.relative(GAME, f).replace(/\\/g, '/'), milestone: r.milestone, finished: r.finished || null, gpu: !!r.gpu, total: tests.length,
    passed: tests.filter((x) => x.pass).length, node: by('node'), desktop: by('desktop'), mobile: by('mobile'), failing: tests.filter((x) => !x.pass).map((x) => `[${x.viewport}] ${x.name}`) };
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/report-stats.mjs');
if (isMain) {
  const arg = (k) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : null; };
  const s = sizes(), facts = Object.keys(FACTS).length, t = suite(arg('report') ? path.resolve(arg('report')) : null);
  if (process.argv.includes('--json')) console.log(JSON.stringify({ sizes: s, facts, suite: t }));
  else {
    console.log(`AC33 size and load: index.html ${s.html.toLocaleString('en-US')} B (${kb(s.html)}); the flat table downloads index.html + assets/art.js = ${kb(s.flat)} of ${FLAT_LIMIT_KB} KB (${kb(s.headroom)} free; pipeline-w4-b13 keeps ${HEADROOM_KB} KB); lazy packs ${kb(s.packsTotal)} (${Object.entries(s.packs).map(([f, b]) => `${f.slice(7)} ${kb(b)}`).join(', ')}) + vendor three.js ${kb(s.vendor)} = ${kb(s.lazy)} of 2560 KB`);
    console.log(`AC35 facts sourced: ${facts} facts in src/js/sim/facts.js (npm run verify runs tools/check-facts.mjs on each)`);
    console.log(t ? `Tests: ${t.passed}/${t.total} passed (${t.node} node, ${t.desktop} desktop, ${t.mobile} mobile runs) in ${t.file}, milestone ${t.milestone}${t.gpu ? ', real GPU' : ''}${t.finished ? ', finished ' + t.finished : ''}` + (t.failing.length ? `; failing: ${t.failing.join('; ')}` : '')
      : 'Tests: no suite report found (run npm test, or pass --report <report.json>)');
  }
}
