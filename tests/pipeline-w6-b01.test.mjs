// Pipeline wave 6, batch W6-B01: the balance instrument, tests and the Expert owner-tracked line (wf-6 CONTRACT section 6, W6-B).
// W6-S3-09 (CD-WF6-15): the bot aims only at the ball the static windows were measured on, the make rule is checked on headless traces of the
// real rules, and every run reports each shot's in-play made rate beside its window. The numbers are reported, never pinned (CD-WF6-10).
import fs from 'node:fs';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick } from '../src/js/sim/rules.js';
import { createBot, AIM, AIM_SPEED } from '../src/js/sim/bot.js';
import { TICK } from '../src/js/sim/physics.js';
import { aimWindows } from '../tools/shot-map.mjs';
import { MAKE_SECS, MIN_TRIES, madeBy, predictedRate, shotTable, simulate, report, validateMakes, traceShot } from '../tools/balance.mjs';

const T = compileTable(spec);
let aimCache = null;
const aim = () => (aimCache ||= aimWindows());   // tools/shot-map.mjs --aim on this table
const aimOf = (from, side, shot) => { const a = AIM[from][side]; return a[shot] ?? (a.bh && a.bh[shot]); };
const src = (f) => fs.readFileSync(new URL('../src/js/' + f, import.meta.url), 'utf8');
/** The cue names src/js/ui/audio.js synth() plays: its own cases. */
function synthCases() {
  const a = src('ui/audio.js').replace(/\r\n/g, '\n'), from = a.indexOf('\nfunction synth('), body = a.slice(from, a.indexOf('\n}\n', from));
  return [...new Set([...body.matchAll(/case '(\w+)'/g)].map((m) => m[1]))];
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-S3-09 (2) the make rule
  {
    name: 'W6-S3-09 the make rule hears every real make: each position of every roll and cradle window, shot on the real rules, is heard as its own shot within MAKE_SECS (the orbit from both flippers too)',
    node: true,
    async run(t) {
      const makes = validateMakes(aim());
      t.expect(makes.length >= 20, 'every window of both flippers is traced: ' + makes.length);
      for (const m of makes) {
        t.expect(m.positions > 0, `${m.shot} ${m.mode} ${m.side}: the physics makes it from its window`);
        t.expect(m.heard === m.positions, `${m.shot} ${m.mode} ${m.side} [${m.window}]: heard ${m.heard} of ${m.positions}, not heard at ${m.missed.join(', ')}`);
        t.expect(m.slowest < MAKE_SECS, `${m.shot} ${m.mode} ${m.side}: the slowest make is heard ${m.slowest} s after the flip, inside ${MAKE_SECS} s`);
      }
      const orbit = makes.filter((m) => m.shot === 'orbit');
      t.expect(orbit.some((m) => m.side === 'L') && orbit.some((m) => m.side === 'R'), 'the orbit is driven from both flippers\' windows: ' + orbit.map((m) => m.mode + ' ' + m.side).join(', '));
      for (const m of makes) t.log(`${m.shot} ${m.mode} ${m.side}: ${m.heard}/${m.positions}, slowest ${m.slowest} s${m.also.length ? ', also heard ' + m.also.join(' ') : ''}`);
    },
  },
  {
    name: 'W6-S3-09 a made shot is its own target: the saucer twins are told apart by where the saucer sounds, a bathhouse by its own flash, not by the sound every house shares',
    node: true,
    async run(t) {
      const hole = (n) => T.holes.find((h) => h.name === n);
      const saucer = (n) => ({ k: 'sound', name: 'saucer', x: hole(n).x, y: hole(n).y });
      t.expect(madeBy('vapors', saucer('vapors')) && !madeBy('lock', saucer('vapors')), 'the Vapors\' saucer is the Vapors, not the lock');
      t.expect(madeBy('lock', saucer('lock')) && !madeBy('vapors', saucer('lock')), 'the lock\'s saucer is the lock, not the Vapors');
      t.expect(!madeBy('lock', { k: 'sound', name: 'saucer' }), 'a saucer sound with no place is no lock');
      for (const h of BATHHOUSES) {
        t.expect(madeBy(h, { k: 'flash', name: 'bh' + h }), h + ': its flash makes it');
        t.expect(!madeBy(h, { k: 'sound', name: 'target' }), h + ': the shared target sound alone does not');
        for (const o of BATHHOUSES.filter((x) => x !== h)) t.expect(!madeBy(h, { k: 'flash', name: 'bh' + o }), `${h}: ${o}'s flash does not`);
      }
      for (const [s, snd] of [['ramp', 'rampMade'], ['orbit', 'orbit'], ['reserve', 'reserve']]) t.expect(madeBy(s, { k: 'sound', name: snd }) && !madeBy(s, { k: 'sound', name: 'saucer', x: 0, y: 0 }), s + ' is its own sound');
      // a real trace: the lock from its roll window on the left flipper is heard as the lock
      const lw = aim().roll.L.lock, tr = traceShot('L', +((lw[0] + lw[1]) / 2).toFixed(2), 'roll');
      t.expect(tr.flipped && tr.heard.some((h) => h.shot === 'lock' && h.dt < MAKE_SECS) && !tr.heard.some((h) => h.shot === 'vapors'), 'the lock from its window is heard as the lock only: ' + JSON.stringify(tr.heard));
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S3-09 (3) the bot's aim
  {
    name: 'W6-S3-09 the bot aims only at the ball the windows were measured on: every aimed flip is a ball rolling on its bat under AIM_SPEED, flipped at its aiming point (within the aim spread and one tick of roll), never before it',
    node: true,
    async run(t) {
      const skill = 0.95, spread = (1 - skill) * 0.1, flips = [];
      for (let g = 0; g < 8; g++) {
        const G = createGame(T, { seed: 1 + g });
        newGame(G, { balls: 3, seed: 1 + g, firstMode: g % 6 });
        const bot = createBot(G, { skill, seed: 99 + g, onFlip: (f) => flips.push(f) });
        for (let i = 0; i < 40 * 60 * 120 && G.scene !== 'over'; i++) { bot(); tick(G); G.cues.length = 0; }
      }
      t.expect(AIM_SPEED <= 400, 'the bot aims at a ball under 400 mm/s at most (W6-S3-09): ' + AIM_SPEED);
      t.expect(flips.length >= 100, 'the bot aims: ' + flips.length + ' aimed flips in 8 games');
      t.expect(flips.some((f) => f.from === 'cradle') && flips.some((f) => f.side === 'L') && flips.some((f) => f.side === 'R'), 'from the cradle, on both flippers');
      const bad = flips.filter((f) => {
        const mid = aimOf(f.from, f.side, f.shot), step = (f.speed * TICK) / 87;   // how far along the bat one tick of roll carries the ball
        return !(f.speed < 400) || mid == null || f.along < mid - spread - 1e-6 || f.along > mid + spread + step + 0.01;
      });
      t.expect(bad.length === 0, `${bad.length} of ${flips.length} aimed flips were not a slow ball at its aiming point: ` + bad.slice(0, 4).map((f) => JSON.stringify(f)).join(' '));
    },
  },
  {
    name: 'W6-S3-09 a flipper leaves the other flipper\'s ball alone: in play the bot never raises a flipper while every ball is on the other flipper\'s half (it caught balls rolling to the other bat\'s tip and held its bat up while they fell between the flippers)',
    node: true,
    async run(t) {
      let raises = 0, wrong = 0;
      for (let g = 0; g < 6; g++) {
        const G = createGame(T, { seed: 1 + g });
        newGame(G, { balls: 3, seed: 1 + g, firstMode: g % 6 });
        const bot = createBot(G, { skill: 0.95, seed: 99 + g }), mid = (G.w.flippers[0].x + G.w.flippers[1].x) / 2, was = { L: false, R: false };
        for (let i = 0; i < 40 * 60 * 120 && G.scene !== 'over'; i++) {
          bot();
          for (const f of G.w.flippers) {   // a press: was it for a ball on this flipper's half?
            if (f.held && !was[f.side]) { raises++; if (!G.w.balls.some((b) => !b.held && b.y < 300 && (b.x - mid) * f.dir <= 0)) wrong++; }
            was[f.side] = f.held;
          }
          tick(G); G.cues.length = 0;
        }
      }
      t.expect(raises > 500, 'the bot plays: ' + raises + ' presses in 6 games');
      t.expect(wrong === 0, `${wrong} of ${raises} presses came with every ball on the other flipper's half (571c225's bot: 167 of 887)`);
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S3-09 (1) the report
  {
    name: 'W6-S3-09 every run reports each aimed shot\'s in-play made rate beside its static window and what the window predicts for the bot\'s aim, and flags a shot made under half of that (reported, not gated)',
    node: true,
    async run(t) {
      // the prediction: the share of the aim spread, (1 - skill) x 0.2 of the bat, inside the window (each 0.01 step standing for +-0.005)
      t.expect(predictedRate([0.31, 0.34], 0.325, 0.95) === 1 && predictedRate([0.31, 0.34], 0.325, 1) === 1, 'a window wider than the spread predicts every flip');
      t.expect(Math.abs(predictedRate([0.11, 0.12], 0.115, 0.8) - 0.5) < 1e-9, 'a 0.02 window under a 0.04 spread predicts half: ' + predictedRate([0.11, 0.12], 0.115, 0.8));
      t.expect(predictedRate(null, 0.5, 0.95) === 0 && predictedRate([0.1, 0.2], 0.5, 0.95) === 0, 'no window, or an aim outside it, predicts nothing');
      const A = aim();
      const fake = { skill: 0.95, shots: { 'ramp cradle L': { tried: 40, made: 30 }, 'vapors cradle R': { tried: 40, made: 10 }, 'lock cradle R': { tried: 4, made: 0 } } };
      const rows = Object.fromEntries(shotTable(fake, A).map((x) => [`${x.shot} ${x.from} ${x.side}`, x]));
      t.expect(rows['ramp cradle L'].window && rows['ramp cradle L'].predicted === 1 && !rows['ramp cradle L'].flag, 'the ramp made 75% against a 100% prediction is not flagged');
      t.expect(rows['vapors cradle R'].flag, 'the Vapors made 25% against a 100% prediction is flagged');
      t.expect(!rows['lock cradle R'].flag && MIN_TRIES > 4, 'four tries are too few to judge');
      const r = simulate({ games: 4, skill: 0.95, seed: 3, rotate: true }), text = report(r, A);
      t.expect(Object.keys(r.shots).length > 0 && /beside their static windows/.test(text) && /made \d+\/\d+ \(\d+%\) in play; window \[/.test(text) && /predicts \d+%/.test(text), 'a run\'s report has the per-shot lines:\n' + text.split('\n').filter((l) => /in play/.test(l)).slice(0, 3).join('\n'));
      t.expect(/left:right \d+:\d+/.test(text), 'the report gives the side drains\' left:right split');
    },
  },
  // ---------------------------------------------------------------------------------------------- ruling 86 (W6-S5-04, game side)
  {
    name: 'Ruling 86 (W6-S5-04) audioList() lists every sfx cue the game ships: every case of synth(), each name the game asks sfx() for, and nothing else, beside the pieces and the beds',
    async run(t) {
      const list = await t.game('audioList'), want = synthCases();
      t.expect(Array.isArray(list.cues) && list.cues.length === want.length && want.every((n) => list.cues.includes(n)), `cues ${list.cues && list.cues.length}, synth() has ${want.length}: missing ${want.filter((n) => !(list.cues || []).includes(n)).join(', ') || 'none'}`);
      t.expect(new Set(list.cues).size === list.cues.length, 'no name twice');
      const asked = new Set(['main.js', 'ui/screens.js', 'ui/audio.js'].flatMap((f) => [...src(f).matchAll(/sfx\('(\w+)'/g)].map((m) => m[1])));
      t.expect([...asked].every((n) => list.cues.includes(n)), 'every cue the game asks sfx() for by name is listed: ' + [...asked].filter((n) => !list.cues.includes(n)).join(', '));
      for (const n of ['flip', 'bumper', 'jackpot', 'superJackpot', 'wizard', 'modeStart', 'valleyHit', 'uiFocus']) t.expect(list.cues.includes(n), n + ' is listed');
      t.expect(list.music.length >= 6 && list.ambience.length >= 6, `the pieces (${list.music.length}) and beds (${list.ambience.length}) are still listed`);
      const r = await t.game('cueRender', list.cues.find((n) => n === 'bumper'), { seconds: 0.5 });
      t.expect(r && r.peak > 0, 'a listed cue renders: ' + JSON.stringify(r && { peak: r.peak }));
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S6-03 the real-phone readout
  {
    name: 'W6-S6-03 with ?debug=physics a corner shows the frame rate and the quality tier, for the owner\'s real-phone check (CD-WF6-11); without it there is none, and it takes no input',
    url: 'index.html?debug=physics',
    async run(t) {
      await t.waitIdle(30000);
      const read = () => t.page.evaluate(() => { const e = document.getElementById('debug-fps'); return e ? e.textContent : null; });
      const RE = /^\d+ fps · (high|medium|low|2d)$/;
      // it reads once a second, so it may still name the flat table the title is drawn on while the 3D one is built: wait for it to catch up
      const shown = (s) => (s.view === '3d' ? s.tier : s.view);
      let text = await read(), s = await t.state();
      for (let i = 0; i < 80 && !(RE.test(text || '') && text.endsWith(shown(s))); i++) { await t.page.waitForTimeout(100); text = await read(); s = await t.state(); }
      t.expect(RE.test(text || ''), 'the corner reads the frame rate and the tier: ' + JSON.stringify(text));
      t.expect(!!text && text.endsWith(shown(s)), `it names the table's tier (${s.view} ${s.tier}): ${text}`);
      t.expect(await t.page.evaluate(() => getComputedStyle(document.getElementById('debug-fps')).pointerEvents === 'none'), 'it takes no input');
      await t.page.goto(t.page.url().replace('?debug=physics', ''), { waitUntil: 'load' });
      await t.page.waitForFunction(() => !!window.__game);
      await t.waitFrames(30);
      t.expect((await read()) === null, 'without ?debug=physics there is no readout');
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S6-05 the long-session soak
  {
    name: 'W6-S6-05 a long session leaks nothing: after one of everything (the objects a first multiball, Valley or tier swap makes once), ten attract games with three forced multiballs and a Valley and the tiers switched high, low, 2d, medium, high twice leave the GPU objects where they were, the textures at their post-boot count and the heap within 4 MB; a 60 s frame window is logged beside the 3 s one',
    slow: true,
    async run(t) {
      await t.waitIdle(30000);
      const settle = async () => { await t.waitIdle(30000); await t.waitFrames(30); };
      const tier = async (n) => { const r = await t.game('act', 'tier', n); await settle(); return r; };
      const gc = async () => { const c = await t.page.context().newCDPSession(t.page); await c.send('HeapProfiler.collectGarbage'); await c.send('HeapProfiler.collectGarbage'); await c.detach(); };
      const mem = async () => {
        await t.waitFrames(10); await gc();
        const s = await t.state(), m = (s.gfx && s.gfx.memory) || {};
        return { view: s.view, tier: s.tier, geometries: m.geometries, textures: m.textures, heap: await t.memoryMB() };
      };
      await tier('high');
      const base = await mem();
      t.log('post-boot baseline at high: ' + JSON.stringify(base));
      t.expect(base.view === '3d' && base.geometries > 0 && base.textures > 0, 'the 3D table is up at High: ' + JSON.stringify(base));
      // one of everything first: a few objects are made once, the first time a thing happens (measured: +4 in the first demo game, +1 in the first
      // Grand Soak, +1 in the first tier swap, and none again however often it repeats), so the leak check is against the table after that
      const play = async (k) => { for (let i = 0; i < k; i++) await t.game('step', 1200); };
      for (const kind of [null, 'arlington', 'soak', 'valley']) { await t.game('act', 'demo', true); await t.game('step', 240); if (kind) await t.game('act', 'multiball', kind); await play(15); }
      for (const n of ['high', 'low', '2d', 'medium', 'high']) await tier(n);
      const warm = await mem();
      t.log('after one of everything: ' + JSON.stringify(warm) + ` (${warm.geometries - base.geometries} geometries made once)`);
      t.expect(warm.geometries - base.geometries <= 8 && warm.textures === base.textures, `one of everything makes at most 8 geometries once and no texture: +${warm.geometries - base.geometries} geometries, textures ${base.textures} -> ${warm.textures}`);
      // the attract demo is endless practice (every drain is saved), so a 'game' here is a fresh demo game played for 150 s of table time, stepped
      // 10 s at a time and drawn after each step
      const forced = { 2: 'arlington', 4: 'soak', 6: 'arlington', 8: 'valley' }, cycles = { 3: true, 7: true };
      const tiers = [];
      let valley = false, multiballs = 0, played = 0;
      for (let g = 1; g <= 10; g++) {
        await t.game('act', 'demo', true);
        await t.game('step', 240);
        if (forced[g]) { await t.game('act', 'multiball', forced[g]); if (forced[g] === 'valley') valley = true; else multiballs++; }
        if (cycles[g]) for (const n of ['high', 'low', '2d', 'medium', 'high']) tiers.push(n + ' ' + (await tier(n)));
        await play(15);
        const s = await t.state();
        if (s.demo && s.scene === 'game' && s.t >= 150) played++;
      }
      t.expect(played === 10, `ten attract games of 150 s each played (${played})`);
      t.expect(multiballs === 3 && valley, `three multiballs and the Valley forced (${multiballs}, ${valley})`);
      t.log('tier switches: ' + tiers.join(', '));
      await tier('high');
      const end = await mem();
      t.log('after the soak at high: ' + JSON.stringify(end) + `; heap ${end.heap == null || base.heap == null ? '?' : (end.heap - base.heap).toFixed(1)} MB over the post-boot baseline, ${end.heap == null || warm.heap == null ? '?' : (end.heap - warm.heap).toFixed(1)} MB over the warmed one`);
      t.equal([end.view, end.geometries, end.textures], [warm.view, warm.geometries, base.textures], 'the GPU objects are where they were before the ten games, the textures at their post-boot count');
      if (base.heap != null && end.heap != null) t.expect(end.heap - base.heap < 4, `the heap grew ${(end.heap - base.heap).toFixed(1)} MB over the post-boot baseline, under 4 MB`);
      // the frame rate after the soak: a 3 s window and a 60 s one, logged (the governor is off under __TEST__; a frame budget belongs to m5)
      const f3 = await t.frameCost(3000), f60 = await t.frameCost(60000);
      t.log(`frame windows after the soak: 3 s ${f3.fps} fps (${f3.taskMs} ms main thread a frame), 60 s ${f60.fps} fps (${f60.taskMs} ms)`);
      t.expect(f60.frames > 0 && f3.frames > 0, 'both windows drew frames');
    },
  },
];
