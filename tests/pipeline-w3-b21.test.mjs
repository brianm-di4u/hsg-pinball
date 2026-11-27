// Pipeline wave 3, batch W3-B21 (WF-6 technical polish). W6-S6-04 (W3-S5-04, CD-WF3-05): tools/pack-models.mjs, and so npm run verify, refuses a
// flipper that is not the bat the ball meets and a pop bumper that is not the circle it meets or stands in a ball's way. W6-S6-03 (W3-S4-04): the
// three.js bundle holds only what src/js uses (tests/m5.test.mjs AC33 checks the entry and the bundle; this checks that the 3D table still builds).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PARTS = ['tools/pack-models.mjs', 'src', 'art-src/models', 'assets/models.js'];

/** Runs tools/pack-models.mjs --check in a copy of the parts it reads, after `change` edits the copy. */
function packIn(change) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-pinball-w3-b21-'));
  try {
    for (const p of ['package.json', ...PARTS]) fs.cpSync(path.join(GAME, p), path.join(dir, p), { recursive: true });
    change(dir);
    const r = spawnSync(process.execPath, [path.join(dir, 'tools', 'pack-models.mjs'), '--check'], { cwd: dir, encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
/** Edits a GLB's JSON chunk in the copy (its binary chunk unchanged). */
function reGlb(dir, name, edit) {
  const f = path.join(dir, 'art-src', 'models', name + '.glb'), b = fs.readFileSync(f), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n));
  edit(j);
  let s = Buffer.from(JSON.stringify(j)); s = Buffer.concat([s, Buffer.alloc((4 - (s.length % 4)) % 4, 32)]);
  const head = Buffer.from(b.subarray(0, 20)); head.writeUInt32LE(s.length, 12); head.writeUInt32LE(20 + s.length + b.length - 20 - n, 8);
  fs.writeFileSync(f, Buffer.concat([head, s, b.subarray(20 + n)]));
}
const edit = (dir, rel, from, to) => { const f = path.join(dir, rel), s = fs.readFileSync(f, 'utf8'); if (!s.includes(from)) throw new Error(`${rel} has no ${from}`); fs.writeFileSync(f, s.replace(from, to)); };

export const tests = [
  {
    name: 'W6-S6-04 (CD-WF3-05) pack-models refuses a flipper that is not the bat the ball meets and a bumper that is not the circle it meets or stands in a ball\'s way',
    node: true,
    async run(t) {
      const ok = packIn(() => {});
      t.equal(ok.code, 0, 'the models as they are pass: ' + ok.out.trim());
      const longer = packIn((d) => reGlb(d, 'flipper', (j) => { j.nodes.find((q) => q.name === 'flipper').translation = [0.003, 0, 0]; }));
      t.expect(longer.code === 1 && /flipper: its rubber spans/.test(longer.out) && /flipper: it stands 3\.\d+ mm outside the bat/.test(longer.out), 'a flipper 3 mm past its tip: ' + longer.out.trim());
      const physics = packIn((d) => edit(d, 'src/js/sim/table-spa-city.js', 'const FLIP = { len: 87,', 'const FLIP = { len: 90,'));
      t.expect(physics.code === 1 && /the bat is -13\.\.96\.5/.test(physics.out), 'a bat the physics makes 3 mm longer than the model: ' + physics.out.trim());
      const wide = packIn((d) => reGlb(d, 'bumper', (j) => { j.nodes.find((q) => q.name === 'bumper_static').translation = [0.003, 0, 0]; }));
      t.expect(wide.code === 1 && /bumper: its cap is 28\.\d+ mm round/.test(wide.out), 'a bumper 3 mm off its circle: ' + wide.out.trim());
      const off = packIn((d) => reGlb(d, 'bumper', (j) => { j.nodes.find((q) => q.name === 'bumper_static').translation = [0.008, 0, 0]; }));
      t.expect(off.code === 1 && /bumper: it reaches \d+\.\d+ mm into a ball touching its 25 mm circle/.test(off.out), 'a bumper 8 mm off its circle, its base in a ball\'s way: ' + off.out.trim());
      const small = packIn((d) => reGlb(d, 'bumper', (j) => { j.nodes.find((q) => q.name === 'bumper_static').translation = [0, -0.04, 0]; }));
      t.expect(small.code === 1 && /bumper: at a ball's height/.test(small.out), 'a bumper sunk 40 mm into the floor, its cap still 25 mm round: ' + small.out.trim());
    },
  },
  {
    name: 'W6-S6-03 the 3D table builds from the pruned three.js bundle: every model, the bloom and output passes, and each tier',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      t.equal((await t.state()).view, '3d', 'the 3D table');
      t.equal(await t.page.evaluate(() => Object.keys(window.THREE).length), 62, 'three.js holds the 62 names the game uses');
      for (const tier of ['low', 'medium', 'high']) {
        await t.game('act', 'tier', tier); await t.waitFrames(8);
        const s = await t.state();
        t.equal([s.view, s.tier], ['3d', tier], tier);
      }
      t.equal((await t.game('bumperInfo')).length, 3, 'the bumpers');
      t.equal((await t.game('hardwareInfo')).flippers.map((f) => f.decal), ['L', 'R'], 'the flippers and their lettering');
    },
  },
];
