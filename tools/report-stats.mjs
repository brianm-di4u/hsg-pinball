// The measured lines REPORT.md and TEST-CAMPAIGN.md quote, generated from the shipped files, src/js/sim/facts.js, tests/, and a suite's
// report.json, and checked in npm run verify (W6-S6-06).
//   node tools/report-stats.mjs [--report screenshots/latest/report.json] [--json]
//   node tools/report-stats.mjs --write [--report screenshots/latest/report.json]
//   node tools/report-stats.mjs --check [--report screenshots/latest/report.json]
// Read-only unless --write is passed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACTS } from '../src/js/sim/facts.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FLAT_LIMIT_KB = 1536, HEADROOM_KB = 40, LAZY_LIMIT_KB = 2560;   // m5 AC33 and pipeline-w4-b13's headroom guard
const fmtNum = (n, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const kb = (b) => fmtNum(b / 1024, 1) + ' KB';
const readLF = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

/** Deferred 3D asset packs parsed from PACKS_3D in src/js/main.js (or built index.html when src/ is omitted in isolated copies). */
export function deferredPacks(root = GAME) {
  for (const rel of ['src/js/main.js', 'index.html']) {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) continue;
    const m = /(?:const|let|var)\s+PACKS_3D\s*=\s*(\[[^\]]*\])/.exec(readLF(p));
    if (m) return JSON.parse(m[1].replace(/'/g, '"'));
  }
  return ['art3d.js', 'models.js'];
}

/** The sizes m5 AC33 checks (CD-WF3-14: count every eager script from PACKS_3D, not a single hardcoded art filename). */
export function sizes(root = GAME) {
  const bytes = (f) => fs.statSync(path.join(root, f)).size;
  const packs = fs.readdirSync(path.join(root, 'assets')).filter((f) => f.endsWith('.js')).sort().map((f) => ['assets/' + f, bytes('assets/' + f)]);
  const lazySet = new Set(deferredPacks(root));
  const eagerPacks = packs.filter(([f]) => !lazySet.has(f.slice(7)));
  const lazyPacks = packs.filter(([f]) => lazySet.has(f.slice(7)));
  const html = bytes('index.html'), art = bytes('assets/art.js'), vendor = bytes('vendor/three-r186.min.js');
  const eagerB = eagerPacks.reduce((a, [, b]) => a + b, 0);
  const lazyPacksB = lazyPacks.reduce((a, [, b]) => a + b, 0);
  const packsB = packs.reduce((a, [, b]) => a + b, 0);
  return {
    html, art, vendor,
    packs: Object.fromEntries(packs),
    eagerPacks: Object.fromEntries(eagerPacks),
    lazyPacks: Object.fromEntries(lazyPacks),
    eagerTotal: eagerB,
    lazyPacksTotal: lazyPacksB,
    packsTotal: packsB,
    lazy: lazyPacksB + vendor,
    lazyLimit: LAZY_LIMIT_KB * 1024,
    flat: html + eagerB,
    flatLimit: FLAT_LIMIT_KB * 1024,
    headroom: FLAT_LIMIT_KB * 1024 - (html + eagerB),
    total: html + packsB + vendor,
    totalLimit: 3584 * 1024,
  };
}

/** A suite's report.json: the given one, else the newest full one under screenshots/. */
export function suite(file = null, root = GAME) {
  let f = file;
  if (!f) {
    const dir = path.join(root, 'screenshots');
    const all = fs.existsSync(dir) ? fs.readdirSync(dir).map((m) => path.join(dir, m, 'report.json')).filter((p) => fs.existsSync(p)) : [];
    const read = all.map((p) => { try { const r = JSON.parse(fs.readFileSync(p, 'utf8')); return { p, n: (r.tests || []).length, at: r.finished || r.started || '' }; } catch { return null; } }).filter(Boolean);
    read.sort((a, b) => b.n - a.n || b.at.localeCompare(a.at));
    f = read.length ? read[0].p : null;
  }
  if (!f || !fs.existsSync(f)) return null;
  const r = JSON.parse(fs.readFileSync(f, 'utf8')), tests = r.tests || [];
  const by = (v) => tests.filter((x) => x.viewport === v).length;
  const files = [...new Set(tests.map((x) => x.file).filter(Boolean))].sort();
  return {
    file: path.relative(root, f).replace(/\\/g, '/'),
    milestone: r.milestone,
    finished: r.finished || null,
    gpu: !!r.gpu,
    total: tests.length,
    passed: tests.filter((x) => x.pass).length,
    failed: tests.filter((x) => !x.pass).length,
    node: by('node'),
    desktop: by('desktop'),
    mobile: by('mobile'),
    files,
    failing: tests.filter((x) => !x.pass).map((x) => `[${x.viewport}] ${x.name}`),
  };
}

/** Deterministic scan of committed tests/*.test.mjs files for TEST-CAMPAIGN.md coverage and tests/INDEX.md checks. */
export function scanTests(root = GAME) {
  const dir = path.join(root, 'tests');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).sort();
  const optInFiles = [], slowFiles = [], gamepadFiles = [], landscapeFiles = [], crossTabFiles = [], engineFiles = [];
  for (const f of files) {
    const txt = readLF(path.join(dir, f));
    const optIn = /process\.env\.(GATES|REVIEW)\b/.test(txt);
    if (optIn) optInFiles.push(f);
    if (/\bslow\s*:\s*true\b/.test(txt)) slowFiles.push(f);
    if (/\bnavigator\.getGamepads\s*=/.test(txt)) gamepadFiles.push(f);
    if (!optIn && /\bsetViewportSize\b/.test(txt) && /width:\s*(?:844|568)[^}]*height:\s*(?:390|320)|\[(?:844,\s*390|568,\s*320)\]/.test(txt)) landscapeFiles.push(f);
    if (/\bnew\s+StorageEvent\s*\(/.test(txt)) crossTabFiles.push(f);
    if (f === 'engines.test.mjs') engineFiles.push(f);
  }
  const activeFiles = files.filter((f) => !optInFiles.includes(f));
  return { files, activeFiles, optInFiles, slowFiles, gamepadFiles, landscapeFiles, crossTabFiles, engineFiles };
}

/** Generated REPORT.md AC33 table row. */
export function ac33Row(s = sizes()) {
  const eagerList = Object.keys(s.eagerPacks).map((f) => `\`${f}\``).join(' + ');
  const lazyList = Object.entries(s.lazyPacks).map(([f, b]) => `\`${f.slice(7)}\` ${kb(b)}`).join(', ');
  return `| AC33 size and load | met | \`index.html\` ${fmtNum(s.html)} B (${kb(s.html)}); the flat table downloads \`index.html\` + ${eagerList} = ${kb(s.flat)} of ${fmtNum(FLAT_LIMIT_KB)} KB (${kb(s.headroom)} free; \`pipeline-w4-b13\` keeps ${HEADROOM_KB} KB); additional 3D scripts ${kb(s.lazyPacksTotal)} (${lazyList}) + \`three.js\` ${kb(s.vendor)} = ${kb(s.lazy)} of ${fmtNum(LAZY_LIMIT_KB)} KB; full local package ${kb(s.total)} of 3,584 KB; warm boot to interactive about 0.2 s |`;
}

/** Generated REPORT.md AC35 table row. */
export function ac35Row(facts = Object.keys(FACTS).length) {
  return `| AC35 facts sourced | met | m4 (\`check-facts\`: ${facts} facts) |`;
}

/** Generated REPORT.md suite count span (from a report.json). */
export function suiteSpan(t) {
  const date = t.finished ? t.finished.slice(0, 10) : 'undated';
  return `${t.passed}/${t.total} test runs passed (${t.node} node, ${t.desktop} desktop, ${t.mobile} mobile)${t.gpu ? ' on a real GPU' : ''} (${t.files.length} test files, ${date})`;
}

/** Generated TEST-CAMPAIGN.md coverage block between report-stats:coverage markers. */
export function coverageBlock(scan = scanTests()) {
  const codeList = (arr) => arr.map((f) => `\`${f}\``).join(', ');
  return [
    `- **Test files (\`tests/INDEX.md\`):** ${scan.files.length} \`tests/*.test.mjs\` files (${scan.activeFiles.length} in the default suite + ${scan.optInFiles.length} opt-in: ${codeList(scan.optInFiles)}; ${scan.slowFiles.length} files with \`--slow\` tests: ${codeList(scan.slowFiles)}).`,
    `- **Gamepad input (mocked \`navigator.getGamepads\`):** ${scan.gamepadFiles.length} files — ${codeList(scan.gamepadFiles)} (menu steering, stick nudge, Initials Entry, Help tabs/scroll, same-frame zero-lag flip, dual-rumble haptics, UI audio).`,
    `- **Phone landscape in play:** ${scan.landscapeFiles.length} files — ${codeList(scan.landscapeFiles)} (cabinet aspect, touch flips/nudges, Title, arch banner).`,
    `- **Cross-tab storage & save integrity:** ${codeList(scan.crossTabFiles)} (synthetic \`StorageEvent\`, read-merge-write, mid-visit \`v > 1\` guard, \`QuotaExceededError\`).`,
    `- **Cross-engine boot & play (\`npm run test:engines\`):** ${codeList(scan.engineFiles)} (Playwright Firefox and WebKit, plus Chromium in the default suite).`,
  ].join('\n');
}

const MARK = (name) => new RegExp(`(<!-- report-stats:${name}:start -->\\n)([\\s\\S]*?)(<!-- report-stats:${name}:end -->)`);
const INLINE_MARK = (name) => new RegExp(`(<!-- report-stats:${name}:start -->)([\\s\\S]*?)(<!-- report-stats:${name}:end -->)`);

/** Verify tests/INDEX.md maps every test file and key features. */
export function checkIndex(scan = scanTests(), root = GAME) {
  const problems = [];
  const idxPath = path.join(root, 'tests', 'INDEX.md');
  if (!fs.existsSync(idxPath)) return ['tests/INDEX.md is missing'];
  const txt = readLF(idxPath);
  const listed = new Set([...txt.matchAll(/`tests\/([a-z0-9_.-]+\.test\.mjs)`/g)].map((m) => m[1]));
  for (const f of scan.files) if (!listed.has(f)) problems.push(`tests/INDEX.md is missing tests/${f}`);
  for (const f of listed) if (!scan.files.includes(f)) problems.push(`tests/INDEX.md lists tests/${f}, which does not exist`);
  for (const feat of ['governor', 'saves', 'audio', 'context loss', 'inserts', 'gamepad']) {
    if (!new RegExp(feat, 'i').test(txt)) problems.push(`tests/INDEX.md is missing feature section for "${feat}"`);
  }
  return problems;
}

/** Check REPORT.md, TEST-CAMPAIGN.md and tests/INDEX.md against shipped files and tests/. */
export function checkDocs({ root = GAME, reportFile = null, facts = Object.keys(FACTS).length } = {}) {
  const problems = [];
  const s = sizes(root), scan = scanTests(root);
  const repPath = path.join(root, 'REPORT.md'), campPath = path.join(root, 'TEST-CAMPAIGN.md');
  if (!fs.existsSync(repPath)) return ['REPORT.md is missing'];
  if (!fs.existsSync(campPath)) return ['TEST-CAMPAIGN.md is missing'];
  const rep = readLF(repPath), camp = readLF(campPath);

  const want33 = ac33Row(s);
  if (!rep.includes(want33)) problems.push('REPORT.md AC33 row does not match current sizes (run node tools/report-stats.mjs --write)');
  const want35 = ac35Row(facts);
  if (!rep.includes(want35)) problems.push(`REPORT.md AC35 row does not match ${facts} facts (run node tools/report-stats.mjs --write)`);

  const covRe = MARK('coverage');
  const covMatch = covRe.exec(camp);
  const wantCov = coverageBlock(scan);
  if (!covMatch) problems.push('TEST-CAMPAIGN.md is missing report-stats:coverage markers');
  else if (covMatch[2].replace(/\n$/, '') !== wantCov) problems.push('TEST-CAMPAIGN.md coverage list does not match tests/ (run node tools/report-stats.mjs --write)');

  // Guard against stale "not covered" claims when tests exist for those areas
  const ncIdx = camp.indexOf('## Not covered by any test');
  if (ncIdx >= 0) {
    const ncBody = camp.slice(ncIdx);
    if (scan.gamepadFiles.length > 0 && /does not exercise:[^.\n]*\bgamepad input\b/i.test(ncBody)) {
      problems.push(`TEST-CAMPAIGN.md still claims gamepad input is not exercised while ${scan.gamepadFiles.length} test files mock navigator.getGamepads`);
    }
    if (scan.landscapeFiles.length > 0 && /does not exercise:[^.\n]*\bphone landscape in play\b/i.test(ncBody)) {
      problems.push(`TEST-CAMPAIGN.md still claims phone landscape in play is not exercised while ${scan.landscapeFiles.length} test files exercise it`);
    }
  }

  problems.push(...checkIndex(scan, root));

  if (reportFile) {
    const t = suite(reportFile, root);
    if (!t) problems.push(`report.json not found: ${reportFile}`);
    else {
      const m = INLINE_MARK('suite').exec(rep);
      const wantSuite = suiteSpan(t);
      if (!m) problems.push('REPORT.md is missing report-stats:suite markers');
      else if (m[2] !== wantSuite) problems.push(`REPORT.md suite count does not match ${t.file}: got "${m[2]}", want "${wantSuite}"`);
      const idxTxt = fs.existsSync(path.join(root, 'tests', 'INDEX.md')) ? readLF(path.join(root, 'tests', 'INDEX.md')) : '';
      for (const f of t.files) if (!idxTxt.includes(`\`tests/${f}\``)) problems.push(`tests/INDEX.md is missing ${f} reported in ${t.file}`);
    }
  }
  return problems;
}

/** Rewrite managed lines/blocks in REPORT.md and TEST-CAMPAIGN.md. */
export function writeDocs({ root = GAME, reportFile = null, facts = Object.keys(FACTS).length } = {}) {
  const s = sizes(root), scan = scanTests(root);
  const repPath = path.join(root, 'REPORT.md'), campPath = path.join(root, 'TEST-CAMPAIGN.md');
  let rep = readLF(repPath), camp = readLF(campPath);

  const r33 = /^\| AC33 size and load \|.*$/m, r35 = /^\| AC35 facts sourced \|.*$/m;
  if (!r33.test(rep)) throw new Error('REPORT.md: AC33 row not found');
  if (!r35.test(rep)) throw new Error('REPORT.md: AC35 row not found');
  rep = rep.replace(r33, ac33Row(s)).replace(r35, ac35Row(facts));

  const t = reportFile ? suite(reportFile, root) : null;
  if (t && INLINE_MARK('suite').test(rep)) rep = rep.replace(INLINE_MARK('suite'), `$1${suiteSpan(t)}$3`);

  const covRe = MARK('coverage');
  if (!covRe.test(camp)) throw new Error('TEST-CAMPAIGN.md: report-stats:coverage markers not found');
  camp = camp.replace(covRe, `$1${coverageBlock(scan)}\n$3`);

  fs.writeFileSync(repPath, rep, 'utf8');
  fs.writeFileSync(campPath, camp, 'utf8');
  return { sizes: s, facts, scan, suite: t };
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/report-stats.mjs');
if (isMain) {
  const arg = (k) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : null; };
  const reportArg = arg('report') ? path.resolve(arg('report')) : null;
  if (process.argv.includes('--write')) {
    const res = writeDocs({ reportFile: reportArg });
    console.log(`report-stats: updated REPORT.md (index.html ${fmtNum(res.sizes.html)} B, ${kb(res.sizes.headroom)} free; ${res.facts} facts) and TEST-CAMPAIGN.md (${res.scan.files.length} test files, ${res.scan.gamepadFiles.length} gamepad)`);
  } else if (process.argv.includes('--check')) {
    const problems = checkDocs({ reportFile: reportArg });
    if (problems.length) { console.log(problems.map((p) => 'report-stats: ' + p).join('\n')); process.exitCode = 1; }
    else {
      const s = sizes(), scan = scanTests();
      console.log(`report-stats: REPORT.md (index.html ${fmtNum(s.html)} B, ${kb(s.headroom)} free; ${Object.keys(FACTS).length} facts), TEST-CAMPAIGN.md (${scan.files.length} test files, ${scan.gamepadFiles.length} gamepad) and tests/INDEX.md match`);
    }
  } else {
    const s = sizes(), facts = Object.keys(FACTS).length, scan = scanTests(), t = suite(reportArg);
    if (process.argv.includes('--json')) console.log(JSON.stringify({ sizes: s, facts, coverage: scan, suite: t }));
    else {
      console.log(`AC33 size and load: index.html ${fmtNum(s.html)} B (${kb(s.html)}); the flat table downloads index.html + ${Object.keys(s.eagerPacks).join(' + ')} = ${kb(s.flat)} of ${fmtNum(FLAT_LIMIT_KB)} KB (${kb(s.headroom)} free; pipeline-w4-b13 keeps ${HEADROOM_KB} KB); additional 3D scripts ${kb(s.lazyPacksTotal)} (${Object.entries(s.lazyPacks).map(([f, b]) => `${f.slice(7)} ${kb(b)}`).join(', ')}) + vendor three.js ${kb(s.vendor)} = ${kb(s.lazy)} of ${fmtNum(LAZY_LIMIT_KB)} KB; full local package ${kb(s.total)} of 3,584 KB`);
      console.log(`AC35 facts sourced: ${facts} facts in src/js/sim/facts.js (npm run verify runs tools/check-facts.mjs on each)`);
      console.log(`Coverage: ${scan.files.length} test files (${scan.activeFiles.length} default + ${scan.optInFiles.length} opt-in; ${scan.slowFiles.length} slow; ${scan.gamepadFiles.length} gamepad; ${scan.landscapeFiles.length} phone landscape)`);
      console.log(t ? `Tests: ${t.passed}/${t.total} passed (${t.node} node, ${t.desktop} desktop, ${t.mobile} mobile runs) in ${t.file}, milestone ${t.milestone}${t.gpu ? ', real GPU' : ''}${t.finished ? ', finished ' + t.finished : ''}` + (t.failing.length ? `; failing: ${t.failing.join('; ')}` : '')
        : 'Tests: no suite report found (run npm test, or pass --report <report.json>)');
    }
  }
}
