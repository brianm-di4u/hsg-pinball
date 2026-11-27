// Pipeline wave 4, batch W4-B06: WF-3 materials and lighting.
// W3-S2-05: the dead materials M.woodTop and M.plasticRed are gone, and the table's lighting (exposure, room reflection, sky, key and rim
//           lights, GI fill, flashers and their glow, bloom, insert gain, sling glow, moods) is read from one exported LIGHTING_SPEC, at the
//           numbers it had inline before; ANGLE's upstream warning X4122 is documented beside it (CD-WF3-06).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIGHTING_SPEC, BLOOM, LAMP_GAIN, SLING_GLOW } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');
const near = (a, b, e = 1e-3) => Math.abs(a - b) <= e;

// the lights as they were written inline before W3-S2-05 (view3d.js on f9c747f): a refactor that moves them must leave every one as it was
const OLD = { exposure: 1, env: 0.32, sky: '#9fb4ff', hemi: { high: 0.42, medium: 0.42, low: 0.85 }, key: 1.35, rim: 0.25, gi: { high: [1320, 1320, 1320, 1320], medium: [2640, 2640], low: [] } };

export const tests = [
  {
    name: 'W3-S2-05 one LIGHTING_SPEC holds the table\'s lighting at the numbers it had inline; BLOOM, LAMP_GAIN and SLING_GLOW are its own entries',
    node: true,
    async run(t) {
      const L = LIGHTING_SPEC;
      t.equal(Object.keys(L), ['exposure', 'env', 'hemi', 'key', 'rim', 'gi', 'flasher', 'bloom', 'lamp', 'sling', 'mood'], 'what it holds');
      t.expect(BLOOM === L.bloom && LAMP_GAIN === L.lamp && SLING_GLOW === L.sling, 'the older names are the same objects, not copies');
      t.equal(L.bloom, { strength: 0.48, radius: 0.3, threshold: 1.25 }, 'bloom (W3-S2-02)');
      t.equal(L.lamp, { floor: 0.1, shot: 2.9, row: 1.8, wizard: 1.5, ldr: [0.08, 0.95] }, 'insert gain (W2-S1-01)');
      t.equal(L.sling, { rest: 0.12, kick: 2.2 }, 'sling glow (W3-S2-02)');
      t.equal([L.exposure, L.env, L.hemi, L.key, L.rim], [1, 0.32, { sky: '#9fb4ff', ground: '#3a2418', intensity: 0.42, low: 0.85 }, { color: '#ffe6c4', intensity: 1.35 }, { color: '#8fb0ff', intensity: 0.25 }], 'exposure, room, sky, key and rim lights');
      t.equal(L.gi, { color: '#ffcf88', intensity: 2200, distance: 560, decay: 2, h: 110, at: [[60, 300], [420, 300], [150, 900], [330, 900]], share: 0.6, pulse: 1.25, pulseS: 0.06 }, 'the GI fill');
      t.equal(L.flasher, { color: '#ffb070', distance: 260, decay: 2, h: 70, glowH: 60, hit: { s: 0.2, light: 9000, glow: 0.85 }, big: { s: 0.26, light: 12000, glow: 0.95 }, search: { s: 0.16, light: 6500, glow: 0.65 } }, 'the flashers and their glow');
      t.equal(L.mood.fadeS, 0.6, 'a mood comes in over 0.6 s');
      t.equal(L.mood.mb, { valley: ['#b48cff', 0.35], soak: ['#5fe8d0', 0.55], arlington: ['#ffc860', 0.55] }, 'the multiball moods');
      t.equal(L.mood.mode, { soak: ['#8fe6d6', 0.75], derby: ['#ffc070', 0.75], raid: ['#ff8a8a', 0.65], tower: ['#9cc8ff', 0.75], tub: ['#7fe0e8', 0.75], coaster: ['#ff9ad6', 0.75] }, 'the mode moods');
    },
  },
  {
    name: 'W3-S2-05 the dead materials are gone, the lights, flashers and moods read LIGHTING_SPEC instead of numbers of their own, and X4122 is documented as upstream',
    node: true,
    async run(t) {
      const src = read('src', 'js', 'gfx', 'view3d.js');
      t.expect(!/woodTop|plasticRed/.test(src), 'no M.woodTop or M.plasticRed: nothing drew them');
      const at = src.indexOf('    draw(G, alpha, lampOn, interp, o) {'), draw = src.slice(at, src.indexOf('\n  return view;\n', at));
      const lights = src.slice(src.indexOf('// ------------------------------------------------------------------------------------------- lights'), src.indexOf('  applyLights();\n'));
      t.expect(at > 0 && draw.length > 8000 && lights.length > 1000, 'the draw function and the lights section');
      for (const [where, body] of [['draw', draw], ['the lights section', lights]]) {
        const inline = body.match(/'#9fb4ff'|'#ffe6c4'|'#ffcf88'|'#ffb070'|\b(?:2200|12000|9000|6500)\b|\b0\.32\b|\* 1\.35|\/ 1\.35|0\.85 : 0\.42|\/ 0\.6\)|\? 0\.26 :|MOOD_(?:MB|MODE) = \{/g);
        t.equal(inline, null, where + ' writes none of the lighting numbers itself');
      }
      t.expect(/new THREE\.HemisphereLight\(LS\.hemi\.sky, LS\.hemi\.ground, LS\.hemi\.intensity\)/.test(src) && /new THREE\.DirectionalLight\(LS\.key\.color, LS\.key\.intensity\)/.test(src), 'the sky and key lights are built from it');
      t.expect(/UnrealBloomPass\([^)]*\), BLOOM\.strength, BLOOM\.radius, BLOOM\.threshold\)/.test(src), 'the bloom pass is built from it');
      t.expect(/toneMappingExposure = LIGHTING_SPEC\.exposure/.test(src) && /environmentIntensity = LIGHTING_SPEC\.env/.test(src), 'exposure and the room reflection too');
      t.expect(/X4122/.test(src) && /CD-WF3-06/.test(src) && /0\.996094/.test(src), 'the upstream ANGLE warning X4122 is written down beside it (CD-WF3-06)');
    },
  },
  {
    name: 'W3-S2-05 in the page the lights are what they were: sky, key, rim, room and GI on High, Medium and Low at rest, and a mode\'s mood settles at its share',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const lights = async () => (await t.game('timingInfo')).visual.lights;
      for (const tier of ['high', 'medium', 'low']) {
        await t.game('act', 'tier', tier); await t.waitFrames(4);
        await t.game('newGame', { balls: 3, seed: 5 }); await t.game('pause'); await t.game('step', 241);
        const l = await lights();
        t.equal([l.exposure, l.env, l.sky, l.hemi, l.key, l.rim], [OLD.exposure, OLD.env, OLD.sky, OLD.hemi[tier], OLD.key, OLD.rim], tier + ': exposure, room, sky colour and strength, key, rim at rest');
        t.equal(l.gi, OLD.gi[tier], tier + ': the GI fill lights');
        if (tier === 'low') continue;
        await t.game('setState', { ball: { inLane: false, saveUntil: 0 } });
        await t.game('act', 'mode', 1);   // Derby: [#ffc070, 0.75]
        await t.game('step', 1); await t.game('step', 120);   // a second: past its 0.6 s fade
        const m = await lights(), v = (await t.game('timingInfo')).visual;
        t.equal(v.moodKey, 'mode:derby', tier + ': the Derby mood is on');
        t.expect(near(m.key, 1.35 * 0.75) && near(m.hemi, OLD.hemi[tier] * 0.75) && near(m.env, 0.32 * 0.75) && m.sky === '#ffc070', `${tier}: Derby's mood settles at 0.75 of the lights and its colour: key ${m.key}, sky ${m.hemi} #${m.sky}, room ${m.env}`);
        t.expect(m.gi.every((x, i) => Math.abs(x - OLD.gi[tier][i] * 0.75) <= 1), tier + ': and the GI at 0.75 of theirs: ' + m.gi);
      }
      await t.game('act', 'tier', s0.tier); await t.waitFrames(4);
    },
  },
];
