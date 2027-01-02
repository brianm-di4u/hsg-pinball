// Pipeline wave 4 (dec12), batch W4-B06 (WF-3 modular_economy):
// W3-S2-08 (one-neon-live-base): single live neon baseline in TOY_FINISH, cached as an immutable base per glow
// material on setup, modulated cleanly over a complete shimmer cycle without per-frame drift or shared spill.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as V3 from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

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
];
