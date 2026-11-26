// Pipeline wave 2, batch W2-B21: the hero toys' character. W3-S1-01: the flippers' crimson rubber stands 1.7 mm out of the body, so the play camera
// sees it all round. W3-S1-02: the spinner has no crossbar over the lane, its posts stand on the lane's edges and its pivot over a ball's top,
// so a 27 mm ball and the plate's whole turn clear the bracket (toys.py and tools/pack-models.mjs check it).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);

/** A model in art-src/models: its nodes, each with its parts (material, points [x, y, z] in mm with z up and the node's offset added). */
function model(name, file = path.join(GAME, 'art-src', 'models', name + '.glb')) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
  const vec = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView]; return Array.from({ length: a.count }, (_, q) => [0, 1, 2].map((c) => bin.readFloatLE((v.byteOffset || 0) + (a.byteOffset || 0) + q * (v.byteStride || 12) + 4 * c))); };
  const nodes = {};
  for (const q of j.nodes.filter((o) => o.mesh != null)) {
    const t = q.translation || [0, 0, 0];
    nodes[q.name] = { at: t.map((v) => v * 1000), parts: j.meshes[q.mesh].primitives.map((p) => ({ mat: j.materials[p.material].name, pts: vec(p.attributes.POSITION).map(([x, y, z]) => [(x + t[0]) * 1000, -(z + t[2]) * 1000, (y + t[1]) * 1000]) })) };
  }
  return nodes;
}

// how far a point (bat mm, pivot at 0, along +x) is outside the bat the ball meets: the capsule of its two circles (negative inside)
const outside = (f) => (px, py) => { const b = (f.r0 - f.r1) / f.len, a = Math.sqrt(1 - b * b), yy = Math.abs(py), k = a * px - b * yy; return k < 0 ? Math.hypot(px, yy) - f.r0 : k > a * f.len ? Math.hypot(px - f.len, yy) - f.r1 : a * yy + b * px - f.r0; };
const range = (v) => [Math.min(...v), Math.max(...v)];

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W3-S1-01
  {
    name: 'W3-S1-01 the flipper\'s crimson rubber stands 1.6 to 1.8 mm out of the body all round, its edge still the bat the ball meets',
    node: true,
    async run(t) {
      const f = T.flippers[0], m = model('flipper').flipper, out = outside(f);
      const rubber = m.parts.find((p) => p.mat === 'flipper_rubber'), body = m.parts.find((p) => p.mat === 'flipper_body');
      const edge = range(rubber.pts.filter((p) => Math.abs(p[2] - 5) < 0.01).map((p) => out(p[0], p[1])));
      t.expect(edge[0] > -0.02 && edge[1] < 0.02, 'the rubber\'s edge is the bat\'s all round: ' + edge.map((v) => v.toFixed(3)));
      const flange = range(body.pts.filter((p) => p[2] > 7.5 && p[2] < 9.5).map((p) => out(p[0], p[1])));
      t.expect(flange[0] > -1.8 - 0.02 && flange[1] < -1.6 + 0.02, 'the top flange stands 1.6 to 1.8 mm inside it all round: ' + flange.map((v) => v.toFixed(3)));
      const widest = Math.max(...body.pts.map((p) => out(p[0], p[1])));
      t.expect(widest <= -1.6 + 0.02, 'and nothing of the body reaches further: ' + widest.toFixed(3));
      const rz = range(rubber.pts.map((p) => p[2])), bz = range(body.pts.map((p) => p[2]));
      t.expect(rz[0] > bz[0] && rz[1] < bz[1], 'the rubber sits in the body\'s groove, between its flanges: z ' + rz.map((v) => v.toFixed(1)) + ' in ' + bz.map((v) => v.toFixed(1)));
    },
  },
];
