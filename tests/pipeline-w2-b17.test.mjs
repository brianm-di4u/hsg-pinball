// Pipeline wave 2, batch W2-B17: environment, storytelling and scale. W3-S4-09: the plunger is held by a strike plate at the cabinet's front, with a
// spring the pull squeezes, so nothing of it is drawn in front of the table; each outlane's kicker is a brass plate that flashes with its solenoid
// when it gives a ball back.
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { PLUNGER, plungerSpan, KICKER, kickerAt, chevronX, rollovers, CHEVRONS } from '../src/js/gfx/hardware.js';

const T = compileTable(spec);
async function serve(t, seed = 2) { await t.game('newGame', { balls: 3, seed }); await t.game('pause'); await t.game('step', 60); }

const plungerTests = [
  {
    name: 'W3-S4-09 the plunger: its rod and spring run from the plate at y 0 to the back of the tip at every pull, and the spring is squeezed as it is pulled',
    node: true,
    async run(t) {
      const pl = T.plunger;
      for (let pull = 0; pull <= pl.maxPull; pull += 5) {
        const s = plungerSpan(pl, pull);
        t.expect(s.from >= 0 && s.to - s.from > 10 && Math.abs(s.to - (pl.y - pull - PLUNGER.tip)) < 1e-9, `pull ${pull}: from ${s.from} to ${s.to}`);
      }
      const rest = plungerSpan(pl, 0), full = plungerSpan(pl, pl.maxPull);
      t.equal(rest.squeeze, 1, 'at rest the spring is at its length');
      t.expect(full.squeeze < 0.45 && full.squeeze > 0.25, 'at a full pull it is squeezed to ' + full.squeeze.toFixed(2));
      t.expect(PLUNGER.plate.y >= 0 && PLUNGER.spring.r > PLUNGER.rod + PLUNGER.spring.wire && PLUNGER.spring.r + PLUNGER.spring.wire < (pl.x1 - pl.x0) / 2, 'the spring is round the rod and inside the lane');
    },
  },
  {
    name: 'W3-S4-09 a kicker plate lies in each outlane under its switch, clear of the chevrons and the rollover wire, and low enough to roll over',
    node: true,
    async run(t) {
      const ks = kickerAt(T), cx = chevronX(T), wire = rollovers(T).filter(([n]) => n === 'outL' || n === 'outR');
      t.equal(ks.map((k) => k.side), ['L', 'R']);
      ks.forEach((k, i) => {
        t.equal(k.x, cx[i], k.side + ': in the middle of its outlane');
        t.expect(k.y - KICKER.len / 2 > Math.max(...CHEVRONS.y) + CHEVRONS.h / 2 && k.y + KICKER.len / 2 < wire[i][2] - wire[i][3] / 2, `${k.side}: between the chevrons and the switch's wire (y ${k.y - KICKER.len / 2} to ${k.y + KICKER.len / 2})`);
        const walls = T.segs.filter((s) => s.mask & 1).map((s) => { const dx = s.bx - s.ax, dy = s.by - s.ay, q = Math.max(0, Math.min(1, ((k.x - s.ax) * dx + (k.y - s.ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(k.x - s.ax - q * dx, k.y - s.ay - q * dy) - s.r; });
        t.expect(Math.min(...walls) > KICKER.w / 2, `${k.side}: clear of every wall (${Math.min(...walls).toFixed(1)} mm from the nearest)`);
      });
      t.expect(KICKER.h <= 1, 'it stands no higher than a rollover wire');
    },
  },
  {
    name: 'W3-S4-09 nothing of the plunger is drawn in front of the table at a full pull, and the spring is squeezed',
    async run(t) {
      await t.waitIdle(30000);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await serve(t);
      let h = await t.game('hardwareInfo');
      t.expect(h.plunger.rod[0] >= -0.01 && h.plunger.spring[0] >= -0.5 && h.plunger.squeeze > 0.95, 'at rest: ' + JSON.stringify(h.plunger));
      t.expect(h.plunger.plate[0] >= -0.01 && h.plunger.plate[1] <= PLUNGER.plate.t + 0.01, 'the plate stands at the cabinet\'s front');
      const FRONT = [[470, -80, 0.5], [525, -0.6, 40]], before = await t.game('solidPoints', ...FRONT);   // what stands in front of the table over the lane at rest (the rails' ends)
      await t.game('resume');
      await t.page.keyboard.down('Space');
      await t.page.waitForFunction(() => window.__game.getState().physics.plunger.pull >= 49.9, null, { timeout: 8000 });
      await t.game('pause'); await t.waitFrames(3);
      h = await t.game('hardwareInfo');
      t.expect(h.plunger.rod[0] >= -0.01 && h.plunger.spring[0] >= -0.5 && h.plunger.tip[0] > 25, 'at a full pull: ' + JSON.stringify(h.plunger));
      t.expect(Math.abs(h.plunger.rod[1] - h.plunger.tip[0]) < 0.5, 'the rod reaches the tip');
      t.expect(h.plunger.squeeze < 0.4, 'the spring is squeezed: ' + h.plunger.squeeze);
      t.equal(await t.game('solidPoints', ...FRONT), before, 'and the pull brings nothing in front of the table over the lane (the rod reached y -8)');
      await t.page.keyboard.up('Space');
    },
  },
  {
    name: 'W3-S4-09 a kickback lights its kicker plate and fires a flasher (or the glow on a tier without one) at its outlane; the other side stays dark',
    async run(t) {
      await t.waitIdle(30000);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      for (const [i, side] of ['L', 'R'].entries()) {
        const at = 5000 + i * 4000;   // a clock of its own: the other side's flash is long over
        await serve(t);
        let h = await t.game('hardwareInfo');
        t.expect(h.kickers.every((k) => k.glow === 0), 'before: both kickers dark');
        await t.game('act', 'clock', at); await t.game('act', 'switch', 'out' + side); await t.game('step', 1); await t.waitFrames(3);
        const st = await t.state(); t.expect(st.dmd.text === 'KICKBACK' || (st.dmd.queue || []).includes('KICKBACK'), 'the kickback fired');
        h = await t.game('hardwareInfo');
        const me = h.kickers.find((k) => k.side === side), other = h.kickers.find((k) => k.side !== side);
        t.expect(me.glow > 1.5 && other.glow === 0, `${side}: its kicker glows ${me.glow}, the other ${other.glow}`);
        const near = (p) => p && Math.hypot(p[0] - me.x, p[1] - me.y) < 2;
        t.expect(h.flash.lights.some((l) => near(l) && l[2] > 0) || (near(h.flash.glow) && h.flash.glow[2] > 0.5), `${side}: a flash at its outlane: ` + JSON.stringify(h.flash));
        await t.game('act', 'clock', at + KICKER.flashS * 1000 + 50); await t.waitFrames(3);
        h = await t.game('hardwareInfo');
        t.expect(h.kickers.every((k) => k.glow === 0) && !h.flash.lights.some(near), `${side}: out again after ${KICKER.flashS} s`);
        await t.game('act', 'clock', null);
      }
    },
  },
];

export const tests = [...plungerTests];
