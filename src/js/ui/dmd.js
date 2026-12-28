// The 128×32 dot-matrix display: a brightness buffer (0–3 per dot) composed from a score screen, callouts with
// priorities, and small animations, drawn as glowing amber dots on a DOM canvas. Original pixel font (5×7).

export const DW = 128, DH = 32;

// 5×7 glyphs, each row 5 bits (MSB = left column)
const G5 = {
  ' ': [0, 0, 0, 0, 0, 0, 0], A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31], M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10],
  X: [17, 17, 10, 4, 10, 17, 17], Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31], 3: [31, 2, 4, 2, 1, 17, 14],
  4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12],
  '.': [0, 0, 0, 0, 0, 12, 12], ',': [0, 0, 0, 0, 12, 4, 8], ':': [0, 12, 12, 0, 12, 12, 0], '!': [4, 4, 4, 4, 4, 0, 4],
  '?': [14, 17, 1, 2, 4, 0, 4], "'": [12, 4, 8, 0, 0, 0, 0], '-': [0, 0, 0, 31, 0, 0, 0], '/': [1, 1, 2, 4, 8, 16, 16],
  '&': [12, 18, 20, 8, 21, 18, 13], $: [4, 15, 20, 14, 5, 30, 4], '%': [24, 25, 2, 4, 8, 19, 3], '°': [12, 18, 18, 12, 0, 0, 0],
  '·': [0, 0, 0, 12, 12, 0, 0], '#': [10, 10, 31, 10, 31, 10, 10], '(': [2, 4, 8, 8, 8, 4, 2], ')': [8, 4, 2, 2, 2, 4, 8],
  '+': [0, 4, 4, 31, 4, 4, 0], '=': [0, 0, 31, 0, 31, 0, 0], '>': [8, 4, 2, 1, 2, 4, 8], '<': [2, 4, 8, 16, 8, 4, 2],
};

export function textWidth(s, scale = 1) { return s.length * 6 * scale - scale; }

// Derby Day's horses (W3-S1-04: they were 5×5 squares): 7×5 dots facing the finish, head up, in two steps of a gallop (the first under reduced
// motion); each row 7 bits, the left column the high bit
export const HORSE = [[3, 70, 60, 34, 65], [3, 70, 60, 20, 36]];
// W4-S1-03: in full motion a horse that has left the gate kicks up dust (dim dots behind its hooves, swapping with its step), and yours leans a
// dot forward (head and neck) for the first `leanMs` of the race callout, which the game shows as you surge. None of it under reduced motion.
export const DERBY_FX = { leanMs: 280, dustFrom: 5 };

const SHORT_ENTITLE = { 'SUPER JACKPOT LIT': 'SUPER LIT', 'EXTRA BALL LIT': 'EB LIT', 'GRAND SOAK LIT': 'SOAK LIT', 'VALLEY IS LIT': 'VALLEY LIT' };
const SHORT_AWARD = { 'SUPER JACKPOT': 'SUPER JP', 'RAID COMPLETE': 'RAID WON' };
const niceLabel = (s) => String(s || '').toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
const isHardFlush = (c) => (c.prio || 0) >= 4 || c.text === 'TILT' || c.text === 'GAME OVER';
const animKind = (c) => (typeof c.anim === 'string' ? c.anim : c.anim && c.anim.kind);
const isSceneCue = (c) => { const k = animKind(c); return isHardFlush(c) || k === 'wizard' || k === 'multiball' || k === 'mode'; };
const sceneFamily = (c) => { const k = animKind(c); return k === 'mode' || k === 'derby' ? 'mode' : k === 'multiball' ? 'multiball' : k === 'wizard' ? 'wizard' : null; };
const fitAward = (name, sub) => { const full = `${name} ${sub}`; return full.length <= 21 ? full : `${SHORT_AWARD[name] || name} ${sub}`; };

/** Group same-switch prio >= 3 DMD awards so stacked hits keep both entitlements or both win names & amounts (W4-S4-04). */
export function batchDmdCues(list) {
  if (!list || list.length <= 1) return list ? list.slice() : [];
  const groups = [], byCause = new Map();
  for (const c of list) {
    if (!c.cause) { groups.push([c]); continue; }
    let g = byCause.get(c.cause);
    if (!g) { g = []; byCause.set(c.cause, g); groups.push(g); }
    g.push(c);
  }
  const out = [];
  for (const g of groups) {
    if (g.length <= 1) { out.push(g[0]); continue; }
    const hard = g.filter(isHardFlush);
    if (hard.length) { out.push(hard[hard.length - 1]); continue; }
    const hi = g.filter((c) => (c.prio || 0) >= 3);
    if (hi.length <= 1) { out.push(...g); continue; }
    const [a, b, ...rest] = hi;
    const pairable = !isSceneCue(a) && !isSceneCue(b);
    if (pairable && a.sub && a.sub === b.sub) {
      const t1 = SHORT_ENTITLE[a.text] || a.text, t2 = SHORT_ENTITLE[b.text] || b.text;
      const title = `${t1} + ${t2}`;
      const vaporsBoth = (a.text === 'SUPER JACKPOT LIT' || b.text === 'SUPER JACKPOT LIT') && (a.text === 'HURRY UP' || b.text === 'HURRY UP');
      out.push({
        ...a,
        text: title.length <= 21 ? title : `${a.text} + ${b.text}`,
        sub: a.sub,
        ms: Math.max(a.ms || 1500, b.ms || 1500, 2000),
        prio: 3,
        anim: a.anim || b.anim || null,
        retire: vaporsBoth ? 'vaporsEntitle' : null,
        live: `${niceLabel(a.text)} and ${niceLabel(b.text)}. ${niceLabel(a.sub)}.`,
        paired: [a.text, b.text],
      });
    } else if (pairable && a.sub && b.sub && String(a.sub).length <= 12 && String(b.sub).length <= 12) {
      out.push({
        ...a,
        text: fitAward(a.text, a.sub),
        sub: fitAward(b.text, b.sub),
        ms: Math.max(a.ms || 1500, b.ms || 1500) + 100,
        prio: 3,
        anim: a.anim || b.anim || 'jackpot',
        stackReceipt: true,
        live: `${niceLabel(a.text)} ${a.sub}. ${niceLabel(b.text)} ${b.sub}.`,
        paired: [`${a.text} ${a.sub}`, `${b.text} ${b.sub}`],
      });
    } else {
      out.push(a, { ...b, keepPeer: true });
    }
    for (const r of rest) out.push({ ...r, keepPeer: true });
  }
  return out;
}

export class DMD {
  constructor() {
    this.buf = new Uint8Array(DW * DH);
    this.queue = [];      // pending callouts
    this.cur = null;      // the callout on screen
    this.t = 0;
    this.still = false;   // reduced motion: callouts are static frames (set by frame)
    this.art = {};        // id → Uint8Array(40×32) of 0–3 dot levels (dithered paintings for mode intros)
  }
  clear() { this.buf.fill(0); }
  px(x, y, v = 3) { x |= 0; y |= 0; if (x >= 0 && x < DW && y >= 0 && y < DH && v > this.buf[y * DW + x]) this.buf[y * DW + x] = v; }
  rect(x, y, w, h, v = 3, fill = false) {
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) if (fill || i === 0 || j === 0 || i === w - 1 || j === h - 1) this.px(x + i, y + j, v);
  }
  text(s, x, y, scale = 1, v = 3) {
    s = String(s).toUpperCase();
    for (const ch of s) {
      const g = G5[ch] || G5['?'];
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r] & (16 >> c)) {
        for (let a = 0; a < scale; a++) for (let b = 0; b < scale; b++) this.px(x + c * scale + a, y + r * scale + b, v);
      }
      x += 6 * scale;
    }
  }
  center(s, y, scale = 1, v = 3) { this.text(s, Math.round((DW - textWidth(s, scale)) / 2), y, scale, v); }
  /** Wrap to lines of at most n characters. */
  static wrap(s, n = 21) {
    const out = []; let line = '';
    for (const w of String(s).split(' ')) {
      if ((line + ' ' + w).trim().length > n) { if (line) out.push(line); line = w; } else line = (line + ' ' + w).trim();
    }
    if (line) out.push(line);
    return out;
  }

  push(c, keepFn = null) {
    // W4-P-N02 / W4-S4-04 / W5-S4-04: reject already-expired pushes when guarded, higher priority interrupts, prio >= 3
    // preempts equal-prio (except same-switch keepPeer), scene transitions flush lower-prio & superseded same-family intros.
    if (keepFn && !keepFn(c)) return false;
    if (keepFn) this.prune(keepFn);
    const item = { ...c, start: null };
    item.ms = Math.max(c.ms || 1500, this.scrollMs(c));
    const p = c.prio || 0;
    const curP = this.cur ? (this.cur.prio || 0) : -1;
    const hardFlush = isHardFlush(c);
    const isScene = isSceneCue(c);
    const fam = sceneFamily(c);
    if (hardFlush) this.queue.length = 0;
    else if (isScene) {
      this.queue = this.queue.filter((q) => {
        if ((q.prio || 0) < p) return false;
        const qf = sceneFamily(q);
        if (!fam || !qf) return true;
        if (fam === 'wizard') return false;
        if (fam === 'multiball') return qf !== 'multiball' && qf !== 'wizard';
        return qf !== fam;
      });
    }
    const sameSwitchPeer = !!(this.cur && c.keepPeer && !hardFlush && c.cause && this.cur.cause === c.cause && p === curP);
    if (sameSwitchPeer) {
      const idx = this.queue.findIndex((q) => (q.prio || 0) < p);
      if (idx >= 0) this.queue.splice(idx, 0, item);
      else this.queue.push(item);
      if (this.queue.length > 3) this.queue.length = 3;
    } else if (!this.cur || p > curP || (p >= 3 && p >= curP)) {
      if (this.cur && !isScene && p < 4 && curP >= 2 && curP < p) {
        this.queue.unshift(this.cur);
        if (this.queue.length > 3) this.queue.length = 3;
      }
      this.cur = item;
    } else {
      if (p <= 1) {
        const idx = this.queue.findIndex((q) => (q.prio || 0) <= 1);
        if (idx >= 0) this.queue.splice(idx, 1);
      }
      this.queue.push(item);
      if (this.queue.length > 3) this.queue.splice(0, this.queue.length - 3);
    }
    return true;
  }
  /** Retire spent pending or active instructions whose condition is no longer true (W4-S4-04 / W4-S1-06 / W5-S4-04). */
  prune(keepFn) {
    this.queue = this.queue.filter((q) => keepFn(q));
    if (this.cur && !keepFn(this.cur)) {
      this.cur = this.queue.shift() || null;
      if (this.cur) this.cur.start = null;
      return true;
    }
    return false;
  }
  /** Remaining play-time milliseconds for the active callout (full duration if not yet rendered). */
  remaining(now = this.t) {
    if (!this.cur) return 0;
    const ms = this.cur.ms || 1500;
    return this.cur.start == null ? ms : Math.max(0, ms - (now - this.cur.start));
  }
  get busy() { return !!this.cur; }
  /** How long a callout must stay up for each line that scrolls (see drawCallout and scrollLine) to make one full pass. */
  scrollMs(c) {
    const a = c.anim, kind = typeof a === 'string' ? a : a && a.kind;
    if (!c.sub || kind === 'reels' || kind === 'derby') return 0;
    if ((kind === 'mode' || kind === 'multiball' || kind === 'wizard') && this.art[a.id || kind]) {
      const w = textWidth(c.sub);
      return w > DW - 44 ? 500 + 30 * (w + 30) : 0;
    }
    const title = c.text || '', sub = DMD.wrap(c.sub, 21).join(' ');
    let w = textWidth(sub) > DW - 2 ? textWidth(sub) : 0;
    if (textWidth(title, 2) > DW - 4 && textWidth(title) > DW - 2) w = Math.max(w, textWidth(title));
    return w ? 400 + 28 * (w + 40) : 0;
  }

  /** Compose one frame. base(dmd) draws the idle screen (score, ball, mode). `reduced` holds callouts still; optional `keepFn` enforces live-state freshness across active and dequeued items (W5-S4-04). */
  frame(now, base, reduced = false, keepFn = null) {
    this.t = now; this.still = reduced;
    this.clear();
    let pruned = keepFn ? this.prune(keepFn) : false;
    while (this.cur) {
      if (this.cur.start == null) this.cur.start = now;
      const age = now - this.cur.start;
      if (age > (this.cur.ms || 1500)) {
        this.cur = this.queue.shift() || null;
        if (keepFn) while (this.cur && !keepFn(this.cur)) { pruned = true; this.cur = this.queue.shift() || null; }
        if (this.cur) this.cur.start = now;
        continue;
      }
      break;
    }
    if (this.cur) this.drawCallout(this.cur, now - this.cur.start);
    else base(this);
    return pruned;
  }

  drawCallout(c, age) {
    const a = c.anim;
    const kind = typeof a === 'string' ? a : a && a.kind;
    if (kind === 'reels') return this.reels(c, age);
    if (kind === 'derby') return this.derby(c, age);
    const blink = ['jackpot', 'multiball', 'wizard', 'eb', 'skill', 'row'].includes(kind);
    if (blink && (this.still || (Math.floor(age / 200) % 2 === 0 && age < 700))) this.rect(0, 0, DW, DH, 2);   // 2.5 Hz at most (the limit is 3); steady under reduced motion
    const at = this.still ? 0 : age;
    if (kind === 'boil') for (let i = 0; i < 18; i++) { const x = (i * 37 + 11) % DW, y = DH - 1 - ((at / 30 + i * 13) % DH); this.px(x, y, 1); this.px(x + 1, y, 1); }
    if (kind === 'tower') { const u = Math.min(1, Math.max(0, age / 750)); const h = this.still ? 30 : Math.round(30 * (1 - Math.pow(1 - u, 3))); for (let y = 0; y < h; y++) { this.px(4, DH - 1 - y, 1); this.px(8, DH - 1 - y, 1); if (y % 4 === 0) for (let x = 4; x <= 8; x++) this.px(x, DH - 1 - y, 1); } }
    const art = (kind === 'mode' || kind === 'multiball' || kind === 'wizard') && this.art[a.id || kind];
    if (art) {
      // painting on the left (slides in), title and goal wrapped on the right
      // title (one or two lines) on the right, the objective as one scrolling line under it, the art on the left
      const lines = DMD.wrap(c.text || '', 14).slice(0, 2);
      const w = textWidth(c.sub || ''), room = DW - 44, rows = this.still && w > room;
      let y = lines.length > 1 ? 2 : 6;
      if (rows) this.rows(lines, DMD.wrap(c.sub, 14), c, age, blink, (s, yy, v) => this.text(s, 44, yy, 1, v));
      else for (const l of lines) { this.text(l, 44, y, 1, 3); y += 9; }
      if (c.sub && !rows) {
        const off2 = w <= room ? 0 : Math.max(0, (age - 500) / 30) % (w + 30);
        this.text(c.sub, 44 - Math.round(off2), y + 3, 1, 2);
      }
      for (let yy = 0; yy < DH; yy++) for (let x = 0; x < 43; x++) this.buf[yy * DW + x] = 0;   // keep scrolled text out of the art
      const su = Math.min(1, Math.max(0, age / 320));
      const off = this.still ? 0 : Math.round(40 * Math.pow(1 - su, 3));
      for (let yy = 0; yy < 32; yy++) for (let x = 0; x < 40; x++) { const v = art[yy * 40 + x]; if (v) this.px(x - off, yy, v); }
      return;
    }
    if (kind === 'mode') { this.rect(1, 1, DW - 2, DH - 2, 1); }
    const title = c.text || '';
    const big = textWidth(title, 2) <= DW - 4;
    const subLines = c.sub ? DMD.wrap(c.sub, 21) : [];
    if (this.still && this.scrollMs(c)) {   // the text would scroll: set it out in rows
      const framed = blink || kind === 'mode';
      if (!big) return this.rows(DMD.wrap(title, 21).slice(0, 2), subLines, c, age, framed, (s, y, v) => this.center(s, y, 1, v));
      this.center(title, framed ? 2 : 1, 2, 3);
      this.page(subLines, framed ? 1 : 2, c, age).forEach((l, i) => this.center(l, (framed ? 21 : 17) + i * 8, 1, 2));
      return;
    }
    if (big) {
      const y = subLines.length ? 2 : 9;
      this.center(title, y, 2, 3);
      if (subLines.length) this.scrollLine(subLines.join(' '), 21, age);
    } else {
      // two lines at most: the title on top (wrapped only if there is no sub line), the sub line scrolling under it
      const tl = subLines.length ? [title] : DMD.wrap(title, 21).slice(0, 2);
      let y = subLines.length ? 6 : Math.round((DH - tl.length * 9) / 2);
      for (const l of tl) { if (textWidth(l) > DW - 2) this.scrollLine(l, y, age, 3); else this.center(l, y, 1, 3); y += 10; }
      if (subLines.length) this.scrollLine(subLines.join(' '), y + 2, age, c.stackReceipt ? 3 : 2);
    }
  }
  /** Reduced motion: title and sub lines in whole rows, four to the display (three inside a frame); what is left over waits for its own page. */
  rows(title, sub, c, age, framed, put) {
    const per = framed ? 3 : 4, y0 = framed ? 3 : 1, pitch = framed ? 9 : 8;
    title.forEach((l, i) => put(l, y0 + i * pitch, 3));
    this.page(sub, per - title.length, c, age).forEach((l, i) => put(l, y0 + (title.length + i) * pitch, 2));
  }
  /** The lines of the page that is up: the callout's time is shared evenly between its pages. */
  page(lines, per, c, age) {
    const n = Math.ceil(lines.length / per), p = Math.max(0, Math.min(n - 1, Math.floor((age / (c.ms || 1500)) * n)));
    return lines.slice(p * per, (p + 1) * per);
  }
  scrollLine(s, y, age, v = 2) {
    const w = textWidth(s);
    if (w <= DW - 2) return this.center(s, y, 1, v);
    const off = Math.max(0, (age - 400) / 28) % (w + 40);
    this.text(s, Math.round(2 - off), y, 1, v);
  }
  reels(c, age) {
    // W5-S5-16: vertical scrolling strips clipped to [2..15], cubic ease-out into stopAt, plus 140 ms 2-dot lock bounce (static under reduced motion)
    const put = (x, y, v = 3) => { if (y >= 2 && y <= 15) this.px(x, y, v); };
    const fillRect = (x, y, w, h, v = 3) => { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) put(x + i, y + j, v); };
    const sym = {
      CHERRY: (x, y) => { fillRect(x + 2, y + 6, 4, 4, 3); fillRect(x + 8, y + 7, 4, 4, 3); put(x + 5, y + 3); put(x + 7, y + 2); put(x + 9, y + 4); },
      BELL: (x, y) => { fillRect(x + 4, y + 2, 6, 7, 3); fillRect(x + 2, y + 9, 10, 2, 3); put(x + 7, y + 12); },
      SHOE: (x, y) => { for (let i = 0; i < 9; i++) { put(x + 2, y + 3 + i); put(x + 11, y + 3 + i); } for (let i = 2; i < 12; i++) put(x + i, y + 2); },
      STEAM: (x, y) => { for (let i = 0; i < 10; i++) { put(x + 3 + Math.round(Math.sin(i * 0.9) * 1.5), y + 11 - i); put(x + 9 + Math.round(Math.sin(i * 0.9 + 2) * 1.5), y + 11 - i); } },
      STAR: (x, y) => { for (let i = -5; i <= 5; i++) { put(x + 7 + i, y + 7); put(x + 7, y + 7 + i); if (Math.abs(i) < 4) { put(x + 7 + i, y + 7 + i); put(x + 7 + i, y + 7 - i); } } },
    };
    const names = Object.keys(sym), n = names.length, PITCH = 14, BOUNCE_MS = 140;
    const reels = (c.anim && c.anim.reels) || ['STAR', 'STAR', 'STAR'];
    for (let r = 0; r < 3; r++) {
      const x = 4 + r * 18, stopAt = 500 + r * 250;
      this.rect(x - 1, 1, 16, 16, 1);
      const target = Math.max(0, names.indexOf(reels[r]));
      if (this.still || age >= stopAt + BOUNCE_MS) {
        sym[reels[r]](x, 2);
      } else if (age < stopAt) {
        const u = Math.min(1, Math.max(0, age / stopAt));
        const e = 1 - Math.pow(1 - u, 3);
        const spins = 5 + r * 2;
        const pos = target - spins * (1 - e);
        const baseIdx = Math.floor(pos);
        const dy = Math.round((pos - baseIdx) * PITCH);
        sym[names[((baseIdx % n) + n) % n]](x, 2 + dy);
        sym[names[(((baseIdx + 1) % n) + n) % n]](x, 2 + dy - PITCH);
      } else {
        const bu = (age - stopAt) / BOUNCE_MS;
        const bounce = Math.round(2.1 * Math.sin(bu * Math.PI) * (1 - 0.2 * bu));
        sym[reels[r]](x, 2 + bounce);
      }
    }
    if (this.still || age > 1000) { const lines = DMD.wrap(c.sub || '', 11); lines.slice(0, 2).forEach((l, i) => this.text(l, 60, 3 + i * 9, 1, 3)); }
    else this.text('THE VAPORS', 60, 7, 1, 2);
    this.text(c.text === 'THE VAPORS' ? 'MYSTERY' : '', 60, 23, 1, 2);
  }
  derby(c, age) {
    const h = (c.anim && c.anim.horses) || [0, 0, 0, 0];
    const names = ['YOU', 'POP', 'MSV', 'RED'];
    for (let i = 0; i < 4; i++) {
      const y = 1 + i * 8;
      this.text(names[i], 0, y, 1, i === 0 ? 3 : 2);
      const len = Math.round((h[i] / 100) * 100);
      for (let x = 0; x < 100; x += 4) this.px(22 + x, y + 6, 1);
      const step = this.still ? 0 : Math.floor(age / 120 + i) % 2, rows = HORSE[step], x0 = Math.max(18, 22 + len - 6);   // its nose at its place on the track
      const lean = !this.still && i === 0 && age < DERBY_FX.leanMs ? 1 : 0;
      for (let r = 0; r < 5; r++) for (let k = 0; k < 7; k++) if (rows[r] & (64 >> k)) this.px(x0 + k + (r < 2 ? lean : 0), y + 1 + r, i === 0 ? 3 : 2);
      if (!this.still && len >= DERBY_FX.dustFrom) { this.px(x0 - 1 - step, y + 5, 1); this.px(x0 - 2 + step, y + 4, 1); }
    }
    this.px(125, 0); for (let y = 0; y < 32; y += 2) this.px(125, y, 2);
  }
}

// W5-S5-03: level-2 amber lifted from #b45a12 (4.21:1) to #d47b1e (6.35:1 solid on #0c0704) for WCAG AA compliance
export const DMD_COLORS = ['#1b0f06', '#5a2a08', '#d47b1e', '#ffa63a'];
/** Paint the buffer as glowing dots on a 2D canvas. */
export function paintDMD(ctx, dmd, w, h, colors = DMD_COLORS) {
  const sx = w / DW, sy = h / DH, r = Math.min(sx, sy) * 0.42;
  ctx.fillStyle = '#0c0704';
  ctx.fillRect(0, 0, w, h);
  for (let lvl = 0; lvl < 4; lvl++) {
    ctx.fillStyle = colors[lvl];
    ctx.beginPath();
    for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
      if (dmd.buf[y * DW + x] !== lvl) continue;
      const cx = (x + 0.5) * sx, cy = (y + 0.5) * sy;
      ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }
}

/** Turn a painting into 40×32 DMD dots: cover-crop, luminance, 4×4 ordered dither to four levels. */
export function ditherArt(img) {
  const c = document.createElement('canvas'); c.width = 40; c.height = 32;
  const g = c.getContext('2d');
  const s = Math.max(40 / img.width, 32 / img.height);
  g.drawImage(img, (40 - img.width * s) / 2, (32 - img.height * s) / 2, img.width * s, img.height * s);
  const d = g.getImageData(0, 0, 40, 32).data, out = new Uint8Array(40 * 32);
  const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let i = 0; i < 40 * 32; i++) {
    const L = (0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]) / 255;
    const x = i % 40, y = (i / 40) | 0;
    out[i] = Math.max(0, Math.min(3, Math.floor(Math.pow(L, 0.8) * 3.6 + B[(y % 4) * 4 + (x % 4)] / 16 - 0.35)));
  }
  return out;
}

/**
 * Authored 40×32 silhouettes for mode and multiball intros (clean shapes read better on a dot display than dithered
 * paintings): drawn with canvas paths, then quantised to the four dot levels.
 */
export function makeSilhouettes() {
  const art = {};
  const draw = (id, fn) => {
    const c = document.createElement('canvas'); c.width = 40; c.height = 32;
    const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 40, 32);
    g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 1.6; g.lineCap = 'round'; g.lineJoin = 'round';
    fn(g);
    const d = g.getImageData(0, 0, 40, 32).data, out = new Uint8Array(1280);
    for (let i = 0; i < 1280; i++) out[i] = Math.min(3, Math.round((d[i * 4] / 255) * 3.2));
    art[id] = out;
  };
  const poly = (g, pts, fill = true) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); fill ? g.fill() : g.stroke(); };
  const steam = (g, x, y, h) => { g.globalAlpha = 0.6; g.beginPath(); for (let k = 0; k <= h; k++) g.lineTo(x + Math.sin(k * 0.8) * 1.5, y - k); g.stroke(); g.globalAlpha = 1; };
  draw('derby', (g) => {   // a galloping horse with a rider
    poly(g, [[6, 17], [12, 13], [24, 13], [29, 9], [33, 8], [35, 11], [31, 13], [30, 18], [27, 19], [14, 19]]);
    g.lineWidth = 2; for (const [x0, x1] of [[9, 4], [13, 16], [26, 31], [28, 24]]) { g.beginPath(); g.moveTo(x0 + 2, 18); g.lineTo(x1, 27); g.stroke(); }
    g.beginPath(); g.arc(21, 8, 2.2, 0, Math.PI * 2); g.fill(); poly(g, [[18, 13], [20, 9], [23, 10], [24, 13]]);
    g.lineWidth = 1; g.beginPath(); g.moveTo(2, 29); g.lineTo(38, 29); g.stroke();
  });
  draw('raid', (g) => {    // a club's front on the Row at night, its arched door shut, a searchlight's beam over it (W3-S1-04: it was a slot machine)
    g.fillRect(3, 12, 22, 17); poly(g, [[1, 12], [14, 6], [27, 12]]);
    g.fillStyle = '#000'; g.beginPath(); g.moveTo(10, 29); g.lineTo(10, 21); g.arc(14, 21, 4, Math.PI, 0); g.lineTo(18, 29); g.closePath(); g.fill();
    g.fillRect(5, 15, 3, 3); g.fillRect(20, 15, 3, 3);
    g.fillStyle = '#fff'; g.globalAlpha = 0.5; poly(g, [[35, 26], [22, 0], [31, 0]]); g.globalAlpha = 1;
    g.fillRect(33, 26, 5, 3); g.lineWidth = 1; g.beginPath(); g.moveTo(0, 30.5); g.lineTo(40, 30.5); g.stroke();
  });
  draw('tower', (g) => {   // a lattice observation tower on a ridge
    g.lineWidth = 1.2; g.beginPath(); g.moveTo(14, 29); g.lineTo(19, 9); g.moveTo(26, 29); g.lineTo(21, 9); g.stroke();
    for (let y = 12; y < 29; y += 4) { const w = (y - 9) * 0.25; g.beginPath(); g.moveTo(19 - w, y); g.lineTo(21 + w, y + 4); g.moveTo(21 + w, y); g.lineTo(19 - w, y + 4); g.stroke(); }
    g.fillRect(15, 5, 10, 4); g.fillRect(17, 2, 6, 2); g.beginPath(); g.moveTo(20, 2); g.lineTo(20, 0); g.stroke();
    poly(g, [[0, 31], [8, 27], [16, 29], [26, 28], [33, 26], [40, 29], [40, 32], [0, 32]]);
  });
  draw('tub', (g) => {     // a clawfoot tub on wheels, steaming
    poly(g, [[5, 14], [35, 14], [33, 22], [28, 25], [12, 25], [7, 22]]);
    g.beginPath(); g.arc(11, 27, 2.2, 0, Math.PI * 2); g.arc(29, 27, 2.2, 0, Math.PI * 2); g.fill();
    steam(g, 14, 12, 9); steam(g, 20, 12, 10); steam(g, 26, 12, 8);
  });
  draw('coaster', (g) => { // a wooden coaster hill
    g.lineWidth = 1.8; g.beginPath(); for (let x = 0; x <= 40; x++) g.lineTo(x, 22 - Math.sin((x / 40) * Math.PI * 1.6) * 14); g.stroke();
    g.lineWidth = 1; for (let x = 3; x < 40; x += 5) { const y = 22 - Math.sin((x / 40) * Math.PI * 1.6) * 14; g.beginPath(); g.moveTo(x, y); g.lineTo(x, 31); g.stroke(); }
    g.fillRect(12, 4, 6, 3);
  });
  draw('soak', (g) => {    // a bathhouse front with a dome, steaming
    g.fillRect(5, 16, 30, 13); g.beginPath(); g.arc(20, 16, 6, Math.PI, 0); g.fill(); g.fillRect(19, 7, 2, 4);
    g.fillStyle = '#000'; for (let a = 0; a < 5; a++) { g.beginPath(); g.arc(9 + a * 5.5, 25, 1.8, Math.PI, 0); g.rect(7.2 + a * 5.5, 25, 3.6, 4); g.fill(); }
    g.fillStyle = '#fff'; steam(g, 8, 14, 9); steam(g, 32, 14, 9);
  });
  draw('multiball', (g) => { // the Arlington's twin towers
    g.fillRect(4, 18, 32, 11); g.fillRect(9, 9, 7, 20); g.fillRect(24, 9, 7, 20);
    poly(g, [[8, 9], [12.5, 3], [17, 9]]); poly(g, [[23, 9], [27.5, 3], [32, 9]]);
    g.fillStyle = '#000'; for (let x = 6; x < 35; x += 4) g.fillRect(x, 21, 2, 3);
  });
  draw('wizard', (g) => {  // the valley of the vapors: ridges and rising steam
    poly(g, [[0, 30], [9, 18], [15, 23], [23, 13], [31, 21], [40, 16], [40, 32], [0, 32]]);
    g.lineWidth = 1.4; steam(g, 12, 19, 14); steam(g, 22, 14, 13); steam(g, 30, 19, 15);
  });
  return art;
}
