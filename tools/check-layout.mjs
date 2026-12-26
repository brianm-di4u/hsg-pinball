// Layout check: every playfield label's box must stay clear of inserts (lamps), playfield walls, posts and holes, and nothing tall may be seen
// over it: the spinner, the Mountain Tower, the Vapors, the ramp's turnaround and the posts at the two mouths are projected from the play camera onto
// the floor, and the tower is held clear of the wire's rails and ties (W2-P-N04, W2-S5-09).
//   node tools/check-layout.mjs        (exit 1 on any overlap)
import fs from 'node:fs';
import { compileTable } from '../src/js/sim/table.js';
import { spec, CX } from '../src/js/sim/table-spa-city.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { allLabels, labelBox, labelScale, LABEL_MIN_PX, NAME_TAG, TAG_BANDS, nameTagLayout, nameFlashAt } from '../src/js/sim/labels.js';
import { NAME_FLASH } from '../src/js/gfx/view3d.js';
import { LAYER } from '../src/js/sim/physics.js';
import { cameraFor, seenOnFloor, FOV } from '../src/js/gfx/camera.js';
import { BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { TOYS, pathZ, pathOf, entryPosts, wireTies, ENTRY, FLANGE, BLADE, ROLL } from '../src/js/gfx/hardware.js';
const T = compileTable(spec), L = buildLamps();
const local = (b, x, y) => { const dx = x - b.x, dy = y - b.y, c = Math.cos(b.angle), s = Math.sin(b.angle); return [dx * c + dy * s, -dx * s + dy * c]; };
const hitCircle = (b, x, y, r) => { const [u, v] = local(b, x, y); const cu = Math.max(-b.hw, Math.min(b.hw, u)), cv = Math.max(-b.hh, Math.min(b.hh, v)); return Math.hypot(u - cu, v - cv) < r; };
const corners = (b) => { const c = Math.cos(b.angle), s = Math.sin(b.angle); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, d]) => [b.x + a * b.hw * c - d * b.hh * s, b.y + a * b.hw * s + d * b.hh * c]); };
const overlap = (A, B) => { for (const P of [A, B]) { const pc = corners(P); for (let i = 0; i < 4; i++) { const n = [-(pc[(i + 1) % 4][1] - pc[i][1]), pc[(i + 1) % 4][0] - pc[i][0]]; const proj = (q) => corners(q).map((p) => p[0] * n[0] + p[1] * n[1]); const a = proj(A), b = proj(B); if (Math.max(...a) < Math.min(...b) || Math.max(...b) < Math.min(...a)) return false; } } return true; };
const problems = [];
// every label at its printed size and at the most it grows on a small screen (S4-11): its own cap
// on the smallest screen the game supports (320 px wide: about 0.55 CSS px per mm) each label grows by labelScale, up to its cap
const LABELS = allLabels(L);
const grownBoxes = LABELS.map((lab) => labelBox(lab, labelScale(0.55, lab.size, lab.cap)));
LABELS.forEach((lab, i) => grownBoxes.forEach((o, j) => { if (j > i && overlap(grownBoxes[i], o)) problems.push(`${lab.text} (grown) overlaps label ${LABELS[j].text}`); }));
for (const lab of LABELS) for (const grown of [false, true]) {
  const b = labelBox(lab, grown ? labelScale(0.55, lab.size, lab.cap) : 1);
  for (const l of L) if (hitCircle(b, l.x, l.y, l.size * 0.85)) problems.push(`${lab.text}${grown ? " (grown)" : ""} ↔ insert ${l.name}`);
  for (const s of T.segs) {
    if (!(s.mask & 1) || s.vis === 'none') continue;
    const n = Math.max(2, Math.ceil(Math.hypot(s.bx - s.ax, s.by - s.ay) / 3));
    for (let i = 0; i <= n; i++) { const t = i / n; if (hitCircle(b, s.ax + (s.bx - s.ax) * t, s.ay + (s.by - s.ay) * t, s.r + 1)) { problems.push(`${lab.text}${grown ? " (grown)" : ""} ↔ wall ${s.name || s.kind}`); break; } }
  }
  for (const c of T.circles) if ((c.mask & 1) && hitCircle(b, c.x, c.y, c.r + 1)) problems.push(`${lab.text}${grown ? " (grown)" : ""} ↔ post ${c.name || ''}`);
  for (const h of T.holes) if (hitCircle(b, h.x, h.y, h.r + 3)) problems.push(`${lab.text}${grown ? " (grown)" : ""} ↔ hole ${h.name}`);
}

// ---- what stands up off the floor, as the play camera sees it: triangles on the floor, for the shapes of canvas the game has
/** The triangles of a model in art-src/models, [x, y, z] in its own millimetres (z up, y away from its front). */
function modelTris(name) {
  const b = fs.readFileSync(new URL(`../art-src/models/${name}.glb`, import.meta.url)), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n), out = [];
  const read = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], k = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const [size, get] = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'], 5126: [4, 'readFloatLE'] }[a.componentType];
    return Array.from({ length: a.count }, (_, q) => Array.from({ length: k }, (_, c) => bin[get]((v.byteOffset || 0) + (a.byteOffset || 0) + q * (v.byteStride || k * size) + c * size)));
  };
  for (const nd of j.nodes) if (nd.mesh != null) for (const p of j.meshes[nd.mesh].primitives) {
    const t = nd.translation || [0, 0, 0], at = read(p.attributes.POSITION).map(([x, y, z]) => [(x + t[0]) * 1000, -(z + t[2]) * 1000, (y + t[1]) * 1000]), ids = p.indices == null ? at.map((_, i) => i) : read(p.indices).map((q) => q[0]);
    for (let i = 0; i < ids.length; i += 3) out.push([at[ids[i]], at[ids[i + 1]], at[ids[i + 2]]]);
  }
  return out;
}
const placed = (name, o, turn = 0) => modelTris(name).map((t) => t.map(([x, y, z]) => { const c = Math.cos(turn), s = Math.sin(turn), u = (x * o.scale[0]) / 1000, v = (y * o.scale[2]) / 1000; return [o.x + u * c - v * s, o.y + u * s + v * c, (z * o.scale[1]) / 1000]; }));
const quad = (a, b, c, d) => [[a, b, c], [a, c, d]];
const { tower, vapors, spinner } = TOYS, ramp = pathOf(T, LAYER.RAMP), wire = pathOf(T, LAYER.WIRE);
const vx = 2 * CX - 177.5 - vapors.x, vy = 110 - vapors.y, vl = Math.hypot(vx, vy);   // the Vapors looks at the right flipper, as in view3d.js
const ribbon = (pts, z0, z1) => pts.slice(1).flatMap((b, i) => { const a = pts[i], za = pathZ(ramp, ...a), zb = pathZ(ramp, ...b); return quad([...a, za + z0], [...b, zb + z0], [...b, zb + z1], [...a, za + z1]); });
const bend = spec.walls.find((w) => w.name === 'rampOuter').pts;
const TALL = {
  spinner: [...placed('spinner', spinner), ...[-1, 1].flatMap((s) => quad([spinner.x - 20, spinner.y, spinner.axle], [spinner.x + 20, spinner.y, spinner.axle], [spinner.x + 20, spinner.y + s * spinner.swing, spinner.axle], [spinner.x - 20, spinner.y + s * spinner.swing, spinner.axle]))],   // and its plate swung flat
  tower: placed('tower', tower),   // the model is at its full height
  Vapors: placed('vapors', { ...vapors, x: vapors.x - (vx / vl) * vapors.back, y: vapors.y - (vy / vl) * vapors.back }, Math.atan2(vy, vx) + Math.PI / 2),
  turnaround: ribbon(bend, 0, 17.4),
  'posts at the mouths': entryPosts(T).flatMap(({ ball: [x, y, z], rods: [, c] }) => [[c.r, c.b[2]], [ENTRY.ball, z + ENTRY.ball]].flatMap(([r, h]) => [...quad([x - r, y - r, h], [x + r, y - r, h], [x + r, y + r, h], [x - r, y + r, h]), ...quad([x - r, y, 0], [x + r, y, 0], [x + r, y, h], [x - r, y, h])])),
};
// W3-P-N02: the Vapors stands in the V of its own lane, behind its scoop: nothing of it within 1 mm of a guide (the flange, the blade and its rolled
// top, as view3d.js builds them) and nothing over the hole under 30 mm. Points are checked across every triangle, not only at its corners.
{
  const hole = T.holes.find((h) => h.name === 'vapors'), lane = T.segs.filter((s) => s.name === 'vaporsLane');
  const half = (s, z) => { const f = Math.min(FLANGE.w / 2, s.r - FLANGE.inset); return z < 0 ? -1 : z <= FLANGE.lip ? f : z <= FLANGE.top ? f - ((f - FLANGE.blade / 2) * (z - FLANGE.lip)) / (FLANGE.top - FLANGE.lip) : z <= BLADE ? FLANGE.blade / 2 : z <= BLADE + ROLL ? Math.sqrt(ROLL ** 2 - (z - BLADE) ** 2) : -1; };
  const dseg = (x, y, s) => { const dx = s.bx - s.ax, dy = s.by - s.ay, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - s.ax - dx * t, y - s.ay - dy * t); };
  let near = Infinity, over = 0;
  for (const [A, B, C] of TALL.Vapors) for (let a = 0; a <= 6; a++) for (let e = 0; e <= 6 - a; e++) {
    const [x, y, z] = [0, 1, 2].map((k) => A[k] + ((B[k] - A[k]) * a) / 6 + ((C[k] - A[k]) * e) / 6);
    for (const s of lane) { const h = half(s, z); if (h >= 0) near = Math.min(near, dseg(x, y, s) - h); }
    if (z < 30 && Math.hypot(x - hole.x, y - hole.y) < hole.r) over++;
  }
  if (near < 1 - 0.01) problems.push(`the Vapors comes within ${near.toFixed(2)} mm of a guide of its lane (1 mm at least)`);
  if (over) problems.push(`the Vapors stands over its hole: ${over} points under 30 mm`);
  if (process.argv.includes('--vapors')) console.log(`the Vapors: ${near.toFixed(2)} mm from its lane's guides, ${over} points over its hole`);
}
const bounds = (t) => [Math.min(...t.map((p) => p[0])), Math.min(...t.map((p) => p[1])), Math.max(...t.map((p) => p[0])), Math.max(...t.map((p) => p[1]))];
const meets = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
// separating axes between two convex shapes given as points
const apart = (A, B) => [A, B].some((P) => P.some((p, i) => { const q = P[(i + 1) % P.length], n = [p[1] - q[1], q[0] - p[0]], on = (S) => S.map((v) => v[0] * n[0] + v[1] * n[1]), a = on(A), b = on(B); return Math.max(...a) <= Math.min(...b) || Math.max(...b) <= Math.min(...a); }));
const ringOf = (x, y, r) => Array.from({ length: 8 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 4), y + r * Math.sin((i * Math.PI) / 4)]);
const over = (flat, shape) => { const at = bounds(shape); return flat.some((f) => meets(f.at, at) && !apart(f.t, shape)); };
const vapProjPts = [];
const temp0 = L.find((l) => l.name === 'temp0');
for (const aspect of [0.48, 0.56, 0.62, 0.72]) {
  const shown = {}, cam = cameraFor(aspect, T.width, T.height), seen = (t) => t.map((p) => seenOnFloor(p, cam));
  for (const [name, tris] of Object.entries(TALL)) {
    const flat = tris.map((q) => { const t = seen(q); return { t, at: bounds(t) }; });
    shown[name] = flat;
    if (name === 'Vapors') for (const f of flat) vapProjPts.push(...f.t);
    for (const lab of LABELS) for (const grown of [false, true]) { const box = corners(labelBox(lab, grown ? labelScale(0.55, lab.size, lab.cap) : 1)); if (over(flat, box)) problems.push(`${lab.text}${grown ? ' (grown)' : ''} ↔ the ${name}, from the play camera`); }
    for (const l of L) if (over(flat, ringOf(l.x, l.y, l.size * 0.85))) problems.push(`the ${name} covers insert ${l.name}, from the play camera`);
    if (temp0 && over(flat, ringOf(temp0.x, temp0.y - 14, 9.2))) problems.push(`the ${name} covers the thermometer bulb, from the play camera`);
  }
  // the tower beside the wire: a gap at least as wide as a rail from its rails, and 10 mm from the ties between them
  const rails = T.segs.filter((s) => s.mask === LAYER.WIRE).flatMap((s) => [3, 15].map((dz) => seen([[s.ax, s.ay, pathZ(wire, s.ax, s.ay) + dz], [s.bx, s.by, pathZ(wire, s.bx, s.by) + dz]]))), ties = wireTies(T).map((q) => seen([q.a, q.b]));
  const near = (lines, r) => lines.some(([a, b]) => { const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for (let i = 0; i <= n; i++) { const x = a[0] + ((b[0] - a[0]) * i) / n, y = a[1] + ((b[1] - a[1]) * i) / n; if (over(shown.tower, ringOf(x, y, r))) return true; } return false; });
  if (near(rails, 1.7 + 2)) problems.push('the tower is seen over the wire');
  if (near(ties, 1.1 + 10)) problems.push('a tie of the wire crowds the tower');
}
// W3-S5-02: both tapered bat sweeps across the full 54° stroke (including 0°, +18°, +22° and mirrored right poses) in 2D and 3D camera projection
// must stay clear of every printed and grown playfield label.
{
  const deg = (d) => (d * Math.PI) / 180;
  const batPoly = (f, a) => {
    const c = Math.cos(a), sn = Math.sin(a), b = Math.PI / 2 - Math.asin((f.r0 - f.r1) / f.len), pts = [];
    for (let i = 0; i <= 26; i++) {
      const tip = i <= 8, th = tip ? -b + (2 * b * i) / 8 : b + ((2 * Math.PI - 2 * b) * (i - 9)) / 17, rr = tip ? f.r1 : f.r0;
      const u = (tip ? f.len : 0) + rr * Math.cos(th), v = rr * Math.sin(th);
      pts.push([f.x + u * c - v * sn, f.y + u * sn + v * c]);
    }
    return pts;
  };
  const flipUrl = new URL('../art-src/models/flipper.glb', import.meta.url);
  const flipH = Math.max(12, ...(fs.existsSync(flipUrl) ? modelTris('flipper').flatMap((t) => t.map((p) => p[2])) : []));
  const cams = [0.48, 0.56, 0.62, 0.72].map((a) => cameraFor(a, T.width, T.height));
  for (const f of T.flippers) {
    const angles = [f.rest, f.rest + f.dir * deg(32), f.rest + f.dir * deg(50), f.rest + f.dir * f.stroke];
    for (let k = 0; k <= 18; k++) angles.push(f.rest + f.dir * f.stroke * (k / 18));
    for (const a of angles) {
      const poly2d = batPoly(f, a);
      const polys3d = cams.map((cam) => poly2d.map(([x, y]) => seenOnFloor([x, y, flipH], cam)));
      for (const lab of LABELS) for (const grown of [false, true]) {
        const box = corners(labelBox(lab, grown ? labelScale(0.55, lab.size, lab.cap) : 1));
        if (!apart(poly2d, box)) problems.push(`${lab.text}${grown ? ' (grown)' : ''} ↔ flipper ${f.side} 2D bat sweep`);
        if (polys3d.some((p3) => !apart(p3, box))) problems.push(`${lab.text}${grown ? ' (grown)' : ''} ↔ flipper ${f.side} 3D bat sweep`);
      }
    }
  }
}
// W6-S4-03: the live houses' name tags (labels.js NAME_TAG, TAG_BANDS) on a 390x844 phone and a 1280x800 desktop, on the 3D table and the flat one:
// the type is LABEL_MIN_PX CSS pixels or more, and every tag, all eight at once included, stays inside the field and its bank's band, off the other
// tags and off TAG_KEEP_OFF. TAG_SCREENS are the table canvases there (CSS px; pipeline-w6-b05 measures them in the page and holds these to them).
// A tag's width is taken from its name at TAG_EM type sizes a letter, more than the display face's capitals take, so the boxes here are no smaller
// than the ones drawn; the 3D table sizes each tag so its type is NAME_TAG.px tall where it stands on the floor, and draws it NAME_TAG.lift mm up.
// W6-S4-01 (W6-S1-04) & CD-WF0-20: what a tag or the hit flash may never cover, on the floor as the play camera sees it: the Arlington, its lock and
// Reserve Street, the Central Avenue orbit lane (x 14..58, with its wall at 62; a ball corridor, CD-WF6-06), the CENTRAL AVENUE, THERMAL SPRINGS,
// 143°F BOIL and FIFTH SEASON plates fully grown, the thermometer's inserts and bulb, the Vapors scoop/marquee and arrow, and the three bumpers'
// footprints. The hit flash (3D only; the flat table rings the target instead) is checked for every house the same way, at the size view3d.js gives it,
// from its lift to the top of its rise.
const TAG_SCREENS = { 'phone 390x844': [390, 665], 'legacy 390x844': [390, 709], 'desktop 1280x800': [496, 800] };
const TAG_EM = 0.75, TAG_FIELD = [10, 479];
const aabb = (pts) => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
const plate = (text) => { const lab = LABELS.find((l) => l.text === text); return aabb(corners(labelBox(lab, labelScale(0.55, lab.size, lab.cap)))); };
const temps = L.filter((l) => /^temp\d$/.test(l.name)), bumpers = T.circles.filter((c) => /^bumper\d$/.test(c.name || ''));
const vapHole = T.holes.find((h) => h.name === 'vapors'), vapLane = T.segs.filter((s) => s.name === 'vaporsLane'), vapArrow = L.find((l) => l.name === 'arrowVapors');
const TAG_KEEP_OFF = {
  the_Arlington: [213, 746, 272, 800], its_lock: [224, 600, 262, 662], Reserve_Street: [383, 683, 428, 762],
  the_Central_Avenue_orbit_lane: [14, 560, 62, 880],
  the_CENTRAL_AVENUE_plate: plate('CENTRAL AVENUE'), the_THERMAL_SPRINGS_plate: plate('THERMAL SPRINGS'), 'the_143°F_BOIL_plate': plate('143°F BOIL'), the_FIFTH_SEASON_plate: plate('FIFTH SEASON'),
  the_thermometer: aabb([...temps.flatMap((l) => [[l.x - l.size * 0.85, l.y - l.size * 0.85], [l.x + l.size * 0.85, l.y + l.size * 0.85]]), ...(temp0 ? [[temp0.x - 9.2, temp0.y - 14 - 9.2], [temp0.x + 9.2, temp0.y - 14 + 9.2]] : [])]),
  the_Vapors_scoop: aabb([...vapProjPts, ...(vapHole ? [[vapHole.x - vapHole.r, vapHole.y - vapHole.r], [vapHole.x + vapHole.r, vapHole.y + vapHole.r]] : []), ...vapLane.flatMap((s) => [[s.ax - s.r, s.ay - s.r], [s.ax + s.r, s.ay + s.r], [s.bx - s.r, s.by - s.r], [s.bx + s.r, s.by + s.r]])]),
  ...(vapArrow ? { the_Vapors_arrow: [vapArrow.x - vapArrow.size * 0.85, vapArrow.y - vapArrow.size * 0.85, vapArrow.x + vapArrow.size * 0.85, vapArrow.y + vapArrow.size * 0.85] } : {}),
  ...Object.fromEntries(bumpers.map((c) => [`the_${c.name}_footprint`, { c: [c.x, c.y, c.r] }])),
};
const covers = (b, k) => (Array.isArray(k) ? b[0] < k[2] && k[0] < b[2] && b[1] < k[3] && k[1] < b[3] : Math.hypot(Math.max(b[0], Math.min(b[2], k.c[0])) - k.c[0], Math.max(b[1], Math.min(b[3], k.c[1])) - k.c[1]) < k.c[2]);
const keepOff = (what, b) => { for (const [k, box] of Object.entries(TAG_KEEP_OFF)) if (covers(b, box)) problems.push(`${what} covers ${k.replace(/_/g, ' ')}`); };
if (temps.length !== 5 || bumpers.length !== 3) problems.push(`the thermometer has ${temps.length} inserts and the springs ${bumpers.length} bumpers (5 and 3 wanted)`);
let tagsChecked = 0, flashesChecked = 0;
for (const [screen, [cw, ch]] of Object.entries(TAG_SCREENS)) {
  const cam = cameraFor(cw / ch, T.width, T.height), f = 1 / Math.tan((FOV * Math.PI) / 360);
  const depth = (y, z) => cam.d - z * Math.cos(cam.pitch) + (y - T.height * 0.47) * Math.sin(cam.pitch);   // along the view, as cameraFor (AIM 0.47)
  const perMm3d = (y, z = 0) => (f * ch) / (2 * depth(y, z)), perMm2d = () => Math.min(cw / T.width, ch / T.height);
  for (const [view, perMm] of [['3D', perMm3d], ['flat', perMm2d]]) {
    for (const mask of [0xff, 0x0f, 0xf0, 0b10100101]) {
      const tags = nameTagLayout(mask, (i, y) => { const k = perMm(y), px = NAME_TAG.px; return [((BATHHOUSES[i].length * TAG_EM + (2 * Math.round(NAME_TAG.pad * 84) + 12) / 84) * px) / k, (px * NAME_TAG.k) / k]; });
      const boxes = tags.map((q) => {
        // in 3D a tag is a sprite facing the camera: its top edge stands up toward the camera and its bottom edge sinks, as cam.pitch tilts it
        const z = view === '3D' ? NAME_TAG.lift : 0, cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
        const seen = view === '3D' ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => seenOnFloor([q.x + (a * q.w) / 2, q.y + (b * q.h * cp) / 2, z + (b * q.h * sp) / 2], cam)) : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [q.x + (a * q.w) / 2, q.y + (b * q.h) / 2]);
        const px = view === '3D' ? (q.h * perMm3d(q.y, z)) / NAME_TAG.k : (q.h * perMm2d()) / NAME_TAG.k;
        tagsChecked++;
        if (!(px >= LABEL_MIN_PX)) problems.push(`${screen} ${view}: the ${BATHHOUSES[q.i]} tag's type is ${px.toFixed(2)} CSS px (${LABEL_MIN_PX} at least)`);
        return { name: BATHHOUSES[q.i], i: q.i, b: aabb(seen), at: [q.x - q.w / 2, q.y - q.h / 2, q.x + q.w / 2, q.y + q.h / 2] };
      });
      for (const { name, i, b, at } of boxes) {
        const B = TAG_BANDS[i < 4 ? 0 : 1], lo = B.hot && at[3] > B.hot[0] ? B.hot[1] : B.x[0];
        if (b[0] < TAG_FIELD[0] || b[2] > TAG_FIELD[1]) problems.push(`${screen} ${view}: the ${name} tag leaves the field (${b.map((v) => v.toFixed(0))})`);
        if (at[0] < lo - 1e-6 || at[2] > B.x[1] + 1e-6 || at[1] < B.y[0] - 1e-6 || at[3] > B.y[1] + 1e-6) problems.push(`${screen} ${view}: the ${name} tag leaves its bank's band (${at.map((v) => v.toFixed(0))})`);
        keepOff(`${screen} ${view}: the ${name} tag`, b);
        for (const o of boxes) if (o.name < name && b[0] < o.b[2] && o.b[0] < b[2] && b[1] < o.b[3] && o.b[1] < b[3]) problems.push(`${screen} ${view}: the ${name} and ${o.name} tags overlap`);
      }
    }
  }
  // the hit flash, as view3d.js nameFlash sizes it: tall enough that its type is NAME_FLASH.px CSS px (34 mm at least), as wide as its name and
  // NAME_FLASH.pad px each side at the 84 px type (TAG_EM a letter here), then fitted to its band (nameFlashAt); from its lift to the top of its rise
  for (let i = 0; i < 8; i++) {
    const seg = T.segs.find((s) => s.name === 'bh' + BATHHOUSES[i]), my = (seg.ay + seg.by) / 2, N = NAME_FLASH;
    const h = Math.max(34, N.px / perMm3d(my) / 0.55), w = (h * (BATHHOUSES[i].length * TAG_EM * 84 + 2 * N.pad + 12)) / 128, at = nameFlashAt(i, w);
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);   // a sprite facing the camera, as the tags
    const pts = [N.lift, N.lift + N.rise].flatMap((z) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => seenOnFloor([at.x + (a * w * at.s) / 2, at.y + (b * h * at.s * cp) / 2, z + (b * h * at.s * sp) / 2], cam)));
    const b = aabb(pts), what = `${screen} 3D: the ${BATHHOUSES[i]} hit flash`;
    flashesChecked++;
    if (!(N.px * at.s >= LABEL_MIN_PX)) problems.push(`${what}'s type is ${(N.px * at.s).toFixed(2)} CSS px (${LABEL_MIN_PX} at least)`);
    if (b[0] < TAG_FIELD[0] || b[2] > TAG_FIELD[1]) problems.push(`${what} leaves the field (${b.map((v) => v.toFixed(0))})`);
    keepOff(what, b);
  }
}
// W3-S5-01: inspect all 255 nonempty live-house masks and every hit flash at minimum guarded portrait, short landscape and standard fits (3D & flat).
// On-field tags must stay >= LABEL_MIN_PX, inside their band, clear of TAG_KEEP_OFF and each other; overflowing banks/flashes must route cleanly to dock: 'strip'.
const MIN_FIT_SCREENS = {
  'guarded 320x568 @130%': [320, 396], 'portrait 320x440': [320, 440], 'portrait 360x480': [360, 480],
  'phone 390x665': [390, 665], 'short land 568x320': [236, 320], 'short land 844x390': [288, 390],
  'short wide 863x256': [220, 256], 'desktop 1280x800': [496, 800],
};
let minTagsChecked = 0, minFlashesChecked = 0, minStripRouted = 0;
for (const [screen, [cw, ch]] of Object.entries(MIN_FIT_SCREENS)) {
  const cam = cameraFor(cw / ch, T.width, T.height), f = 1 / Math.tan((FOV * Math.PI) / 360);
  const depth = (y, z = 0) => cam.d - z * Math.cos(cam.pitch) + (y - T.height * 0.47) * Math.sin(cam.pitch);
  const perMm3d = (y, z = 0) => (f * ch) / (2 * depth(y, z)), perMm2d = () => Math.min(cw / T.width, ch / T.height);
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  for (const [view, perMm] of [['3D', perMm3d], ['flat', perMm2d]]) {
    for (let mask = 1; mask <= 0xff; mask++) {
      const tags = nameTagLayout(mask, (i, y) => { const k = perMm(y), px = NAME_TAG.px; return [((BATHHOUSES[i].length * TAG_EM + (2 * Math.round(NAME_TAG.pad * 84) + 12) / 84) * px) / k, (px * NAME_TAG.k) / k]; }, { pitch: view === '3D' ? cam.pitch : 0 });
      const onField = [];
      for (const q of tags) {
        minTagsChecked++;
        if (!(q.px >= LABEL_MIN_PX)) problems.push(`${screen} ${view} mask ${mask}: ${BATHHOUSES[q.i]} px ${q.px} < ${LABEL_MIN_PX}`);
        if (q.dock === 'strip') { minStripRouted++; continue; }
        const z = view === '3D' ? NAME_TAG.lift : 0;
        const seen = view === '3D' ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => seenOnFloor([q.x + (a * q.w) / 2, q.y + (b * q.h * cp) / 2, z + (b * q.h * sp) / 2], cam)) : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [q.x + (a * q.w) / 2, q.y + (b * q.h) / 2]);
        const b = aabb(seen), at = [q.x - q.w / 2, q.y - q.h / 2, q.x + q.w / 2, q.y + q.h / 2];
        const B = TAG_BANDS[q.i < 4 ? 0 : 1], lo = B.hot && at[3] > B.hot[0] ? B.hot[1] : B.x[0];
        if (b[0] < TAG_FIELD[0] || b[2] > TAG_FIELD[1]) problems.push(`${screen} ${view} mask ${mask}: ${BATHHOUSES[q.i]} leaves field`);
        if (at[0] < lo - 1e-6 || at[2] > B.x[1] + 1e-6 || at[1] < B.y[0] - 1e-6 || at[3] > B.y[1] + 1e-6) problems.push(`${screen} ${view} mask ${mask}: ${BATHHOUSES[q.i]} leaves band`);
        keepOff(`${screen} ${view} mask ${mask}: ${BATHHOUSES[q.i]}`, b);
        onField.push({ name: BATHHOUSES[q.i], b });
      }
      for (const a of onField) for (const o of onField) if (o.name < a.name && a.b[0] < o.b[2] && o.b[0] < a.b[2] && a.b[1] < o.b[3] && o.b[1] < a.b[3]) problems.push(`${screen} ${view} mask ${mask}: ${a.name} overlaps ${o.name}`);
    }
  }
  for (let i = 0; i < 8; i++) {
    const seg = T.segs.find((s) => s.name === 'bh' + BATHHOUSES[i]), my = (seg.ay + seg.by) / 2, N = NAME_FLASH;
    const h = Math.max(34, N.px / perMm3d(my) / 0.55), w = (h * (BATHHOUSES[i].length * TAG_EM * 84 + 2 * N.pad + 12)) / 128;
    const at = nameFlashAt(i, w, LABEL_MIN_PX / N.px, h);
    minFlashesChecked++;
    if (at.dock === 'strip') continue;
    const pts = [N.lift, N.lift + N.rise].flatMap((z) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => seenOnFloor([at.x + (a * w * at.s) / 2, at.y + (b * h * at.s * cp) / 2, z + (b * h * at.s * sp) / 2], cam)));
    const b = aabb(pts), what = `${screen} 3D: ${BATHHOUSES[i]} flash`;
    if (!(N.px * at.s >= LABEL_MIN_PX)) problems.push(`${what} type ${(N.px * at.s).toFixed(2)} < ${LABEL_MIN_PX}`);
    if (b[0] < TAG_FIELD[0] || b[2] > TAG_FIELD[1]) problems.push(`${what} leaves field`);
    keepOff(what, b);
  }
}
const uniq = [...new Set(problems)];
if (uniq.length) { console.log(uniq.join('\n')); process.exitCode = 1; } else console.log(`check-layout: ${LABELS.length} labels, at printed size and fully grown, clear of inserts, walls, posts and holes, and of the spinner, the tower, the Vapors and the ramp from the play camera; ${tagsChecked} name tags on a phone and a desktop, 3D and flat, at ${LABEL_MIN_PX} px or more and clear of the Arlington, its lock, Reserve Street and each other, inside their banks' bands and off the orbit lane, four plates, the thermometer and the bumpers; ${flashesChecked} hit flashes the same; 255 masks across ${Object.keys(MIN_FIT_SCREENS).length} minimum/standard fits (${minTagsChecked} tags, ${minStripRouted} strip-routed, ${minFlashesChecked} flashes) clear`);
