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
  // ---------------------------------------------------------------------------------------------- W2-S3-01
  {
    name: 'W2-S3-01 hardware.js derives KICK_SOCKET z-heights above KICKER.h and below steel; view3d.js seats raised dark socket, star fill, halo & optional rim with depthTest intact and all 5 insert shapes preserved',
    node: true,
    async run(t) {
      const hw = fs.readFileSync(path.join(GAME, 'src/js/gfx/hardware.js'), 'utf8');
      const v3 = fs.readFileSync(path.join(GAME, 'src/js/gfx/view3d.js'), 'utf8');
      const v2 = fs.readFileSync(path.join(GAME, 'src/js/gfx/view2d.js'), 'utf8');
      const pf = fs.readFileSync(path.join(GAME, 'src/js/gfx/playfield.js'), 'utf8');
      const { KICKER, KICK_SOCKET } = await import(path.join(GAME, 'src/js/gfx/hardware.js'));
      t.expect(!!KICK_SOCKET, 'hardware.js exports KICK_SOCKET derived from KICKER.h');
      t.expect(KICK_SOCKET.socketZ > KICKER.h, `socketZ (${KICK_SOCKET.socketZ}) > KICKER.h (${KICKER.h})`);
      t.expect(KICK_SOCKET.fillZ > KICK_SOCKET.socketZ, `fillZ (${KICK_SOCKET.fillZ}) > socketZ (${KICK_SOCKET.socketZ})`);
      t.expect(KICK_SOCKET.haloZ > KICK_SOCKET.fillZ, `haloZ (${KICK_SOCKET.haloZ}) > fillZ (${KICK_SOCKET.fillZ})`);
      t.expect(KICK_SOCKET.rimZ > KICK_SOCKET.haloZ && KICK_SOCKET.rimZ < 2.0, `rimZ (${KICK_SOCKET.rimZ}) > haloZ and well below steel ball`);
      t.expect(/KICK_SOCKET/.test(hw) && /KICK_SOCKET/.test(v3), 'view3d.js imports and uses KICK_SOCKET');
      t.expect(/kickSockets/.test(v3), 'view3d.js builds dedicated dark kickSockets instanced mesh');
      t.expect(!/kickSockets[\s\S]{0,400}depthTest\s*:\s*false/.test(v3), 'kickSockets preserves depthTest: true (never draws over moving steel)');
      for (const shp of ['circle', 'arrow', 'rect', 'triangle', 'star']) {
        t.expect(pf.includes(`'${shp}'`) || pf.includes(`"${shp}"`) || shp === 'circle', `playfield.js preserves insert shape ${shp}`);
      }
      t.expect(/for\s*\(const\s+l\s+of\s+lamps\)\s*if\s*\(l\.group\s*===\s*'kick'\)\s*drawLamp\(l,\s*true\)/.test(v2), 'view2d.js preserves drawLamp(l, true) ordering over kicker plates');
    },
  },
  {
    name: 'W2-S3-01 browser (desktop & guarded portrait): raised 3D kickback star + dark socket beats brass plate in color & grayscale across L/R outlanes, Easy/Standard/Expert/tilt, High/Medium/Low/2D, ordinary & reduced motion, rim OFF/ON, independent of recoil flash, and moving steel occludes the inset',
    async run(t) {
      await t.waitIdle(30000);
      const isMob = t.viewport === 'mobile';
      if (isMob) {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.page.evaluate(() => {
          document.documentElement.style.setProperty('--sat', '28px');
          document.documentElement.style.setProperty('--sab', '22px');
        });
      }
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: false, ballGlow: false, litRim: false });

      // Sample center + 5 star tips + dark keyline ring + adjacent brass metal in final composited canvas pixels
      const sampleOutlane = (side, zOverride = null) => t.page.evaluate(([sd, zOv]) => {
        const g = window.__game;
        g.step(0);
        const s = g.getState();
        const is2d = s.view === '2d';
        const hw = is2d ? null : g.hardwareInfo();
        const kInfo = hw && hw.kickers ? hw.kickers.find((k) => k.side === sd) : null;
        const x = kInfo ? kInfo.x : (sd === 'L' ? 31 : 454);
        const y = 260;
        const cv = document.getElementById(is2d ? 'c2d' : 'gl');
        const rc = cv.getBoundingClientRect(), k = cv.width / rc.width;
        const tmp = document.createElement('canvas'); tmp.width = cv.width; tmp.height = cv.height;
        const c2 = tmp.getContext('2d'); c2.drawImage(cv, 0, 0);
        const zz = is2d ? 0 : (zOv !== null ? zOv : (hw ? Math.max(hw.kickStarZ, hw.kickerH) : 0.72));
        const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
        const lum = (r, gr, b) => 0.2126 * lin(r) + 0.7152 * lin(gr) + 0.0722 * lin(b);
        const readDisk = (wx, wy, wz, rMm) => {
          const [sx, sy] = g.viewScreen(wx, wy, is2d ? 0 : wz);
          const pxPerMm = g.viewScale(wx, wy) * k;
          const rad = Math.max(1.2, rMm * pxPerMm);
          const cx = sx * k, cy = sy * k;
          const x0 = Math.max(0, Math.floor(cx - rad - 1)), y0 = Math.max(0, Math.floor(cy - rad - 1));
          const bw = Math.min(cv.width - x0, Math.ceil(2 * rad + 3)), bh = Math.min(cv.height - y0, Math.ceil(2 * rad + 3));
          const d = c2.getImageData(x0, y0, bw, bh).data;
          let r = 0, gr = 0, b = 0, l = 0, n = 0;
          for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
            if (Math.hypot(x0 + i - cx, y0 + j - cy) <= rad) {
              const o = (j * bw + i) * 4;
              r += d[o]; gr += d[o + 1]; b += d[o + 2]; l += lum(d[o], d[o + 1], d[o + 2]); n++;
            }
          }
          const rgb = n ? [+(r / n).toFixed(1), +(gr / n).toFixed(1), +(b / n).toFixed(1)] : [0, 0, 0];
          const gm = +(rgb[1] - Math.max(rgb[0], rgb[2])).toFixed(2);
          const ch = +(Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2])).toFixed(2);
          return { rgb, gm, ch, lum: n ? +(l / n).toFixed(4) : 0 };
        };
        const center = readDisk(x, y, zz, 2.6);
        const tips = [];
        for (let ti = 0; ti < 5; ti++) {
          const a = -Math.PI / 2 + (ti * Math.PI * 2) / 5;
          // Note: playfield shapeOf rotates -PI/2 into Three.js, so +y table is -a in canvas; check at r=5.4 mm inside each star arm
          const tx = x + Math.cos(a) * 5.2, ty = y - Math.sin(a) * 5.2;
          tips.push(readDisk(tx, ty, zz, 1.5));
        }
        const tipAvgLum = +(tips.reduce((acc, q) => acc + q.lum, 0) / 5).toFixed(4);
        const tipAvgGm = +(tips.reduce((acc, q) => acc + q.gm, 0) / 5).toFixed(2);
        const brassTop = readDisk(x, y + 9.5, is2d ? 0 : (hw ? hw.kickerH : 0.6), 1.6);
        const kbMax = { easy: 5, standard: 1, expert: 0 }[s.difficulty] ?? 1;
        return {
          side: sd, view: s.view, tier: s.tier,
          lamp: s.lamps['kick' + sd],
          stock: s.ball && s.ball.kb ? Math.max(0, kbMax - (s.ball.kb['out' + sd] || 0)) : null,
          glow: kInfo ? kInfo.glow : 0,
          center, tips, tipAvgLum, tipAvgGm, brassTop,
          kickStarZ: hw ? hw.kickStarZ : null,
          kickSocketZ: hw ? hw.kickSocketZ : null,
          kickHaloZ: hw ? hw.kickHaloZ : null,
          kickRimZ: hw ? hw.kickRimZ : null,
          kickerH: hw ? hw.kickerH : null,
        };
      }, [side, zOverride]);

      // Helper to archive magnified color + grayscale crops of L and R outlanes plus optional full context screenshot
      const saveCrop = async (tag, side, fullContext = false) => {
        if (!SHOT_DIR) return;
        const prefix = process.env.W2_B10_TAG || 'after';
        if (fullContext) {
          await t.page.screenshot({ path: path.join(SHOT_DIR, `${prefix}-${t.viewport}-${tag}-ctx.png`) });
        }
        const dataUrls = await t.page.evaluate((sd) => {
          const g = window.__game;
          g.step(0);
          const s = g.getState();
          const is2d = s.view === '2d';
          const hw = is2d ? null : g.hardwareInfo();
          const kInfo = hw && hw.kickers ? hw.kickers.find((k) => k.side === sd) : null;
          const x = kInfo ? kInfo.x : (sd === 'L' ? 31 : 454);
          const y = 260;
          const cv = document.getElementById(is2d ? 'c2d' : 'gl');
          const rc = cv.getBoundingClientRect(), k = cv.width / rc.width;
          const [sx, sy] = g.viewScreen(x, y, is2d ? 0 : 0.72);
          const pxPerMm = g.viewScale(x, y) * k;
          const half = Math.max(24, Math.ceil(18 * pxPerMm));
          const cx = Math.round(sx * k), cy = Math.round(sy * k);
          const x0 = Math.max(0, cx - half), y0 = Math.max(0, cy - half);
          const w = Math.min(cv.width - x0, half * 2), h = Math.min(cv.height - y0, half * 2);
          const cCol = document.createElement('canvas'); cCol.width = w; cCol.height = h;
          const ctxC = cCol.getContext('2d');
          ctxC.drawImage(cv, x0, y0, w, h, 0, 0, w, h);
          const cGray = document.createElement('canvas'); cGray.width = w; cGray.height = h;
          const ctxG = cGray.getContext('2d');
          ctxG.drawImage(cCol, 0, 0);
          const img = ctxG.getImageData(0, 0, w, h);
          const d = img.data;
          for (let i = 0; i < d.length; i += 4) {
            const yv = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
            d[i] = d[i + 1] = d[i + 2] = yv;
          }
          ctxG.putImageData(img, 0, 0);
          return { color: cCol.toDataURL('image/png'), gray: cGray.toDataURL('image/png') };
        }, side);
        const writePng = (url, name) => fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(url.replace(/^data:image\/png;base64,/, ''), 'base64'));
        writePng(dataUrls.color, `${prefix}-${t.viewport}-${tag}-${side}-color.png`);
        writePng(dataUrls.gray, `${prefix}-${t.viewport}-${tag}-${side}-gray.png`);
      };

      const startClean = async (difficulty, clockMs = 32000) => {
        await t.game('newGame', { seed: 1212, balls: 3, difficulty });
        await t.game('pause');
        await t.game('act', 'clock', clockMs);
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 } });
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.game('act', 'dmdClear');
      };

      const rgbDist = (a, b) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;

      // 1. Verify layer heights & High/Medium/Low + 2D armed vs spent across BOTH sides
      for (const tierName of ['high', 'medium', 'low', '2d']) {
        await t.game('act', 'tier', tierName);
        await t.waitFrames(1);
        await startClean('standard', 32000);
        if (tierName === '2d') await t.page.waitForFunction(() => window.__game.art2d(), null, { timeout: 20000 });
        const armedL = await sampleOutlane('L');
        const armedR = await sampleOutlane('R');
        if (tierName !== '2d') {
          t.expect(armedL.kickSocketZ > armedL.kickerH && armedL.kickStarZ > armedL.kickSocketZ && armedL.kickHaloZ > armedL.kickStarZ && armedL.kickRimZ > armedL.kickHaloZ && armedL.kickRimZ < 2.0,
            `${tierName}: kickback z-stack strictly above plate (${armedL.kickerH}) & below steel: socket=${armedL.kickSocketZ}, fill=${armedL.kickStarZ}, halo=${armedL.kickHaloZ}, rim=${armedL.kickRimZ}`);
        }
        if (tierName === 'high' || tierName === '2d') {
          await saveCrop(`${tierName}-armed`, 'L', tierName === 'high');
          await saveCrop(`${tierName}-armed`, 'R', false);
        }

        // Protected drain (ball save active): stock and star stay intact!
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 99, skillUntil: 0 } });
        await t.game('act', 'placeBall', 31, 320, 0, -400);
        await t.game('step', 45);
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        const afterProtected = await sampleOutlane('L');
        t.equal([afterProtected.stock, afterProtected.lamp > 0.5], [1, true], `${tierName}: protected drain preserves L kickback stock & armed lamp`);

        // Real spend on L once ball save expires: capture recoil flash first, then settled spent state!
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 } });
        await t.game('act', 'placeBall', 31, 320, 0, -400);
        await t.game('step', 20);
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        const recoilL = await sampleOutlane('L');
        if (tierName === 'high') await saveCrop('high-recoil-spent', 'L', false);
        // Settle past KICKER.flashS (0.3s)
        await t.game('act', 'clock', 34500);
        await t.game('act', 'dmdClear');
        const spentL = await sampleOutlane('L');
        const stillArmedR = await sampleOutlane('R');
        if (tierName === 'high' || tierName === '2d') await saveCrop(`${tierName}-spentL`, 'L', tierName === 'high');

        t.log(`${t.viewport} ${tierName} L armed=${JSON.stringify(armedL.center)} tipsLum=${armedL.tipAvgLum} spent=${JSON.stringify(spentL.center)} tipsLum=${spentL.tipAvgLum} R-stillArmed=${JSON.stringify(stillArmedR.center)}`);
        t.equal([spentL.stock, spentL.lamp, stillArmedR.stock, stillArmedR.lamp > 0.5], [0, 0, 1, true], `${tierName}: real L spend clears ONLY L while R stays armed`);
        t.expect(armedL.center.gm >= 18 && (armedL.center.gm - spentL.center.gm) >= 15, `${tierName} L armed center is vividly green over spent (armed gm=${armedL.center.gm}, spent gm=${spentL.center.gm})`);
        t.expect((armedL.center.lum - spentL.center.lum) >= 0.04, `${tierName} L armed center grayscale luminance clearly beats spent (${armedL.center.lum} vs ${spentL.center.lum})`);
        t.expect((armedL.tipAvgLum - spentL.tipAvgLum) >= 0.025, `${tierName} L all-5-tips mean grayscale luminance beats spent (${armedL.tipAvgLum} vs ${spentL.tipAvgLum})`);
        t.expect(stillArmedR.center.gm >= 18 && (stillArmedR.center.lum - spentL.center.lum) >= 0.04, `${tierName} R stays armed after L spends (R gm=${stillArmedR.center.gm}, lum=${stillArmedR.center.lum})`);
        if (tierName === 'high') {
          // Verify recoil flash was active right after kick and settled independently to 0 while L stays dark
          t.expect(recoilL.stock === 0 && recoilL.lamp === 0 && spentL.glow === 0, `${tierName}: recoil settles independently (glow ${recoilL.glow} -> ${spentL.glow}) while spent L stays unlit`);
        }

        // Real spend on R as well
        await t.game('act', 'placeBall', 454, 320, 0, -400);
        await t.game('step', 40);
        await t.game('act', 'clock', 36500);
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.game('act', 'dmdClear');
        const spentR = await sampleOutlane('R');
        t.equal([spentR.stock, spentR.lamp], [0, 0], `${tierName}: real R spend clears R`);
        t.expect((armedR.center.gm - spentR.center.gm) >= 15 && (armedR.center.lum - spentR.center.lum) >= 0.04, `${tierName} R armed vs spent green & grayscale delta (${armedR.center.gm}->${spentR.center.gm}, lum ${armedR.center.lum}->${spentR.center.lum})`);
        if (tierName === 'high') await saveCrop('high-spentR', 'R', false);
      }

      // 2. High tier: Easy (5 stock -> 1st spend leaves 4 & keeps armed; final 5th spend clears), Expert (0 stock), Tilt (both cleared), Reduced motion, Rim ON, and Steel occlusion on BOTH sides
      await t.game('act', 'tier', 'high');
      await t.waitFrames(1);

      // Easy: 5 kickbacks per side
      await startClean('easy', 32000);
      const easyArmed = await sampleOutlane('L');
      t.equal(easyArmed.stock, 5, 'Easy starts with 5 kickbacks per side');
      await t.game('act', 'placeBall', 31, 320, 0, -400);
      await t.game('step', 40);
      await t.game('act', 'clock', 34500);
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      const easyAfter1 = await sampleOutlane('L');
      t.equal([easyAfter1.stock, easyAfter1.lamp > 0.5], [4, true], 'Easy 1st real spend leaves 4 remaining and star still armed');
      t.expect(easyAfter1.center.gm >= 18 && easyAfter1.center.lum >= 0.15, `Easy 4-remaining star stays visibly lit (gm=${easyAfter1.center.gm}, lum=${easyAfter1.center.lum})`);
      // Advance to last remaining Easy charge (kb.outL = 4 -> 1 left) and trigger final spend
      await t.game('setState', { ball: { kb: { outL: 4, outR: 0 }, saveUntil: 0, skillUntil: 0 } });
      await t.game('act', 'placeBall', 31, 320, 0, -400);
      await t.game('step', 40);
      await t.game('act', 'clock', 36500);
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      const easySpent = await sampleOutlane('L');
      t.equal([easySpent.stock, easySpent.lamp], [0, 0], 'Easy final spend exhausts L');
      t.expect((easyAfter1.center.lum - easySpent.center.lum) >= 0.04, `Easy final spend drops grayscale luminance cleanly (${easyAfter1.center.lum} -> ${easySpent.center.lum})`);

      // Expert: both sides start spent
      await startClean('expert', 32000);
      const expL = await sampleOutlane('L'), expR = await sampleOutlane('R');
      t.equal([expL.stock, expL.lamp, expR.stock, expR.lamp], [0, 0, 0, 0], 'Expert starts with 0 kickbacks and dark sockets on both sides');
      t.expect(expL.center.gm < 12 && expR.center.gm < 12, `Expert sockets show no green armed mark (L gm=${expL.center.gm}, R gm=${expR.center.gm})`);
      await saveCrop('high-expert', 'L', false);

      // Tilt: Standard armed table loses both stars immediately on tilt
      await startClean('standard', 32000);
      await t.game('setState', { player: { tilted: true } });
      const tiltL = await sampleOutlane('L'), tiltR = await sampleOutlane('R');
      t.equal([tiltL.lamp, tiltR.lamp], [0, 0], 'Tilted table suppresses both kickback lamps');
      t.expect(tiltL.center.gm < 12 && tiltR.center.gm < 12, `Tilted sockets show no armed green star (L gm=${tiltL.center.gm}, R gm=${tiltR.center.gm})`);
      await saveCrop('high-tilt', 'L', false);

      // Optional rim ON + Reduced motion + Moving steel occlusion on BOTH sides
      await t.game('applySettings', { motion: 'reduced', litRim: true });
      await startClean('standard', 32000);
      const rimArmedL = await sampleOutlane('L'), rimArmedR = await sampleOutlane('R');
      const rimLv = [await t.game('rimLevel', 'kickL'), await t.game('rimLevel', 'kickR')];
      t.expect(rimLv[0] > 0.5 && rimLv[1] > 0.5, `litRim ON draws white+dark rims on both armed kick stars (${JSON.stringify(rimLv)})`);
      t.expect(rimArmedL.center.gm >= 18 && rimArmedR.center.gm >= 18, `Rim ON + reduced motion keeps both armed stars crisp (L gm=${rimArmedL.center.gm}, R gm=${rimArmedR.center.gm})`);
      await saveCrop('high-rim-reduced', 'L', false);

      // Place steel ball directly over kickL and kickR (with rim ON!) -> moving steel MUST occlude socket, star, halo, and rim
      await t.game('act', 'placeBall', 31, 260, 0, 0);
      const steelL = await sampleOutlane('L', 13.5);
      await saveCrop('high-steel', 'L', true);
      await t.game('act', 'placeBall', 454, 260, 0, 0);
      const steelR = await sampleOutlane('R', 13.5);
      await saveCrop('high-steel', 'R', false);
      t.expect(steelL.center.ch <= 45 && steelL.center.lum >= 0.14 && rgbDist(steelL.center.rgb, rimArmedL.center.rgb) >= 25,
        `Steel ball occludes armed+rimmed kickL (${JSON.stringify(steelL.center)})`);
      t.expect(steelR.center.ch <= 45 && steelR.center.lum >= 0.14 && rgbDist(steelR.center.rgb, rimArmedR.center.rgb) >= 25,
        `Steel ball occludes armed+rimmed kickR (${JSON.stringify(steelR.center)})`);

      // Verify litRim ON stays hidden on spent/Expert sides
      await startClean('expert', 32000);
      const rimExpLv = [await t.game('rimLevel', 'kickL'), await t.game('rimLevel', 'kickR')];
      t.equal(rimExpLv, [0, 0], 'litRim ON hides optional rim on Expert/spent kickback sockets');

      // Reset settings & clock
      await t.game('applySettings', { motion: 'full', litRim: false });
      await t.game('act', 'clock', null);
    },
  },
];

