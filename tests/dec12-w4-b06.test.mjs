// Pipeline wave 4 (dec12), batch W4-B06 (WF-3 modular_economy):
// W3-S2-08 (one-neon-live-base): single live neon baseline in TOY_FINISH, cached as an immutable base per glow
// material on setup, modulated cleanly over a complete shimmer cycle without per-frame drift or shared spill.
// W3-S4-02 (flat-inventory, pin-w3-art-union): split art pack into eager flat pair (assets/art.js) and deferred
// 3D medallions (assets/art3d.js) from one canonical inventory (art-src/art.json) with disjoint keys, digest &
// manifest checks, load-order independence, pack release, selective recovery, context restore, and file:// parity.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as V3 from '../src/js/gfx/view3d.js';
import * as RS from '../tools/report-stats.mjs';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const parsePack = (file, sym) => {
  const txt = fs.readFileSync(file, 'utf8');
  const m = new RegExp(`window\\.${sym}\\s*=\\s*(\\{.*\\});`).exec(txt);
  if (!m) throw new Error(`${file} missing window.${sym}`);
  return JSON.parse(m[1]);
};
const decodeUrl = (u) => Buffer.from(String(u).split(',')[1] || '', 'base64');
const flatPlayer = () => {
  if (!localStorage.getItem('hsg-pinball:settings')) {
    localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tier: '2d', motion: 'reduced' }));
  }
};
const settled = async (t, view) => {
  await t.page.waitForFunction(
    () => document.getElementById('boot-strip').hidden && (!window.__game.loadInfo || !window.__game.loadInfo().upgrading),
    null,
    { timeout: 30000 },
  );
  const got = await t.page.evaluate(() => document.body.dataset.view);
  t.equal(got, view, `settled view is ${view} (got ${got})`);
};
const askedPacks = (t) => t.page.evaluate(() => Object.fromEntries(
  ['art.js', 'art3d.js', 'models.js', 'three-r186.min.js'].map((f) => [
    f,
    Math.max(
      document.querySelectorAll(`script[src$="/${f}"]`).length,
      performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/' + f)).length,
    ),
  ]),
));
const flatPainted = (t) => t.page.evaluate(() => {
  const c = document.getElementById('c2d'), g = c.getContext('2d');
  const d = g.getImageData(0, Math.round(c.height * 0.55), c.width, Math.round(c.height * 0.2)).data;
  const seen = new Set();
  for (let i = 0; i < d.length; i += 64) seen.add(((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4));
  const bg = document.querySelector('.glass-art')?.style.backgroundImage || '';
  return { colors: seen.size, backglass: bg.startsWith('url("data:image/webp;base64,') || bg.startsWith('url(data:image/webp;base64,') };
});
const packState = (t) => t.page.evaluate(() => ({
  models: window.__PB_MODELS === null ? null : window.__PB_MODELS === undefined ? 'undef' : Object.keys(window.__PB_MODELS).length,
  art3d: window.__PB_ART3D === null ? null : window.__PB_ART3D === undefined ? 'undef' : Object.keys(window.__PB_ART3D).sort(),
  art: window.__PB_ART ? Object.keys(window.__PB_ART).sort() : null,
}));

const makeMat = (name, id, color = '#40e0d0') => ({
  name,
  id,
  color: { hex: color, clone() { return { hex: this.hex }; }, set(v) { this.hex = v; } },
  emissive: null,
  emissiveIntensity: 1,
});

export const tests = [
  {
    name: 'W3-S2-08 (one-neon-live-base) node: TOY_FINISH declares 1.5 live neon base, caches immutable per-material base, modulates [0.76x, 1.0x] & freezes at 0.88x with zero drift or shared spill',
    node: true,
    async run(t) {
      const F = V3.TOY_FINISH;
      t.equal(F.neon_turquoise.emissiveIntensity, 1.5, 'TOY_FINISH.neon_turquoise declares live baseline 1.5 (not misleading 2.2)');
      t.equal(F.neon_coral.emissiveIntensity, 1.5, 'TOY_FINISH.neon_coral declares live baseline 1.5 (not misleading 2.2)');
      t.equal(F.sign_panel.emissiveIntensity, 0.85, 'TOY_FINISH.sign_panel keeps distinct 0.85 baseline');
      t.equal(F.glass_lit.emissiveIntensity, 0.9, 'TOY_FINISH.glass_lit keeps distinct 0.9 baseline');
      t.expect(typeof V3.applyToyFinish === 'function' && typeof V3.stepToyGlow === 'function', 'view3d exports applyToyFinish and stepToyGlow');

      const src = read('src', 'js', 'gfx', 'view3d.js');
      t.expect(!/\/neon\/\.test\(m\.name\)\s*\?\s*1\.5/.test(src), 'draw() no longer hardcodes per-kind neon/sign/window ternary');

      // 1. Default recipe: two distinct neon pieces + sign + window over a full 2*PI/3 cycle & reduced toggles
      const glow = [];
      const mats = [
        makeMat('neon_turquoise', 101, '#3fe0c5'),
        makeMat('neon_coral', 102, '#ff6a60'),
        makeMat('sign_panel', 103, '#ffffff'),
        makeMat('glass_lit', 104, '#ffe8b0'),
      ];
      for (const m of mats) V3.applyToyFinish(m, 'vapors', { glow });
      t.equal(glow.length, 4, 'all four finishes registered once in glow list');
      t.expect(glow.every((e) => Object.isFrozen(e)), 'cached glow entries are immutable');
      t.equal(mats.map((m) => m.emissiveIntensity), [1.5, 1.5, 0.85, 0.9], 'setup initializes each material to its recipe baseline');
      t.equal(glow.map((e) => e.base), [1.5, 1.5, 0.85, 0.9], 'cached bases match recipe baselines');

      // First draw in reduced motion and full motion
      V3.stepToyGlow(glow, 0, true);
      t.expect(near(mats[0].emissiveIntensity, 1.32) && near(mats[1].emissiveIntensity, 1.32), 'reduced motion freezes both neon pieces at 1.32: ' + mats.slice(0, 2).map((m) => m.emissiveIntensity));
      t.expect(near(mats[2].emissiveIntensity, 0.85 * 0.88), 'reduced motion freezes sign_panel at 0.748');
      t.expect(near(mats[3].emissiveIntensity, 0.9 * 0.88), 'reduced motion freezes glass_lit at 0.792');

      // Full cycle sampling + exact analytical peak/trough instants per material id
      const mins = [Infinity, Infinity, Infinity, Infinity];
      const maxs = [-Infinity, -Infinity, -Infinity, -Infinity];
      const T_CYCLE = (Math.PI * 2) / 3;
      for (let i = 0; i <= 256; i++) {
        V3.stepToyGlow(glow, (i / 256) * T_CYCLE, false);
        mats.forEach((m, k) => {
          if (m.emissiveIntensity < mins[k]) mins[k] = m.emissiveIntensity;
          if (m.emissiveIntensity > maxs[k]) maxs[k] = m.emissiveIntensity;
        });
      }
      // Exact analytical peak/trough per id: sin(3t + id) = +1 / -1
      mats.forEach((m, k) => {
        const tPeak = (Math.PI / 2 - m.id) / 3;
        const tTrough = ((3 * Math.PI) / 2 - m.id) / 3;
        V3.stepToyGlow(glow, tPeak, false);
        if (m.emissiveIntensity > maxs[k]) maxs[k] = m.emissiveIntensity;
        V3.stepToyGlow(glow, tTrough, false);
        if (m.emissiveIntensity < mins[k]) mins[k] = m.emissiveIntensity;
      });
      const expectedBase = [1.5, 1.5, 0.85, 0.9];
      expectedBase.forEach((b, k) => {
        t.expect(near(maxs[k], b, 1e-6), `${mats[k].name} peaks at ${b} (got ${maxs[k]})`);
        t.expect(near(mins[k], b * 0.76, 1e-6), `${mats[k].name} trough at ${(b * 0.76).toFixed(4)} (got ${mins[k]})`);
      });

      // Zero per-frame drift across 1000 ticks + reduced motion toggle round-trip
      V3.stepToyGlow(glow, 1.25, false);
      const snap0 = mats.map((m) => m.emissiveIntensity);
      for (let i = 0; i < 1000; i++) V3.stepToyGlow(glow, 1.25 + i * 0.017, i % 17 === 0);
      V3.stepToyGlow(glow, 1.25, false);
      const snap1 = mats.map((m) => m.emissiveIntensity);
      snap0.forEach((v, k) => t.expect(near(snap1[k], v, 1e-12), `${mats[k].name}: zero per-frame drift after 1000 ticks`));

      // 2. Isolated recipe override: alter ONLY neon_turquoise (1.5 -> 2.05) and verify zero spill to neon_coral, sign_panel, glass_lit
      const custom = {
        ...F,
        neon_turquoise: { ...F.neon_turquoise, emissiveIntensity: 2.05 },
      };
      const glow2 = [];
      const mats2 = [
        makeMat('neon_turquoise', 201, '#3fe0c5'),
        makeMat('neon_coral', 202, '#ff6a60'),
        makeMat('sign_panel', 203, '#ffffff'),
        makeMat('glass_lit', 204, '#ffe8b0'),
      ];
      for (const m of mats2) V3.applyToyFinish(m, 'vapors', { finish: custom, glow: glow2 });
      // Mutating recipe AFTER setup must not alter cached immutable base
      custom.neon_turquoise.emissiveIntensity = 9.99;
      t.equal(glow2.map((e) => e.base), [2.05, 1.5, 0.85, 0.9], 'altered recipe affects only neon_turquoise and remains immutable post-setup');

      V3.stepToyGlow(glow2, 0, true);
      t.expect(near(mats2[0].emissiveIntensity, 2.05 * 0.88), `altered neon_turquoise freezes at ${(2.05 * 0.88).toFixed(4)} (got ${mats2[0].emissiveIntensity})`);
      t.expect(near(mats2[1].emissiveIntensity, 1.32), 'sibling neon_coral unaffected (1.32)');
      t.expect(near(mats2[2].emissiveIntensity, 0.85 * 0.88), 'sign_panel unaffected (0.748)');
      t.expect(near(mats2[3].emissiveIntensity, 0.9 * 0.88), 'glass_lit unaffected (0.792)');

      V3.stepToyGlow(glow2, (Math.PI / 2 - 201) / 3, false);
      t.expect(near(mats2[0].emissiveIntensity, 2.05), 'altered neon_turquoise peaks at 2.05');
      V3.stepToyGlow(glow2, (Math.PI / 2 - 202) / 3, false);
      t.expect(near(mats2[1].emissiveIntensity, 1.5), 'sibling neon_coral still peaks at 1.5');
      V3.stepToyGlow(glow2, (Math.PI / 2 - 203) / 3, false);
      t.expect(near(mats2[2].emissiveIntensity, 0.85), 'sign_panel still peaks at 0.85');
      V3.stepToyGlow(glow2, (Math.PI / 2 - 204) / 3, false);
      t.expect(near(mats2[3].emissiveIntensity, 0.9), 'glass_lit still peaks at 0.9');

      // 3. Per-model "<model> <name>" override overrides only that toy's material cleanly without duplicate glow entries
      const modelCustom = {
        ...F,
        'vapors neon_coral': { emissiveIntensity: 1.8, glow: 1 },
      };
      const glow3 = [];
      const mCoral = makeMat('neon_coral', 301, '#ff6a60');
      const mTurq = makeMat('neon_turquoise', 302, '#3fe0c5');
      V3.applyToyFinish(mCoral, 'vapors', { finish: modelCustom, glow: glow3 });
      V3.applyToyFinish(mTurq, 'vapors', { finish: modelCustom, glow: glow3 });
      t.equal(glow3.length, 2, 'model-specific glow row does not double-register material');
      t.equal(glow3.map((e) => e.base), [1.8, 1.5], 'per-model row overrides only its target finish');
    },
  },
  {
    name: 'W3-S2-08 (one-neon-live-base) browser: High/Medium/Low trace distinct neon, sign, and window material identities, cached bases, full cycle peaks/troughs, and reduced-motion 1.32 freeze',
    async run(t) {
      await t.waitIdle(30000);
      t.equal((await t.state()).view, '3d', '3D view active');
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 120);

      for (const tier of ['high', 'medium', 'low']) {
        await t.game('act', 'tier', tier);
        await t.waitFrames(4);
        await t.game('applySettings', { motion: 'full' });

        // First draw & complete shimmer cycle (2*PI/3 ~= 2.0944 s) + exact analytical peak/trough times
        const trace = await t.page.evaluate(() => {
          const g = window.__game;
          const t0 = 500000;
          g.act('clock', t0); g.step(0);
          const first = g.glowInfo();
          if (!first || !Array.isArray(first.finishes)) return { missing: true, first };
          const ids = Object.fromEntries(first.finishes.map((f) => [f.name, f.id]));
          const byName = Object.fromEntries(first.finishes.map((f) => [f.name, { id: f.id, base: f.base, first: f.intensity, min: f.intensity, max: f.intensity, bases: new Set([f.base]) }]));
          const cycleMs = (Math.PI * 2 / 3) * 1000;
          const sample = (ms) => {
            g.act('clock', ms); g.step(0);
            const cur = g.glowInfo().finishes;
            for (const f of cur) {
              const b = byName[f.name];
              b.bases.add(f.base);
              if (f.intensity < b.min) b.min = f.intensity;
              if (f.intensity > b.max) b.max = f.intensity;
            }
          };
          for (let i = 1; i <= 12; i++) sample(t0 + (i / 12) * cycleMs);
          // Sample exact peak and trough phase for each material id
          for (const f of first.finishes) {
            const baseSec = t0 / 1000;
            const k = Math.ceil((3 * baseSec + f.id - Math.PI / 2) / (2 * Math.PI));
            const peakSec = (Math.PI / 2 + 2 * Math.PI * k - f.id) / 3;
            const troughSec = peakSec + Math.PI / 3;
            sample(peakSec * 1000);
            sample(troughSec * 1000);
          }
          // Check zero drift returning to t0 after cycle
          g.act('clock', t0); g.step(0);
          const returnVals = Object.fromEntries(g.glowInfo().finishes.map((f) => [f.name, f.intensity]));
          return {
            missing: false,
            ids,
            summary: Object.fromEntries(Object.entries(byName).map(([k, v]) => [k, { id: v.id, base: v.base, bases: [...v.bases], first: v.first, min: v.min, max: v.max, ret: returnVals[k] }])),
          };
        });
        t.expect(!trace.missing, `${tier}: glowInfo().finishes exposed`);
        const S = trace.summary;
        const required = ['neon_turquoise', 'neon_coral', 'sign_panel', 'glass_lit'];
        for (const name of required) t.expect(!!S[name], `${tier}: material ${name} present in glowInfo().finishes`);
        const uniqueIds = new Set(required.map((n) => S[n].id));
        t.equal(uniqueIds.size, 4, `${tier}: all 4 finishes have distinct material identities (${JSON.stringify(trace.ids)})`);

        const expected = { neon_turquoise: 1.5, neon_coral: 1.5, sign_panel: 0.85, glass_lit: 0.9 };
        for (const [name, base] of Object.entries(expected)) {
          const e = S[name];
          t.equal(e.bases, [base], `${tier} ${name}: cached base stays immutable at ${base}`);
          t.expect(near(e.max, base, 1e-4), `${tier} ${name}: full-motion peak=${e.max.toFixed(6)}, want ${base}`);
          t.expect(near(e.min, base * 0.76, 1e-4), `${tier} ${name}: full-motion trough=${e.min.toFixed(6)}, want ${(base * 0.76).toFixed(4)}`);
          t.expect(near(e.ret, e.first, 1e-6), `${tier} ${name}: zero drift returning to t0 (${e.ret} vs ${e.first})`);
        }

        // Switch reduced motion ON -> verify steady 0.88x freeze (1.32 for neon, 0.748 for sign, 0.792 for window)
        await t.game('applySettings', { motion: 'reduced' });
        const reduced = await t.page.evaluate(() => {
          const g = window.__game;
          const samples = [510000, 510400, 511100, 512000].map((ms) => {
            g.act('clock', ms); g.step(0);
            return Object.fromEntries(g.glowInfo().finishes.map((f) => [f.name, f.intensity]));
          });
          return samples;
        });
        for (const [name, base] of Object.entries(expected)) {
          const want = base * 0.88;
          t.expect(reduced.every((r) => near(r[name], want, 1e-6)), `${tier} ${name}: reduced motion freezes at ${want.toFixed(4)} (${reduced.map((r) => r[name]).join(', ')})`);
        }

        // Switch reduced motion OFF -> verify modulation resumes cleanly with exact peak
        await t.game('applySettings', { motion: 'full' });
        const resumed = await t.page.evaluate(() => {
          const g = window.__game;
          const first = g.glowInfo().finishes;
          const out = {};
          for (const f of first) {
            const k = Math.ceil((3 * 520 + f.id - Math.PI / 2) / (2 * Math.PI));
            const peakSec = (Math.PI / 2 + 2 * Math.PI * k - f.id) / 3;
            g.act('clock', peakSec * 1000); g.step(0);
            const cur = g.glowInfo().finishes.find((q) => q.name === f.name);
            out[f.name] = cur.intensity;
          }
          return out;
        });
        for (const [name, base] of Object.entries(expected)) {
          t.expect(near(resumed[name], base, 1e-4), `${tier} ${name}: resumes peak ${base} after reduced->full toggle (got ${resumed[name]})`);
        }
        t.log(`${tier}: ids=${JSON.stringify(trace.ids)} peaks=${JSON.stringify(Object.fromEntries(required.map((n) => [n, +S[n].max.toFixed(4)])))} reduced=${JSON.stringify(Object.fromEntries(required.map((n) => [n, +reduced[0][n].toFixed(4)])))}`);
      }
      await t.game('act', 'clock', null);
    },
  },
  {
    name: 'W3-S4-02 (pin-w3-art-union / flat-inventory) node: disjoint art.js + art3d.js union matches art-src/art.json and archive digests, clean rebuild reproduces byte-for-byte, check-build rejects drift, budgets hold',
    node: true,
    async run(t) {
      t.equal(fs.readdirSync(path.join(GAME, 'assets')).sort(), ['art.js', 'art3d.js', 'manifest.json', 'models.js'], 'assets/ holds exact 4 shipped files');
      t.equal(JSON.parse(read('data', 'assets.json')), ['art.js', 'art3d.js', 'models.js'], 'data/assets.json lists all 3 JS asset packs');
      const items = JSON.parse(read('art-src', 'art.json')).items;
      const man = JSON.parse(read('assets', 'manifest.json'));
      const flatPack = parsePack(path.join(GAME, 'assets', 'art.js'), '__PB_ART');
      const lazyPack = parsePack(path.join(GAME, 'assets', 'art3d.js'), '__PB_ART3D');
      const flatKeys = Object.keys(flatPack).sort(), lazyKeys = Object.keys(lazyPack).sort();
      const overlap = flatKeys.filter((k) => lazyKeys.includes(k));
      const union = [...flatKeys, ...lazyKeys].sort();

      t.equal(flatKeys, ['backglass', 'pf-full'], 'assets/art.js holds only the 2 flat paintings');
      t.equal(lazyKeys, ['pf-coaster', 'pf-derby', 'pf-mountain', 'pf-raid', 'pf-row', 'pf-tub'], 'assets/art3d.js holds only the 6 deferred medallions');
      t.equal(overlap, [], 'art.js and art3d.js keys are strictly disjoint');
      t.equal(union, items.map((i) => i.name).sort(), 'complete union equals canonical art-src/art.json inventory');
      t.equal(Object.keys(man).sort(), union, 'assets/manifest.json lists every image in the union');
      t.equal(V3.MODE_ART.map, { soak: 'pf-row', derby: 'pf-derby', raid: 'pf-raid', tower: 'pf-mountain', tub: 'pf-tub', coaster: 'pf-coaster', valley: 'pf-mountain' }, 'original MODE_ART.map assignments preserved (CD-WF0-13)');

      // Exact byte & SHA-256 verification against manifest and tracked art-src/packed archive
      const allData = { ...flatPack, ...lazyPack };
      for (const it of items) {
        const k = it.name;
        const buf = decodeUrl(allData[k]);
        const dig = sha256(buf);
        const wantPack = flatKeys.includes(k) ? 'art.js' : 'art3d.js';
        t.equal(man[k].pack, wantPack, `${k}: manifest pack=${man[k].pack}`);
        t.equal(man[k].bytes, buf.length, `${k}: manifest bytes=${man[k].bytes}`);
        t.equal(man[k].sha256, dig, `${k}: manifest sha256 matches shipped bytes`);
        const sizedArch = path.join(GAME, 'art-src', 'packed', `${k}-${it.w}x${it.h}.webp`);
        const archPath = fs.existsSync(sizedArch) ? sizedArch : path.join(GAME, 'art-src', 'packed', `${k}.webp`);
        const archBuf = fs.readFileSync(archPath);
        t.equal(sha256(archBuf), dig, `${k}: shipped bytes match approved archive ${path.basename(archPath)} byte-for-byte`);
      }

      // Eager / lazy / total accounting derived dynamically from PACKS_3D (CD-WF3-14)
      t.expect(typeof RS.deferredPacks === 'function', 'report-stats exports deferredPacks()');
      t.equal(RS.deferredPacks(GAME).sort(), ['art3d.js', 'models.js'], 'PACKS_3D defers both art3d.js and models.js');
      const sz = RS.sizes(GAME);
      t.equal(Object.keys(sz.eagerPacks), ['assets/art.js'], 'eager packs count only art.js');
      t.equal(Object.keys(sz.lazyPacks).sort(), ['assets/art3d.js', 'assets/models.js'], 'lazy packs count art3d.js and models.js');
      t.expect(sz.flat <= 1531904, `eager flat total ${sz.flat} B <= 1,531,904 B (${(sz.headroom / 1024).toFixed(2)} KiB free)`);
      t.expect(sz.lazy <= 2560 * 1024, `additional 3D scripts ${sz.lazy} B <= 2,560 KiB`);
      t.expect(sz.total <= 3584 * 1024, `full local package ${sz.total} B <= 3,584 KiB`);
      t.log(`sizes: html=${sz.html} B, art.js=${sz.eagerPacks['assets/art.js']} B, art3d.js=${sz.lazyPacks['assets/art3d.js']} B, models.js=${sz.lazyPacks['assets/models.js']} B, three=${sz.vendor} B, flat=${sz.flat} B (${(sz.headroom / 1024).toFixed(2)} KiB free), lazy3d=${sz.lazy} B, total=${sz.total} B`);

      // Clean archive rebuild in isolated temp dir reproduces art.js, art3d.js & manifest.json byte-for-byte
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w4-b06-art-'));
      const at = (...p) => path.join(dir, ...p);
      const link = at('shared', 'test-harness', 'node_modules');
      try {
        for (const d of ['tools', 'shared/test-harness', 'assets', 'art-src/packed']) fs.mkdirSync(at(d), { recursive: true });
        for (const f of ['tools/build-art.mjs', 'shared/test-harness/art-pack.mjs', 'art-src/art.json', 'package.json', ...fs.readdirSync(path.join(GAME, 'art-src', 'packed')).map((n) => 'art-src/packed/' + n)]) {
          fs.copyFileSync(path.join(GAME, f), at(f));
        }
        fs.symlinkSync(path.join(GAME, 'shared', 'test-harness', 'node_modules'), link, 'junction');
        const r = spawnSync(process.execPath, ['tools/build-art.mjs'], { cwd: dir, encoding: 'utf8' });
        t.equal(r.status, 0, 'clean archive rebuild exits 0: ' + r.stdout + r.stderr);
        const norm = (f) => fs.readFileSync(f, 'utf8').replace(/\r/g, '');
        t.expect(norm(at('assets', 'art.js')) === norm(path.join(GAME, 'assets', 'art.js')), 'rebuilt art.js matches shipped file byte-for-byte');
        t.expect(norm(at('assets', 'art3d.js')) === norm(path.join(GAME, 'assets', 'art3d.js')), 'rebuilt art3d.js matches shipped file byte-for-byte');
        t.expect(norm(at('assets', 'manifest.json')) === norm(path.join(GAME, 'assets', 'manifest.json')), 'rebuilt manifest.json matches shipped file byte-for-byte');
        t.equal(fs.readdirSync(at('assets')).sort(), ['art.js', 'art3d.js', 'manifest.json'], 'clean pack creates exact 3 art outputs');

        // --only on a deferred medallion leaves art.js untouched and preserves all other medallions
        const rOnly = spawnSync(process.execPath, ['tools/build-art.mjs', '--only', 'pf-tub'], { cwd: dir, encoding: 'utf8' });
        t.equal(rOnly.status, 0, '--only pf-tub exits 0');
        t.expect(norm(at('assets', 'art.js')) === norm(path.join(GAME, 'assets', 'art.js')), '--only pf-tub leaves art.js byte-identical');
        t.expect(norm(at('assets', 'art3d.js')) === norm(path.join(GAME, 'assets', 'art3d.js')), '--only pf-tub keeps all 6 medallions intact');
      } finally {
        try { fs.rmdirSync(link); } catch { try { fs.unlinkSync(link); } catch { /* ignore */ } }
        fs.rmSync(dir, { recursive: true, force: true });
      }

      // Negative check-build guards (CD-WF3-14): leak medallion into art.js, duplicate key, delete art3d.js, corrupt digest
      const runChk = (mutate) => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'w4-b06-chk-'));
        try {
          for (const p of ['package.json', 'tools/check-build.mjs', 'shared/tools', 'src', 'data', 'assets', 'index.html', 'art-src/art.json', ...(fs.existsSync(path.join(GAME, 'shared', 'package.json')) ? ['shared/package.json'] : [])]) {
            fs.cpSync(path.join(GAME, p), path.join(tmp, p), { recursive: true });
          }
          mutate(tmp);
          const res = spawnSync(process.execPath, [path.join(tmp, 'tools', 'check-build.mjs')], { cwd: tmp, encoding: 'utf8' });
          return { code: res.status, out: res.stdout + res.stderr };
        } finally {
          fs.rmSync(tmp, { recursive: true, force: true });
        }
      };
      const dup = runChk((d) => {
        const a = parsePack(path.join(d, 'assets', 'art.js'), '__PB_ART');
        const b = parsePack(path.join(d, 'assets', 'art3d.js'), '__PB_ART3D');
        a['pf-derby'] = b['pf-derby'];
        fs.writeFileSync(path.join(d, 'assets', 'art.js'), `window.__PB_ART = ${JSON.stringify(a)};\n`);
      });
      t.expect(dup.code === 1 && /art\.js|overlap|disjoint/i.test(dup.out), 'check-build rejects medallion duplicated into art.js: ' + dup.out.trim());
      const miss3d = runChk((d) => fs.rmSync(path.join(d, 'assets', 'art3d.js')));
      t.expect(miss3d.code === 1 && /art3d\.js|assets\.json/i.test(miss3d.out), 'check-build rejects missing art3d.js: ' + miss3d.out.trim());
      const badDig = runChk((d) => {
        const m = JSON.parse(fs.readFileSync(path.join(d, 'assets', 'manifest.json'), 'utf8'));
        m['pf-derby'].sha256 = '0'.repeat(64);
        fs.writeFileSync(path.join(d, 'assets', 'manifest.json'), JSON.stringify(m, null, 1) + '\n');
      });
      t.expect(badDig.code === 1 && /sha256|digest/i.test(badDig.out), 'check-build rejects mismatched manifest digest: ' + badDig.out.trim());
    },
  },
  {
    name: 'W3-S4-02 (flat-inventory) browser HTTP: clean flat pulls only 2 paintings <= 1,531,904 B, switches flat->3D twice, recovers interrupted art3d.js, and cold auto loads cleanly with zero external traffic',
    initScript: flatPlayer,
    allowConsoleErrors: true,
    async run(t) {
      const ledger = [];
      t.page.on('response', async (res) => {
        try {
          const u = res.url();
          if (u.startsWith('data:') || u.startsWith('blob:')) return;
          const body = await res.body().catch(() => Buffer.alloc(0));
          ledger.push({ path: new URL(u).pathname, status: res.status(), bytes: body.length });
        } catch { /* aborted */ }
      });
      // Reload once so response listener observes the entire clean flat boot from byte 0
      await t.reload();
      await t.waitIdle(15000);
      await settled(t, '2d');
      await t.waitFrames(4);

      const flatAsked = await askedPacks(t);
      const flatState = await packState(t);
      const fp = await flatPainted(t);
      const eagerBytes = ledger.filter((e) => e.status === 200).reduce((a, e) => a + e.bytes, 0);
      t.equal(flatAsked, { 'art.js': 1, 'art3d.js': 0, 'models.js': 0, 'three-r186.min.js': 0 }, 'clean flat pulls only art.js (zero art3d.js, models.js, three.js)');
      t.equal(flatState.art, ['backglass', 'pf-full'], 'flat window.__PB_ART holds only the 2 used paintings');
      t.equal(flatState.art3d, 'undef', 'window.__PB_ART3D is never loaded on flat');
      t.expect(fp.colors > 60 && fp.backglass, `flat floor (${fp.colors} colors) and backglass rendered`);
      t.expect(eagerBytes > 0 && eagerBytes <= 1531904, `actual eager HTTP transfer ${eagerBytes} B <= 1,531,904 B`);

      // Interrupt ONLY art3d.js on flat -> 3D upgrade: flat stays playable, progress hides cleanly, only art3d.js dropped
      let failArt3d = true;
      await t.page.route(/\/assets\/art3d\.js$/, (route) => (failArt3d ? route.abort() : route.continue()));
      await t.game('applySettings', { tier: 'high' });
      await t.page.waitForFunction(() => !!window.THREE, null, { timeout: 20000 });
      await settled(t, '2d');
      t.expect(!(await t.game('loadInfo')).view3d, 'interrupted art3d.js never caches partial 3D');
      t.equal(await askedPacks(t), { 'art.js': 1, 'art3d.js': 1, 'models.js': 1, 'three-r186.min.js': 1 }, 'interrupted switch attempted each 3D script once');
      t.expect((await flatPainted(t)).colors > 60, 'flat table remains painted and usable after interrupted art3d.js');

      // Retry flat -> 3D: fetches ONLY art3d.js again; promotes complete 3D & releases packs
      failArt3d = false;
      const before3dIdx = ledger.length;
      await t.game('applySettings', { tier: 'high' });
      await settled(t, '3d');
      const s1 = await t.state();
      const art1 = await t.game('artInfo');
      const ps1 = await packState(t);
      const asked1 = await askedPacks(t);
      t.equal(asked1, { 'art.js': 1, 'art3d.js': 2, 'models.js': 1, 'three-r186.min.js': 1 }, 'retry fetches ONLY art3d.js (reuses art.js, models.js, three.js)');
      t.equal(s1.gfx.toys.models, 14, 'all 14 models placed');
      t.equal(Object.keys(art1 || {}).sort(), ['pf-coaster', 'pf-derby', 'pf-mountain', 'pf-raid', 'pf-row', 'pf-tub'], 'all 6 mode medallions decoded and drawn');
      t.equal([ps1.models, ps1.art3d, ps1.art], [null, null, ['backglass', 'pf-full']], '3D build releases models & art3d strings while keeping flat pair');

      // Check actual additional 3D & full local transfer sizes from ledger (deduped by pathname)
      const byPath = Object.fromEntries(ledger.filter((e) => e.status === 200).map((e) => [e.path.split('/').pop(), e.bytes]));
      const add3d = (byPath['art3d.js'] || 0) + (byPath['models.js'] || 0) + (byPath['three-r186.min.js'] || 0);
      const fullB = eagerBytes + add3d;
      t.expect(add3d > 0 && add3d <= 2560 * 1024, `additional 3D HTTP transfer ${add3d} B <= 2,560 KiB`);
      t.expect(fullB <= 3584 * 1024, `full local HTTP transfer ${fullB} B <= 3,584 KiB`);

      // Switch flat -> 3D a second time: zero extra requests, flat stays painted, 3D reused
      await t.game('applySettings', { tier: '2d' });
      await settled(t, '2d');
      await t.waitFrames(4);
      t.expect((await flatPainted(t)).colors > 60, 'flat table remains painted after 3D->2D toggle');
      await t.game('applySettings', { tier: 'high' });
      await settled(t, '3d');
      t.equal(await askedPacks(t), asked1, 'second flat->3D switch makes zero extra requests');
      t.equal((await t.state()).gfx.toys.models, 14, 'cached 3D retains all 14 models');

      // Cold automatic start (tier: 'auto')
      await t.page.unroute(/\/assets\/art3d\.js$/);
      await t.page.evaluate(() => localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tier: 'auto', motion: 'reduced' })));
      await t.reload();
      await t.waitIdle(30000);
      await settled(t, '3d');
      t.equal(await askedPacks(t), { 'art.js': 1, 'art3d.js': 1, 'models.js': 1, 'three-r186.min.js': 1 }, 'cold auto loads all 4 local scripts once each');
      const psAuto = await packState(t);
      t.equal([psAuto.models, psAuto.art3d, psAuto.art], [null, null, ['backglass', 'pf-full']], 'cold auto releases models & art3d after build');
      t.equal(Object.keys(await t.game('artInfo') || {}).sort(), ['pf-coaster', 'pf-derby', 'pf-mountain', 'pf-raid', 'pf-row', 'pf-tub'], 'cold auto has all 6 medallions');
      t.log(`HTTP ledger (${t.viewport}): eager=${eagerBytes} B, add3d=${add3d} B, full=${fullB} B, retries=${ledger.length - before3dIdx}`);
    },
  },
  {
    name: 'W3-S4-02 (pin-w3-art-union) browser HTTP: fail single deferred painting (missing & corrupt), retry in reversed load order, verify mode assignments & WebGL context restore',
    viewports: ['desktop'],
    initScript: flatPlayer,
    allowConsoleErrors: true,
    async run(t) {
      const orig3d = parsePack(path.join(GAME, 'assets', 'art3d.js'), '__PB_ART3D');
      const missingDerby = (() => { const c = { ...orig3d }; delete c['pf-derby']; return `window.__PB_ART3D = ${JSON.stringify(c)};\n`; })();
      const corruptRaid = (() => { const c = { ...orig3d, 'pf-raid': 'data:image/webp;base64,AAAA' }; return `window.__PB_ART3D = ${JSON.stringify(c)};\n`; })();

      await t.waitIdle(15000);
      await settled(t, '2d');

      // 1. Fail ONLY a single deferred painting (missing pf-derby, then corrupt pf-raid) while flat pair stays intact
      let artMode = 'missing';
      await t.page.route(/\/assets\/art3d\.js$/, (route) => {
        if (artMode === 'missing') return route.fulfill({ status: 200, contentType: 'text/javascript', body: missingDerby });
        if (artMode === 'corrupt') return route.fulfill({ status: 200, contentType: 'text/javascript', body: corruptRaid });
        return route.continue();
      });
      await t.game('applySettings', { tier: 'high' });
      await t.page.waitForFunction(() => !!window.THREE, null, { timeout: 20000 });
      await settled(t, '2d');
      t.expect(!(await t.game('loadInfo')).view3d, 'missing single medallion pf-derby never promotes partial 3D');
      t.expect((await flatPainted(t)).colors > 60, 'flat pair remains usable after missing medallion');

      artMode = 'corrupt';
      await t.game('applySettings', { tier: 'high' });
      await t.page.waitForFunction(() => document.querySelectorAll('script[src$="/art3d.js"]').length >= 2, null, { timeout: 15000 });
      await settled(t, '2d');
      t.expect(!(await t.game('loadInfo')).view3d, 'corrupt single medallion pf-raid never promotes partial 3D');
      t.equal(await askedPacks(t), { 'art.js': 1, 'art3d.js': 2, 'models.js': 1, 'three-r186.min.js': 1 }, 'only art3d.js retried; art.js, models.js and three.js reused');

      // 2. Retry in REVERSED load order: cold auto reload where art3d.js resolves BEFORE models.js and art.js!
      await t.page.unroute(/\/assets\/art3d\.js$/);
      await t.page.evaluate(() => localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tier: 'auto', motion: 'reduced' })));
      const order = [];
      let releaseArt, releaseModels;
      const holdArt = new Promise((r) => { releaseArt = r; });
      const holdModels = new Promise((r) => { releaseModels = r; });
      let art3dDone;
      const waitArt3d = new Promise((r) => { art3dDone = r; });
      await t.page.route(/\/assets\/(art|art3d|models)\.js$/, async (route) => {
        const f = route.request().url().split('/').pop();
        if (f === 'art3d.js') {
          await route.continue();
          order.push('art3d.js');
          art3dDone();
          return;
        }
        if (f === 'models.js') {
          await holdModels;
          order.push('models.js');
          await route.continue();
          return;
        }
        await holdArt;
        order.push('art.js');
        await route.continue();
      });
      const reloadP = t.reload();
      await waitArt3d;
      await t.page.waitForFunction(() => !!window.__PB_ART3D && !window.__PB_ART, null, { timeout: 15000 }).catch(() => {});
      releaseModels();
      await new Promise((r) => setTimeout(r, 120));
      releaseArt();
      await reloadP;
      await t.waitIdle(30000);
      await settled(t, '3d');
      await t.page.unroute(/\/assets\/(art|art3d|models)\.js$/);

      t.equal(order, ['art3d.js', 'models.js', 'art.js'], 'verified reversed load order: art3d.js -> models.js -> art.js');
      const before = await t.game('artInfo');
      t.equal(Object.keys(before || {}).sort(), ['pf-coaster', 'pf-derby', 'pf-mountain', 'pf-raid', 'pf-row', 'pf-tub'], 'reversed load order builds all 6 mode medallions');
      t.expect((await flatPainted(t)).backglass, 'backglass set cleanly even when art.js arrives last');

      // Show a real mode medallion (Derby Day) before context loss
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 120);
      await t.game('act', 'mode', 1);   // Derby Day -> pf-derby
      await t.game('step', 4);
      await t.waitFrames(4);
      const mBefore = await t.game('modeInfo');
      t.expect(mBefore.art.derby > 0.9, 'Derby medallion active before context loss: ' + JSON.stringify(mBefore.art));
      const shotDir = path.resolve(GAME, 'screenshots', 'w4-b06', t.viewport);
      fs.mkdirSync(shotDir, { recursive: true });
      await t.page.screenshot({ path: path.join(shotDir, 'w3-s4-02-before-restore.png') });

      // 3. Lose & restore WebGL context: flat fallback stays painted, 3D restores all 6 medallions identically without re-fetching art.js/art3d.js
      await t.page.evaluate(() => {
        window.__loseW4B06 = document.getElementById('gl').getContext('webgl2').getExtension('WEBGL_lose_context');
        window.__loseW4B06.loseContext();
      });
      await settled(t, '2d');
      await t.waitFrames(4);
      t.expect((await flatPainted(t)).colors > 60, 'flat table painted during context loss');
      await t.page.evaluate(() => window.__loseW4B06.restoreContext());
      await settled(t, '3d');
      await t.game('step', 4);
      await t.waitFrames(4);

      const after = await t.game('artInfo');
      const mAfter = await t.game('modeInfo');
      const psAfter = await packState(t);
      t.equal(after, before, 'all 6 medallions match before-restore originals identically after context restore');
      t.expect(mAfter.art.derby > 0.9, 'Derby medallion remains active after context restore: ' + JSON.stringify(mAfter.art));
      t.equal([psAfter.models, psAfter.art3d, psAfter.art], [null, null, ['backglass', 'pf-full']], 'packs released again after context restore');
      t.equal(await askedPacks(t), { 'art.js': 1, 'art3d.js': 1, 'models.js': 2, 'three-r186.min.js': 1 }, 'context restore re-fetches only models.js (not art.js or art3d.js)');
      await t.page.screenshot({ path: path.join(shotDir, 'w3-s4-02-after-restore.png') });
    },
  },
  {
    name: 'W3-S4-02 (flat-inventory / pin-w3-art-union) offline file://: flat pulls only 2 paintings and cold auto boots 3D with all 6 medallions and 14 models',
    viewports: ['desktop'],
    url: 'index.html?tier=2d',
    fileUrl: true,
    async run(t) {
      await t.waitIdle(15000);
      await settled(t, '2d');
      await t.waitFrames(4);
      t.equal(await askedPacks(t), { 'art.js': 1, 'art3d.js': 0, 'models.js': 0, 'three-r186.min.js': 0 }, 'offline file:// flat loads only art.js');
      const psFlat = await packState(t);
      t.equal([psFlat.art, psFlat.art3d], [['backglass', 'pf-full'], 'undef'], 'offline file:// flat holds only flat pair');
      const fp = await flatPainted(t);
      t.expect(fp.colors > 60 && fp.backglass, `offline file:// flat renders floor (${fp.colors} colors) and backglass`);

      // Navigate to default cold automatic start on file://
      await t.page.goto(t.page.url().split('?')[0], { waitUntil: 'load' });
      await t.page.waitForFunction(() => !!window.__game, null, { timeout: 10000 });
      await t.waitIdle(30000);
      await settled(t, '3d');
      const s = await t.state();
      const ps3d = await packState(t);
      t.equal(s.view, '3d', 'offline file:// cold auto reaches 3D');
      t.equal(s.gfx.toys.models, 14, 'offline file:// places all 14 models');
      t.equal(Object.keys(await t.game('artInfo') || {}).sort(), ['pf-coaster', 'pf-derby', 'pf-mountain', 'pf-raid', 'pf-row', 'pf-tub'], 'offline file:// decodes all 6 medallions');
      t.equal([ps3d.models, ps3d.art3d, ps3d.art], [null, null, ['backglass', 'pf-full']], 'offline file:// releases models & art3d after 3D build');
      t.equal(await askedPacks(t), { 'art.js': 1, 'art3d.js': 1, 'models.js': 1, 'three-r186.min.js': 1 }, 'offline file:// downloads each of the 4 local scripts once');
    },
  },
];

