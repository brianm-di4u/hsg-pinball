// W4-S3-02. Drive the switch by collision. Hold the simulation still while
// sampling the visual clock so both settings see exactly the same steel.
import fs from 'node:fs';
import path from 'node:path';

function sample({ ms, strike, motion }) {
  const g = window.__game;
  g.act('clock', 600000 + ms);
  if (motion) g.applySettings({ motion });
  if (strike) g.act('placeBall', 150, 917, 0, -500);
  const flat = g.getState().view === '2d';
  // Observe the actual painted cap's circumference and pen, independently of VFX state.
  const ink = [], ctx = flat && document.querySelector('#c2d').getContext('2d');
  if (flat) {
    const [x, y] = g.viewScreen(150, 878), s = ctx.canvas.width / ctx.canvas.getBoundingClientRect().width;
    const arc = ctx.arc, stroke = ctx.stroke;
    let radius;
    ctx.arc = function (u, v, r, ...rest) {
      radius = Math.hypot(x * s - u, y * s - v) < 1 ? r : 0;
      return arc.call(this, u, v, r, ...rest);
    };
    ctx.stroke = function (...args) {
      if (radius && !ink.length) ink.push(radius, this.lineWidth);
      return stroke.apply(this, args);
    };
  }
  try { g.step(strike ? 1 : 0); }
  finally { if (flat) { delete ctx.arc; delete ctx.stroke; } }
  const s = g.getState(), ball = s.physics.balls[0], v = g.vfxInfo();
  const common = { ms, reduced: s.reduced, physical: [s.t, s.player.score, ball.vx, ball.vy] };
  return flat ? { ...common, ink, rings: v.rings, levels: v.bumperPulse, shake: v.shake } : {
    ...common, skirt: g.bumperInfo()[0].skirt, scale: v.bumperRings[0].scale,
    body: g.timingInfo().visual.bumperGlow[0], levels: v.bumperRings.map(b => b.opacity), sparks: v.sparks.active, puffs: v.steamPuffs
  };
}

export const tests = [{
  name: 'W4-S3-02 spring collisions hold one stationary light in Reduced without replay on return to Full',
  async run(t) {
    t.expect(await t.waitIdle(30000), 'rendering ready');
    const g = (...args) => t.game(...args);
    await g('applySettings', { sound: false, music: false, ambience: false, tipsSeen: true });
    await g('newGame', { seed: 5 });
    await g('pause');
    const gl = (await t.state()).view === '3d';
    if (t.gpu) t.expect(gl, 'GPU run requires 3D');
    fs.mkdirSync(t.shotDir, { recursive: true });
    for (const tier of gl ? ['high', 'medium', 'low', '2d'] : ['2d']) {
      const flat = tier === '2d';
      await g('act', 'tier', tier);
      t.expect(await t.waitIdle(30000), 'rendering ready');
      const st = await t.state();
      t.expect(flat ? st.view === '2d' : st.tier === tier, tier + ' active');
      t.expect(!st.settings.sound && !st.settings.music && !st.settings.ambience, tier + ' silent');
      const read = (ms, strike = false, motion) => t.page.evaluate(sample, { ms, strike, motion });
      const reset = async motion => {
        await t.page.evaluate(motion => {
          const g = window.__game;
          g.applySettings({ motion });
          g.newGame({ seed: 5 });
          g.pause();
          g.act('clock', 599000);
          g.step(241);
          g.act('placeBall', 150, 917, 0, -500);
        }, motion);
        return read(-1);
      };
      const clip = await t.page.evaluate(() => {
        const g = window.__game;
        const rect = document.querySelector(g.getState().view === '2d' ? '#c2d' : '#gl').getBoundingClientRect();
        const [x, y] = g.viewScreen(150, 878);
        return { x: Math.floor(rect.left + x - 70), y: Math.floor(rect.top + y - 65), width: 180, height: 130 };
      });
      const records = {}, shot = (name) => t.page.screenshot({ clip, path: path.join(t.shotDir, tier + '-' + name + '.png') });
      const fixed = (q, rest) => flat ?
        q.ink.length === 2 && String(q.ink) === String(rest.ink) && !q.rings && q.shake.every(v => !v) :
        q.skirt === 0 && q.scale === rest.scale && !q.sparks && q.puffs === rest.puffs;
      for (const motion of ['full', 'reduced']) {
        const rest = await reset(motion), frames = [];
        await shot(motion + '-rest');
        for (const ms of [0, 30, 90, 180, 340]) {
          frames.push(await read(ms, ms === 0));
          if (ms < 340) await shot(motion + '-' + ms);
        }
        const [a, b, c, d, end] = frames;
        t.expect(a.physical[1] > 0 && a.physical[3] > 1400, tier + ' real kick and award');
        t.expect(a.levels[0] > 0 && frames.every(f => !f.levels[1] && !f.levels[2]) && !end.levels[0], tier + ' only struck cap lights and settles');
        if (motion === 'reduced') {
          t.expect(frames.every(f => f.reduced && fixed(f, rest)), tier + ' constant radius, stroke and skirt, no emissions');
          t.expect([b, c, d].every(f => f.levels[0] === a.levels[0]), tier + ' steady through 180 ms');
        } else {
          t.expect(a.levels[0] > b.levels[0] && b.levels[0] > c.levels[0] && !d.levels[0], tier + ' Full decays and settles');
          t.expect(flat ? a.rings > 0 && a.ink[0] > rest.ink[0] : a.scale === 0.72 && b.scale > 1.75 && c.scale > b.scale &&
            a.skirt < -3.4 && c.skirt > b.skirt && !d.skirt && a.sparks > 0 && a.puffs > rest.puffs, tier + ' Full snap');
        }
        const repeats = [];
        await reset(motion);
        for (let hit = 0; hit < 4; hit++) {
          if (hit) await g('step', 9); // beyond physical cooldown
          repeats.push(await read(90 * hit, true), await read(90 * hit + 30));
        }
        const held = repeats.slice(motion === 'full' ? 2 : 0);
        t.expect(held.every(q => q.levels[0] > 0 && q.levels[0] === held[0].levels[0]), tier + ' ' + motion + ' merged repeat');
        if (motion === 'reduced') t.expect(held.every(q => fixed(q, held[0])), tier + ' repeated contacts stay still');
        t.expect(repeats[6].physical[1] === 6300, tier + ' all four contacts score');
        records[motion] = { rest, frames, repeats };
      }
      // Keep a long train visible through gaps longer than the 180 ms
      // Full animation. A hit on a different cap still has its own response.
      for (const motion of ['full', 'reduced']) {
        const base = await reset(motion), train = [];
        for (const ms of [0, 150, 375, 600, 825, 1050]) {
          if (ms) await g('step', 9);
          train.push(await read(ms, true), await read(ms + 100));
        }
        const active = train.slice(motion === 'reduced' ? 0 : 2);
        t.expect(active.every(q => q.levels[0] > 0 && q.levels[0] === active[0].levels[0] && q.levels[1] === 0),
          tier + ' ' + motion + ' sustained accents bridge 225 ms gaps');
        if (motion === 'reduced') t.expect(train.every(q => fixed(q, base)), tier + ' still for whole train');
        else if (!flat) t.expect(active.every(q => q.body > 3.4 && q.puffs === train[0].puffs), tier + ' full body level without more puffs');
        await g('act', 'clock', 601160);
        await g('act', 'switch', 'bumper2', 'bumper', 252);
        await g('step', 1);
        const neighbor = await read(1160);
        await shot(motion + '-neighbor');
        t.expect(neighbor.levels[0] > 0 && neighbor.levels[1] > 0 && neighbor.levels[2] === 0, tier + ' separate neighboring hit');
        const off = await read(1520);
        t.expect(off.levels.every(q => !q), tier + ' train ends');
        Object.assign(records[motion], { train, neighbor, off });
      }
      for (const seq of ['frames', 'repeats', 'train']) {
        const impulses = m => records[m][seq].map(q => q.physical);
        t.equal(impulses('full'), impulses('reduced'), tier + ' same points and velocity ' + seq);
      }
      // A third distinct peak within a second must cover the remainder.
      // Unlike a rapid pair, these first two Full strokes finish separately.
      await reset('full');
      const spaced = [];
      for (const ms of [0, 350, 700, 920]) {
        if (ms) await g('step', 9);
        spaced.push(await read(ms, true), await read(ms + 185));
      }
      t.expect(!spaced[1].levels[0] && !spaced[3].levels[0] && spaced[4].levels[0] > 0 &&
        spaced.slice(5).every(q => q.levels[0] === spaced[4].levels[0]), tier + ' at most three distinct accents');
      records.spaced = spaced;
      const rest = await reset('reduced'), hit = await read(0, true);
      const back = await read(30, false, 'full');
      t.expect(fixed(back, rest) && back.levels[0] > 0, tier + ' no delayed burst');
      await g('step', 9);
      const fresh = await read(450, true);
      t.expect(flat ? fresh.rings > 0 : fresh.sparks > 0 && fresh.puffs > rest.puffs, tier + ' fresh Full hit fires');
      const halt = await read(470, false, 'reduced'), resume = await read(495, false, 'full');
      const stopped = { ...rest, puffs: fresh.puffs };
      t.expect(fixed(halt, stopped) && fixed(resume, stopped), tier + ' Full to Reduced stops active burst permanently');
      t.log(JSON.stringify({ tier, ...records, toggles: [rest, hit, back, fresh, halt, resume] }));
    }
  }
}];
