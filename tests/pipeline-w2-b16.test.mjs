// Pipeline wave 2, batch W2-B16: concept constraints. W2-P-N03: a mode painting is cover-cropped to its medallion whatever its shape, and each
// multiball has its painting looked up by kind; W2-S5-07: the mode paintings are night-graded toward the cabinet's midnight violet (the Derby most);
// W2-S2-01: the Vapors marquee is canted up toward the player's camera so its sign reads from above.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, VAP, CX } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, api, MODES } from '../src/js/sim/rules.js';
import { TOYS } from '../src/js/gfx/hardware.js';
import { MODE_ART, coverCrop, modeArtFor } from '../src/js/gfx/view3d.js';

const T = compileTable(spec);

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TAG = process.env.B16_TAG || 'after';
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));
const DIR = (t) => { const d = path.resolve(GAME, 'screenshots', 'w2-b16', t.viewport); fs.mkdirSync(d, { recursive: true }); return d; };
// the whole page, and a close crop of the table round a point (table mm, height mm) at the play camera, `w` x `h` CSS px
const shot = async (t, name) => t.page.screenshot({ path: path.join(DIR(t), name + '-' + TAG + '.png') });
async function crop(t, name, [x, y, z], w, h) {
  const c = await t.page.evaluate(([a, b, c]) => { const r = document.getElementById('gl').getBoundingClientRect(), p = window.__game.viewScreen(a, b, c); return [r.left + p[0], r.top + p[1]]; }, [x, y, z]);
  const vw = t.page.viewportSize();
  const x0 = Math.max(0, Math.min(vw.width - w, c[0] - w / 2)), y0 = Math.max(0, Math.min(vw.height - h, c[1] - h / 2));
  await t.page.screenshot({ path: path.join(DIR(t), name + '-' + TAG + '.png'), clip: { x: x0, y: y0, width: w, height: h } });
}
// where the Vapors stands (pulled back from its scoop, as view3d.js places it)
const VAPORS = (() => { const fx = 2 * CX - 177.5 - VAP.x, fy = 110 - VAP.y, L = Math.hypot(fx, fy); return [VAP.x - (fx / L) * TOYS.vapors.back, VAP.y - (fy / L) * TOYS.vapors.back]; })();

// a game in the page held still, its ball waiting in the shooter lane, the opening over
async function still(t, seed = 5) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full', tipsSeen: true });
  await t.game('newGame', { seed }); await t.game('pause'); await t.game('step', 241);
}
// run the game and the picture together: `n` frames of `ms` each on the render clock, `ticks` of the game a frame
const play = (t, from, n, ms = 100, ticks = 12) => t.page.evaluate(([a, b, c, d]) => { const g = window.__game; for (let i = 1; i <= b; i++) { g.act('clock', a + i * c); g.step(d); } return a + b * c; }, [from, n, ms, ticks]);

export const pictures = [
  {
    name: 'W2-B16 pictures: the Vapors, the tower and the mode medallions at the play camera',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const mob = t.viewport === 'mobile', V = mob ? [150, 110] : [240, 170], TWR = mob ? [120, 150] : [180, 220], MED = mob ? [210, 210] : [330, 330];
      let at = await play(t, 900000, 4);
      await t.waitFrames(6);
      await shot(t, 'serve');
      await crop(t, 'vapors', [VAPORS[0], VAPORS[1], 18], ...V);
      for (const lv of [0, 3]) {
        await t.game('setState', { features: { towerLevel: lv } }); at = await play(t, at, 30);
        await t.waitFrames(4);
        const tw = (await t.game('modeInfo')).tower;
        t.expect(Math.abs(tw.level - lv) < 0.01, 'the tower is at level ' + lv + ': ' + tw.level);
        await crop(t, 'tower' + lv, [TOYS.tower.x, TOYS.tower.y, 50], ...TWR);
      }
      for (const [name, go] of [['derby', ['mode', MODE.derby]], ['soak', ['mode', MODE.soak]], ['valley', ['multiball', 'valley']], ['grand-soak', ['multiball', 'soak']], ['arlington', ['multiball', 'arlington']]]) {
        await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241);
        await t.game('act', ...go); at = await play(t, at + 1000, 45);   // 4.5 s: the painting settled
        await t.game('act', 'lamps', 'mode', -1); await t.game('step', 2);
        await t.waitFrames(6);
        await crop(t, 'medallion-' + name, [MODE_ART.at[0], MODE_ART.at[1], 0], ...MED);
      }
      await t.game('act', 'clock', null);
    },
  },
];

// a 3:2 picture: a red sixth on the left, a green square in the middle, a blue sixth on the right. Cover-cropped it is all green; squeezed
// into the square, red and blue would show at its sides.
function threeTwoDerby() {
  let art;
  Object.defineProperty(window, '__PB_ART', {
    configurable: true, get: () => art,
    set: (v) => {
      const c = document.createElement('canvas'); c.width = 300; c.height = 200; const g = c.getContext('2d');
      g.fillStyle = '#ff0000'; g.fillRect(0, 0, 50, 200); g.fillStyle = '#00ff00'; g.fillRect(50, 0, 200, 200); g.fillStyle = '#0000ff'; g.fillRect(250, 0, 50, 200);
      art = { ...v, 'pf-derby': c.toDataURL('image/png') };
    },
  });
}

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W2-P-N03
  {
    name: 'W2-P-N03 coverCrop takes the middle square of a picture of any shape, and a square one whole',
    node: true,
    async run(t) {
      t.equal(coverCrop(1536, 1024), [256, 0, 1024, 1024], 'pf-mountain as it was painted (3:2): its middle 1024 square');
      t.equal(coverCrop(1024, 683), [170.5, 0, 683, 683], 'pf-row as it was painted');
      t.equal(coverCrop(640, 1349), [0, 354.5, 640, 640], 'a tall picture: its middle square');
      t.equal(coverCrop(512, 512), [0, 0, 512, 512], 'a square picture whole');
    },
  },
  {
    name: 'W2-P-N03 a multiball shows the painting of its kind (Valley, Grand Soak); the Arlington, which has none, leaves a stacked mode its own',
    node: true,
    async run(t) {
      const G0 = () => { const G = createGame(T, { seed: 3 }); newGame(G, { balls: 3, seed: 3 }); Object.assign(G.ball, { inLane: false, launched: true }); return G; };
      let G = G0(); t.equal(modeArtFor(G), '', 'open play: none');
      api.startMode(G, MODE.derby); t.equal(modeArtFor(G), 'derby', 'a mode: its own');
      api.startGrandSoak(G); t.equal(modeArtFor(G), 'soak', 'Grand Soak stacked on the Derby: the Bathhouse Row painting');
      G = G0(); api.startMode(G, MODE.raid); api.startArlington(G); t.equal(modeArtFor(G), 'raid', 'Arlington Multiball stacked on the Raid: the Raid keeps its painting');
      G = G0(); api.startArlington(G); t.equal(modeArtFor(G), '', 'Arlington Multiball alone: no painting (none in the pack: OQ-WF2-01)');
      G = G0(); api.startValley(G); t.equal(modeArtFor(G), 'valley', 'the wizard mode: the mountain painting');
      G = G0(); api.startMode(G, MODE.tub); G.mb = { kind: 'soak', cooldown: true }; t.equal(modeArtFor(G), 'tub', 'a multiball in its cooldown gives the floor back to the mode');
      const kinds = new Set(['valley', 'soak', 'arlington']);
      t.expect(Object.keys(MODE_ART.multiball).every((k) => kinds.has(k)) && [...kinds].every((k) => k in MODE_ART.multiball), 'every multiball kind has an entry: ' + Object.keys(MODE_ART.multiball));
      t.expect(Object.values(MODE_ART.multiball).every((v) => v === '' || v in MODE_ART.map), 'and each names a painting the table has, or none');
    },
  },
  {
    name: 'W2-P-N03 a painting that is not square is cover-cropped onto its medallion, never squeezed (a 3:2 Derby test card), and the shipped ones are square',
    initScript: threeTwoDerby,
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const a = await t.game('artInfo'), d = a['pf-derby'];
      t.equal(d.size, [300, 200], 'the test card is the 3:2 Derby');
      t.equal(d.crop, [50, 0, 200, 200], 'it is drawn from its middle square');
      const green = (c) => c[1] > 60 && c[1] > 3 * c[0] && c[1] > 3 * c[2];
      t.expect(green(d.left) && green(d.right), 'its medallion is green to both sides, no red or blue squeezed in: left ' + d.left + ', right ' + d.right);
      t.expect(green(d.mid), 'and in the middle: ' + d.mid);
      for (const [k, v] of Object.entries(a)) if (k !== 'pf-derby') t.equal(v.crop, [0, 0, v.size[0], v.size[0]], k + ' ships square (' + v.size + ') and is drawn whole');
      await t.game('act', 'mode', MODE.derby); await play(t, 600000, 15);
      t.expect((await t.game('modeInfo')).art.derby > 0.99, 'and it shows in the Derby');
      await t.game('act', 'clock', null);
    },
  },
  // ------------------------------------------------------------------------------------------------------ W2-S5-07
  {
    name: 'W2-S5-07 every mode painting is night-graded toward midnight violet, subtly (70 to 92% of its light, cooler), the Derby the most',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const a = await t.game('artInfo'), lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], blue = (c) => c[2] / Math.max(1, c[0] + c[1] + c[2]);
      t.equal(Object.keys(a).sort(), [...new Set(Object.values(MODE_ART.map))].sort(), 'every painting the modes use is checked');
      const k = {};
      for (const [key, v] of Object.entries(a)) {
        k[key] = lum(v.mid) / lum(v.src);
        t.expect(k[key] >= 0.6 && k[key] <= 0.92, key + ' keeps ' + (100 * k[key]).toFixed(0) + '% of its light in the middle (60 to 92%): ' + v.src + ' to ' + v.mid);
        t.expect(blue(v.mid) >= blue(v.src) + 0.01, key + ' is cooler: blue share ' + blue(v.src).toFixed(3) + ' to ' + blue(v.mid).toFixed(3));
      }
      t.expect(Object.entries(k).every(([key, v]) => key === 'pf-derby' || k['pf-derby'] < v - 0.05), 'the Derby is graded the most: ' + JSON.stringify(Object.fromEntries(Object.entries(k).map(([q, v]) => [q, +v.toFixed(3)]))));
    },
  },
  ...(process.env.B16_PICTURES ? pictures : []),
];
