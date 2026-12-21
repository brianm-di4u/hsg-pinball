// Pipeline dec12 Wave 2, Batch W2-B10 (WF-2 spatial_blockout):
// - W2-P-N03: Local High Scores card & table fit guarded 320..430 portrait and desktop at 100-130% text with 9-digit scores,
//             zero horizontal panning, >=44x44 controls with visible focus, surviving rows/selection across rotation, and
//             isolated hosted Share Score payload independent of local tab switches.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOT_DIR = process.env.W2_B10_SHOT_DIR || '';

function makeSeededTables() {
  const mk = (base, diff) => Array.from({ length: 10 }, (_, i) => ({
    initials: i === 0 ? 'WWW' : i === 9 ? 'MMM' : 'HS' + i,
    score: i === 0 ? base : Math.max(10000, base - (i + 1) * 11111111),
    difficulty: diff,
    date: '2026-12-20',
  }));
  return {
    3: [...mk(987654321, 'easy'), ...mk(999999999, 'standard'), ...mk(876543210, 'expert')],
    5: [...mk(765432109, 'easy'), ...mk(912345678, 'standard'), ...mk(955555555, 'expert')],
  };
}

export const tests = [
  {
    name: 'W2-P-N03 screens.js gives scores() a scoped scores-screen class and main.css removes the rigid 260px minimum width',
    node: true,
    async run(t) {
      const scr = fs.readFileSync(path.join(GAME, 'src/js/ui/screens.js'), 'utf8');
      const css = fs.readFileSync(path.join(GAME, 'src/styles/main.css'), 'utf8');
      const idx = scr.indexOf('scores(back');
      const block = scr.slice(idx, idx + 1200);
      t.expect(/class="[^"]*\bscores-screen\b/.test(block), 'screens.js scores() sets scoped class scores-screen');
      t.expect(/\.scores-screen\b/.test(css), 'main.css styles scoped .scores-screen');
      t.expect(!/\.scores\s*\{[^}]*min-width\s*:\s*min\(260px/.test(css), 'main.css removes rigid 260px table min-width');
    },
  },
  {
    name: 'W2-P-N03 browser (guarded 320/360/390/430 portrait & desktop, 100% & 130% text, 9-digit score): local High Scores fits without sideways panning, preserves >=44px focusable controls, survives rotation, and keeps hosted Share Score separate & immutable',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: false });

      // Seed all 6 divisions with 10 rows including 9-digit scores and wide initials
      const seeded = makeSeededTables();
      await t.page.evaluate((sc) => {
        localStorage.setItem('hsg-pinball:scores', JSON.stringify({ v: 1, table: sc[3] }));
        localStorage.setItem('hsg-pinball:scores5', JSON.stringify({ v: 1, table: sc[5] }));
      }, seeded);
      await t.reload();
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: false });

      const readAllLists = () => t.page.evaluate(() => {
        const read = (k) => (JSON.parse(localStorage.getItem(k) || '{}').table || []);
        const by = (rows) => Object.fromEntries(['easy', 'standard', 'expert'].map((d) => [d, rows.filter((r) => (r.difficulty || 'standard') === d).sort((a, b) => b.score - a.score).slice(0, 10)]));
        return { 3: by(read('hsg-pinball:scores')), 5: by(read('hsg-pinball:scores5')) };
      });
      const beforeLists = await readAllLists();

      const measureCard = (guardPx) => t.page.evaluate((guard) => {
        const card = document.querySelector('#screens .screen');
        const tbl = document.querySelector('#screens .scores');
        const cs = getComputedStyle(card);
        const cr = card.getBoundingClientRect();
        const tr = tbl.getBoundingClientRect();
        const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
        const bL = parseFloat(cs.borderLeftWidth) || 0, bR = parseFloat(cs.borderRightWidth) || 0;
        const innerL = cr.left + bL + padL, innerR = cr.right - bR - padR;
        const vw = window.innerWidth;
        const rows = [...tbl.querySelectorAll('tbody tr')];
        let maxGlyphR = 0, minGlyphL = Infinity, truncatedCells = 0;
        for (const row of rows) {
          for (const td of row.querySelectorAll('td')) {
            const range = document.createRange();
            range.selectNodeContents(td);
            const gr = range.getBoundingClientRect();
            if (gr.width > 0) {
              maxGlyphR = Math.max(maxGlyphR, gr.right);
              minGlyphL = Math.min(minGlyphL, gr.left);
            }
            if (td.scrollWidth > td.clientWidth + 1) truncatedCells++;
          }
        }
        const ctrls = [...card.querySelectorAll('button, a')].filter((el) => {
          const st = getComputedStyle(el);
          return st.display !== 'none' && st.visibility !== 'hidden';
        }).map((el) => {
          const r = el.getBoundingClientRect();
          return {
            id: el.id || el.dataset.balls || el.dataset.diff || el.className,
            text: el.textContent.trim(),
            w: +r.width.toFixed(1),
            h: +r.height.toFixed(1),
            left: +r.left.toFixed(1),
            right: +r.right.toFixed(1),
            overflowX: el.scrollWidth > el.clientWidth + 1,
          };
        });
        return {
          vw,
          vh: window.innerHeight,
          hasScoped: card.classList.contains('scores-screen'),
          cardLeft: +cr.left.toFixed(1),
          cardRight: +cr.right.toFixed(1),
          innerL: +innerL.toFixed(1),
          innerR: +innerR.toFixed(1),
          cardClientW: card.clientWidth,
          cardScrollW: card.scrollWidth,
          tblClientW: tbl.clientWidth,
          tblScrollW: tbl.scrollWidth,
          tblRight: +tr.right.toFixed(1),
          maxGlyphR: +maxGlyphR.toFixed(1),
          minGlyphL: +minGlyphL.toFixed(1),
          truncatedCells,
          rowCount: rows.length,
          firstRow: rows[0] ? rows[0].textContent.replace(/\s+/g, ' ').trim() : '',
          lastRow: rows[rows.length - 1] ? rows[rows.length - 1].textContent.replace(/\s+/g, ' ').trim() : '',
          guardRightLimit: vw - guard,
          ctrls,
        };
      }, guardPx);

      const assertFit = (m, label, guardPx) => {
        t.expect(m.cardScrollW <= m.cardClientW + 1, `${label}: no horizontal card overflow (scrollW=${m.cardScrollW} <= clientW=${m.cardClientW})`);
        t.expect(m.tblScrollW <= m.tblClientW + 1, `${label}: no horizontal table overflow (scrollW=${m.tblScrollW} <= clientW=${m.tblClientW})`);
        t.expect(m.tblRight <= m.innerR + 1, `${label}: table right ${m.tblRight} fits inside card content ${m.innerR}`);
        t.expect(m.maxGlyphR <= m.innerR + 1, `${label}: rightmost score glyph ${m.maxGlyphR} fits inside card content ${m.innerR}`);
        if (guardPx > 0) {
          t.expect(m.cardLeft >= guardPx - 0.5 && m.cardRight <= m.guardRightLimit + 0.5, `${label}: card [${m.cardLeft}, ${m.cardRight}] stays within ${guardPx}px guards [${guardPx}, ${m.guardRightLimit}]`);
          t.expect(m.maxGlyphR <= m.guardRightLimit + 0.5, `${label}: rightmost glyph ${m.maxGlyphR} clears ${guardPx}px Android guard ${m.guardRightLimit}`);
        }
        t.equal(m.truncatedCells, 0, `${label}: zero truncated score cells`);
        t.equal(m.rowCount, 10, `${label}: all 10 ranked rows rendered`);
        for (const c of m.ctrls) {
          t.expect(c.w >= 43.9 && c.h >= 43.9, `${label}: control ${c.id} (${c.text}) >= 44x44 (${c.w}x${c.h})`);
          t.expect(c.right <= m.cardRight + 1 && c.left >= m.cardLeft - 1, `${label}: control ${c.id} [${c.left},${c.right}] stays inside card [${m.cardLeft},${m.cardRight}]`);
          t.expect(!c.overflowX, `${label}: control ${c.id} (${c.text}) has no horizontal clipping`);
        }
      };

      const checkVisibleFocus = async (sel, label) => {
        await t.page.locator(sel).focus();
        await t.page.keyboard.press('Tab');
        await t.page.keyboard.press('Shift+Tab');
        const f = await t.page.evaluate((s) => {
          const el = document.querySelector(s);
          const cs = getComputedStyle(el);
          return {
            active: document.activeElement === el,
            outlineW: parseFloat(cs.outlineWidth) || 0,
            outlineStyle: cs.outlineStyle,
            shadow: cs.boxShadow,
          };
        }, sel);
        t.expect(f.active && f.outlineW >= 2 && f.outlineStyle !== 'none', `${label}: ${sel} has visible keyboard focus (outline=${f.outlineW}px ${f.outlineStyle})`);
      };

      const isMobile = t.viewport === 'mobile';
      const widths = isMobile ? [320, 360, 390, 430] : [1280];

      // 1. Local-only route from Title across widths and 100%/130% text
      await t.page.click('#b-scores');
      await t.page.waitForSelector('#screens .scores tbody tr');

      for (const w of widths) {
        const h = isMobile ? (w === 320 ? 568 : w === 360 ? 640 : w === 390 ? 844 : 932) : 800;
        const guard = isMobile ? 32 : 0;
        await t.page.setViewportSize({ width: w, height: h });
        if (isMobile) {
          await t.game('backGuard', { android: true });
          await t.page.evaluate(() => {
            const st = document.documentElement.style;
            st.setProperty('--sat', '28px'); st.setProperty('--sab', '22px');
          });
        }
        for (const sc of [1, 1.3]) {
          await t.game('applySettings', { textScale: sc });
          await t.waitFrames(2);
          const m = await measureCard(guard);
          assertFit(m, `title ${w}x${h} @${Math.round(sc * 100)}%`, guard);
          if (w === 320 && sc === 1.3) {
            t.expect(m.firstRow.includes('999,999,999'), `title 320 @130% shows 9-digit score (${m.firstRow})`);
            if (SHOT_DIR) await t.page.screenshot({ path: path.join(SHOT_DIR, `${process.env.W2_B10_TAG || 'after'}-title-320-130-top.png`) });
            // Cycle all 6 divisions via click & keyboard
            for (const b of [5, 3]) {
              await t.page.click(`[data-balls="${b}"]`);
              for (const d of ['easy', 'expert', 'standard']) {
                await t.page.click(`[data-diff="${d}"]`);
                const mm = await measureCard(guard);
                assertFit(mm, `title 320 @130% ${b}b/${d}`, guard);
                t.expect(mm.firstRow.includes(','), `title 320 @130% ${b}b/${d}: grouped score shown (${mm.firstRow})`);
              }
            }
            // Keyboard focus check on adjacent selectors & Back button
            await checkVisibleFocus('[data-balls="3"]', '320 @130%');
            await checkVisibleFocus('[data-diff="standard"]', '320 @130%');
            await checkVisibleFocus('#b-back', '320 @130%');
            // Scroll vertically to rank 10
            const rank10 = await t.page.evaluate(() => {
              const card = document.querySelector('#screens .screen');
              const row = document.querySelector('#screens .scores tbody tr:last-child');
              row.scrollIntoView({ block: 'center', inline: 'nearest' });
              const cr = card.getBoundingClientRect(), rr = row.getBoundingClientRect();
              const num = row.querySelector('td.num');
              const range = document.createRange(); range.selectNodeContents(num);
              const gr = range.getBoundingClientRect();
              return {
                text: row.textContent.replace(/\s+/g, ' ').trim(),
                visibleY: rr.top >= cr.top - 1 && rr.bottom <= cr.bottom + 1,
                scrollLeft: card.scrollLeft,
                glyphR: +gr.right.toFixed(1),
                cardR: +cr.right.toFixed(1),
              };
            });
            t.expect(rank10.visibleY && rank10.scrollLeft === 0 && rank10.glyphR <= rank10.cardR - 1, `320 @130% rank 10 reachable vertically without horizontal pan: ${JSON.stringify(rank10)}`);
            if (SHOT_DIR) await t.page.screenshot({ path: path.join(SHOT_DIR, `${process.env.W2_B10_TAG || 'after'}-title-320-130-rank10.png`) });
            // Rotate to 568x320 and restore to 320x568; verify active division survives
            await t.page.click('[data-balls="5"]');
            await t.page.click('[data-diff="expert"]');
            await t.page.setViewportSize({ width: 568, height: 320 });
            await t.waitFrames(2);
            const rotM = await measureCard(32);
            assertFit(rotM, 'rotated 568x320 @130%', 32);
            await t.page.setViewportSize({ width: 320, height: 568 });
            await t.waitFrames(2);
            const restM = await measureCard(32);
            assertFit(restM, 'restored 320x568 @130%', 32);
            const selAfter = await t.page.evaluate(() => ({
              b5: document.querySelector('[data-balls="5"]').getAttribute('aria-pressed'),
              exp: document.querySelector('[data-diff="expert"]').getAttribute('aria-pressed'),
            }));
            t.equal(selAfter, { b5: 'true', exp: 'true' }, 'active division survives rotation and restore');
          }
          if (!isMobile && sc === 1.3 && SHOT_DIR) {
            await t.page.screenshot({ path: path.join(SHOT_DIR, `${process.env.W2_B10_TAG || 'after'}-title-desktop-130.png`) });
          }
        }
      }

      // 2. Post-qualifier route (after initials) at guarded 320x568 @130% (mobile) / desktop @130% with 9-digit qualifying result
      await t.page.click('#b-back');
      await t.page.evaluate(() => {
        const g = window.__game;
        g.applySettings({ balls: 5, difficulty: 'expert', textScale: 1.3 });
        g.newGame({ balls: 5, difficulty: 'expert', seed: 1212 });
        g.pause(); g.step(20); g.overDelay = 0;
        g.setState({ player: { ball: 5, score: 999999999, extraBalls: 0, bonusX: 1 }, ball: { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 } });
        g.act('placeBall', 242, 60, 0, -1500);
        g.step(400);
      });
      await t.page.waitForSelector('#b-ok', { timeout: 15000 });
      await t.page.click('#b-ok');
      await t.page.waitForSelector('#screens .scores tr.hl', { timeout: 15000 });
      if (isMobile) {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.game('backGuard', { android: true });
        await t.page.evaluate(() => {
          document.documentElement.style.setProperty('--sat', '28px');
          document.documentElement.style.setProperty('--sab', '22px');
        });
      }
      await t.waitFrames(2);
      const qM = await measureCard(isMobile ? 32 : 0);
      assertFit(qM, `qualifier ${isMobile ? '320x568' : 'desktop'} @130%`, isMobile ? 32 : 0);
      const hlCheck = await t.page.evaluate(() => ({
        hlCount: document.querySelectorAll('#screens .scores tr.hl').length,
        hlText: document.querySelector('#screens .scores tr.hl')?.textContent.replace(/\s+/g, ' ').trim(),
        againPrimary: document.querySelector('#b-again')?.classList.contains('primary'),
      }));
      t.equal(hlCheck.hlCount, 1, 'qualified 9-digit row is highlighted');
      t.expect(hlCheck.hlText.includes('999,999,999'), `highlighted row displays full 9-digit formatted points (${hlCheck.hlText})`);
      t.equal(hlCheck.againPrimary, true, 'Play again remains the primary action');
      await checkVisibleFocus('#b-again', 'qualifier');
      await checkVisibleFocus('#b-back', 'qualifier');
      if (SHOT_DIR) {
        await t.page.screenshot({ path: path.join(SHOT_DIR, `${process.env.W2_B10_TAG || 'after'}-qualifier-${isMobile ? '320' : 'desktop'}-130.png`) });
      }

      // Check all 6 saved lists survived untouched (except the newly added 999,999,999 in 5-ball expert!)
      const afterLists = await readAllLists();
      for (const b of ['3', '5']) {
        for (const d of ['easy', 'standard', 'expert']) {
          if (b === '5' && d === 'expert') {
            t.equal(afterLists[b][d][0].score, 999999999, '5-ball expert top row holds the new 9-digit score');
            t.equal(afterLists[b][d].length, 10, '5-ball expert keeps 10 rows');
          } else {
            t.equal(afterLists[b][d], beforeLists[b][d], `${b}-ball ${d} saved rows preserved identically`);
          }
        }
      }

      // Clean up viewport overrides
      await t.game('applySettings', { textScale: 1, balls: 3, difficulty: 'standard' });
      if (isMobile) {
        await t.game('backGuard', { android: false });
        await t.page.evaluate(() => {
          document.documentElement.style.removeProperty('--sat');
          document.documentElement.style.removeProperty('--sab');
        });
        await t.page.setViewportSize({ width: 390, height: 844 });
      }
    },
  },
  {
    name: 'W2-P-N03 trusted parent: hosted Share Score on guarded 320x568 @130% stays visually separate, fits >=44px with zero horizontal overflow, and tab switches never alter the shared result payload',
    viewports: ['mobile'],
    url: 'index.html?tier=2d',
    async run(t) {
      const baseUrl = t.page.url().replace(/\?.*$/, '');
      const parentHtml = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;overflow:hidden"><iframe id="gf" src="${baseUrl}?tier=2d" style="border:0;width:100vw;height:100vh;display:block"></iframe><script>
        window.__msgs = [];
        window.addEventListener('message', (e) => {
          if (e.origin !== location.origin || !e.data || e.data.channel !== 'hsg-scores-v1') return;
          window.__msgs.push(e.data);
          const f = document.getElementById('gf').contentWindow;
          if (e.data.type === 'hello') f.postMessage({ channel: 'hsg-scores-v1', game: 'pinball', type: 'ready' }, location.origin);
        });
      </script></body></html>`;
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.page.route('**/__w2_b10_parent.html', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: parentHtml }));
      const parentUrl = new URL('__w2_b10_parent.html', baseUrl).href;
      await t.page.goto(parentUrl, { waitUntil: 'domcontentloaded' });
      const frame = t.page.frameLocator('#gf');
      await t.page.waitForFunction(() => {
        const f = document.getElementById('gf')?.contentWindow;
        return !!(f && f.__game && f.__game.getState && f.__game.getState().screen === 'title');
      }, null, { timeout: 30000 });
      await t.page.waitForFunction(() => window.__msgs.some((m) => m.type === 'hello'), null, { timeout: 10000 });

      const seeded = makeSeededTables();
      await t.page.evaluate((sc) => {
        const w = document.getElementById('gf').contentWindow;
        const g = w.__game;
        w.localStorage.setItem('hsg-pinball:scores', JSON.stringify({ v: 1, table: sc[3] }));
        w.localStorage.setItem('hsg-pinball:scores5', JSON.stringify({ v: 1, table: sc[5] }));
        g.backGuard({ android: true });
        w.document.documentElement.style.setProperty('--sat', '28px');
        w.document.documentElement.style.setProperty('--sab', '22px');
        g.applySettings({ motion: 'full', tipsSeen: true, callouts: false, textScale: 1.3, balls: 5, difficulty: 'expert' });
        g.newGame({ balls: 5, difficulty: 'expert', seed: 1212 });
        g.pause(); g.step(20); g.overDelay = 0;
        g.setState({ player: { ball: 5, score: 987654320, extraBalls: 0, bonusX: 1 }, ball: { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 } });
        g.act('placeBall', 242, 60, 0, -1500);
        g.step(400);
      }, seeded);
      await frame.locator('#b-ok').waitFor({ state: 'visible', timeout: 15000 });
      await frame.locator('#b-ok').click();
      await frame.locator('#b-share-score').waitFor({ state: 'visible', timeout: 15000 });

      // Switch local tabs away from 5-ball Expert to 3-ball Easy before sharing
      await frame.locator('[data-balls="3"]').click();
      await frame.locator('[data-diff="easy"]').click();
      const layout = await t.page.evaluate(() => {
        const doc = document.getElementById('gf').contentDocument;
        const card = doc.querySelector('#screens .screen');
        const tbl = doc.querySelector('#screens .scores');
        const share = doc.querySelector('#b-share-score');
        const again = doc.querySelector('#b-again');
        const sr = share.getBoundingClientRect(), cr = card.getBoundingClientRect();
        return {
          cardClientW: card.clientWidth,
          cardScrollW: card.scrollWidth,
          tblClientW: tbl.clientWidth,
          tblScrollW: tbl.scrollWidth,
          shareW: +sr.width.toFixed(1),
          shareH: +sr.height.toFixed(1),
          shareRight: +sr.right.toFixed(1),
          cardRight: +cr.right.toFixed(1),
          againPrimary: again.classList.contains('primary'),
          sharePrimary: share.classList.contains('primary'),
          shareSeparate: getComputedStyle(share).borderTopStyle !== 'none' || parseFloat(getComputedStyle(share).marginTop) > 0 || !!share.closest('.portal-foot'),
        };
      });
      t.expect(layout.cardScrollW <= layout.cardClientW + 1 && layout.tblScrollW <= layout.tblClientW + 1, `trusted parent 320 @130%: zero horizontal overflow (${JSON.stringify(layout)})`);
      t.expect(layout.shareW >= 43.9 && layout.shareH >= 43.9 && layout.shareRight <= layout.cardRight + 1, `Share Score >=44x44 inside card (${layout.shareW}x${layout.shareH})`);
      t.equal([layout.againPrimary, layout.sharePrimary], [true, false], 'Play again stays primary, Share Score stays secondary');
      if (SHOT_DIR) {
        await t.page.screenshot({ path: path.join(SHOT_DIR, `${process.env.W2_B10_TAG || 'after'}-hosted-320-130.png`) });
      }

      // Click Share Score and verify payload still matches original 5-ball Expert 987654320 result (NOT 3-ball Easy tab!)
      await frame.locator('#b-share-score').click();
      await t.page.waitForFunction(() => window.__msgs.some((m) => m.type === 'share'), null, { timeout: 5000 });
      const shareMsg = await t.page.evaluate(() => window.__msgs.find((m) => m.type === 'share'));
      t.equal(shareMsg.board, 'table', 'shared board stays table');
      t.equal(shareMsg.dimensions, { balls: '5', difficulty: 'expert' }, 'tab switch to 3-ball Easy did NOT alter hosted share dimensions');
      t.equal(shareMsg.value, 987654320, 'shared value matches exact final result');
      t.expect(typeof shareMsg.runId === 'string' && shareMsg.runId.length > 0, 'shared runId present');
      await t.page.unroute('**/__w2_b10_parent.html');
    },
  },
];
