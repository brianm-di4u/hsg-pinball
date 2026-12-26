#!/usr/bin/env node
// Zero-dependency bundler: turns games/<slug>/src/ into one self-contained games/<slug>/index.html.
//
//   node shared/tools/inline.mjs games/<slug> [--watch] [--out other.html]
//
// Input: games/<slug>/src/index.html, a normal HTML page that references local files:
//   <link rel="stylesheet" href="styles/main.css">   → inlined as <style>
//   <script src="js/engine.js"></script>             → inlined as <script>
//   <script type="module" src="js/main.js"></script> → ES modules are bundled: each local `import ... from './x.js'`
//                                                       is resolved, wrapped in a function scope and ordered by dependency.
//   <!-- @inline data/schools.json as SCHOOLS -->     → becomes <script>const SCHOOLS = {...};</script>
// All paths, including @inline ones, resolve relative to src/ (use ../data/x.json for games/<slug>/data/).
// Imports become snapshots (`const { a } = __m3`), not live bindings: export objects you mutate,
// never a `let` you reassign later.
// Output is written to games/<slug>/index.html with a generated-file banner.
// Remote URLs (http:, https:, //) are a build error: games must not load anything from the network.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';

const args = process.argv.slice(2);
const target = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
if (!target) { console.error('usage: node shared/tools/inline.mjs games/<slug> [--watch] [--out file.html]'); process.exit(2); }
const gameDir = path.resolve(target);
const srcDir = path.join(gameDir, 'src');
const entry = path.join(srcDir, 'index.html');
const outAt = args.indexOf('--out');
const outFile = outAt >= 0 ? path.resolve(args[outAt + 1]) : path.join(gameDir, 'index.html');

const isRemote = (u) => /^(https?:)?\/\//i.test(u);
// Normalise to LF: in a CRLF source the import rewrite below starts its match between CR and LF and leaves bare CRs.
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n?/g, '\n');
// Keep `</script>` and `</style>` inside inlined code from closing the tag early.
const safeScript = (s) => s.replace(/<\/script/gi, '<\\/script');
const safeStyle = (s) => s.replace(/<\/style/gi, '<\\/style');

// Strip CSS /* ... */ comments, leading/trailing line indentation, redundant spaces, trailing semicolons before '}',
// redundant 0px units (outside calc/custom-prop defs), leading 0 on decimals, and 6->3 hex colors while preserving
// strings, url(...), custom property definitions, calc() operator spacing, Ruling 66a word separation, and the
// `.boot { ... position: fixed` text checked by council-w2-f S1-28.
function stripCss(css) {
  let out = '', lineStart = true, paren = 0, inBoot = false, curCustomDef = null;
  const calcStack = [];
  const inCustomDef = (i) => {
    if (curCustomDef !== null) return curCustomDef;
    let j = i; while (j < css.length && (css[j] === ' ' || css[j] === '\t' || css[j] === '\n')) j++;
    return css[j] === '-' && css[j + 1] === '-';
  };
  const inCalc = () => calcStack.some(Boolean);
  const peekNonWs = (i) => { while (i < css.length && (css[i] === ' ' || css[i] === '\t' || css[i] === '\n')) i++; return css[i] || ''; };
  for (let i = 0; i < css.length;) {
    const c = css[i];
    if (c === '"' || c === "'") {
      const end = skipQuoted(css, i), inner = css.slice(i + 1, end - 1);
      if (out.endsWith('=') && css[end] === ']' && /^[A-Za-z_-][A-Za-z0-9_-]*$/.test(inner)) out += inner;
      else out += css.slice(i, end);
      i = end; lineStart = false;
      continue;
    }
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      const next = end < 0 ? css.length : end + 2;
      const hasNl = css.slice(i, next).includes('\n');
      i = next;
      if (hasNl) {
        out = out.replace(/[ \t]+$/, '');
        if (out.length && !/[\n;{}]$/.test(out) && peekNonWs(i) !== '}') out += '\n';
        lineStart = true;
      } else if (/[\w-]$/.test(out) && /^[\w-]/.test(css.slice(i, i + 1))) out += ' ';   // ruling 66a: a comment between two words still parts them (0/**/auto is not 0auto)
      continue;
    }
    if ((c === 'u' || c === 'U') && /^url\s*\(/i.test(css.slice(i, i + 8))) {
      const open = css.indexOf('(', i);
      let j = open + 1;
      while (j < css.length && /\s/.test(css[j])) j++;
      if (css[j] === '"' || css[j] === "'") j = skipQuoted(css, j);
      const close = css.indexOf(')', j);
      const end = close < 0 ? css.length : close + 1;
      out += css.slice(i, end); i = end; lineStart = false;
      continue;
    }
    if (c === '\n') {
      out = out.replace(/[ \t]+$/, '');
      if (out.length && !/[\n;{}]$/.test(out) && peekNonWs(i + 1) !== '}' && !(out.endsWith(',') && !inCustomDef(i))) out += '\n';
      lineStart = true; i++;
      continue;
    }
    if (lineStart && (c === ' ' || c === '\t')) { i++; continue; }
    if (c === ' ' || c === '\t') {
      while (i + 1 < css.length && (css[i + 1] === ' ' || css[i + 1] === '\t')) i++;
      const nxt = css[i + 1] || '', prev = out[out.length - 1] || '';
      const cdef = inCustomDef(i);
      if (/[;{]$/.test(out) || (!cdef && (prev === ',' || prev === '(' || nxt === '}' || nxt === ')' || nxt === ';'))) { i++; continue; }
      if (nxt === '{' && !/\.boot$/.test(out)) { i++; continue; }
      if (prev === ':' && !inBoot) { i++; continue; }
      if (paren === 0 && !cdef && (/[>+~]/.test(prev) || /[>+~]/.test(nxt))) { i++; continue; }
      if (nxt === '(' && /@media$/.test(out)) { i++; continue; }
      if (paren > 0 && !inCalc() && !cdef && ((prev === '/' && /\d/.test(nxt)) || (nxt === '/' && /\d/.test(prev)))) { i++; continue; }
      if (paren > 0 && !inCalc() && !cdef && (/[<>=]/.test(prev) || /[<>=]/.test(nxt))) { i++; continue; }
      out += ' '; i++; lineStart = false;
      continue;
    }
    if (curCustomDef === null) curCustomDef = c === '-' && css[i + 1] === '-';
    if (c === ';' && peekNonWs(i + 1) === '}') { i++; curCustomDef = null; continue; }
    if (c === '0' && css[i + 1] === '.' && /[0-9]/.test(css[i + 2] || '') && !/[0-9.]/.test(out[out.length - 1] || '') && !inCustomDef(i)) {
      i++; lineStart = false;
      continue;
    }
    const zeroUnit = c === '0' && !/[0-9.]/.test(out[out.length - 1] || '') && !inCalc() && !inCustomDef(i)
      ? /^0(?:px|em|rem|vw|vh|dvh|vmin|vmax|pt|ch|ex)(?![\w-])/i.exec(css.slice(i, i + 6))
      : null;
    if (zeroUnit) {
      out += '0'; i += zeroUnit[0].length; lineStart = false;
      continue;
    }
    if (c === '#' && /^#([0-9a-fA-F])\1([0-9a-fA-F])\2([0-9a-fA-F])\3(?![0-9a-fA-F])/.test(css.slice(i, i + 8))) {
      out += '#' + css[i + 1] + css[i + 3] + css[i + 5]; i += 7; lineStart = false;
      continue;
    }
    lineStart = false;
    if (c === '(') {
      paren++;
      calcStack.push(/(?:calc|min|max|clamp)$/i.test(out));
    } else if (c === ')' && paren > 0) {
      paren--;
      calcStack.pop();
    }
    if (c === '{') inBoot = /\.boot\s*$/.test(out);
    else if (c === '}') inBoot = false;
    out += c; i++;
    if (c === ';' || c === '{' || c === '}') curCustomDef = null;
  }
  return compactCssTokens(out.replace(/[ \t\n]+$/, ''));
}

// Quote- and url()-safe CSS color & keyword compaction: rgba(r,g,b,a)->#rrggbbaa/#rgba,
// rgb(r,g,b)->#rrggbb/#rgb, transparent->#0000, border/outline:none->:0, ` !important`->`!important`.
function compactCssTokens(css) {
  const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const shortHex = (h) => (h.length === 8 && h[0] === h[1] && h[2] === h[3] && h[4] === h[5] && h[6] === h[7]
    ? '#' + h[0] + h[2] + h[4] + h[6]
    : h.length === 6 && h[0] === h[1] && h[2] === h[3] && h[4] === h[5]
      ? '#' + h[0] + h[2] + h[4]
      : '#' + h);
  const seg = (s) => s
    .replace(/rgba\((\d+),(\d+),(\d+),([0-9.]+)\)/g, (_, r, g, b, a) => shortHex(hex2(+r) + hex2(+g) + hex2(+b) + hex2(parseFloat(a) * 255)))
    .replace(/rgb\((\d+),(\d+),(\d+)\)/g, (_, r, g, b) => shortHex(hex2(+r) + hex2(+g) + hex2(+b)))
    .replace(/(?<=[:, ])transparent(?=[;},) ])/g, '#0000')
    .replace(/\b(border|outline|border-top|border-right|border-bottom|border-left):none(?=[;}])/g, '$1:0')
    .replace(/ !important\b/g, '!important')
    .replace(/(\d)\s*\/\s*(-?\d)/g, '$1/$2')
    .replace(/([0-9a-z%)])\s*\*\s*([0-9.(a-z-])/gi, '$1*$2');
  let out = '', start = 0;
  for (let i = 0; i < css.length;) {
    const c = css[i];
    if (c === '"' || c === "'") {
      if (i > start) out += seg(css.slice(start, i));
      const end = skipQuoted(css, i);
      out += css.slice(i, end); i = start = end;
      continue;
    }
    if ((c === 'u' || c === 'U') && /^url\(/i.test(css.slice(i, i + 4))) {
      if (i > start) out += seg(css.slice(start, i));
      let j = i + 4;
      if (css[j] === '"' || css[j] === "'") j = skipQuoted(css, j);
      const close = css.indexOf(')', j), end = close < 0 ? css.length : close + 1;
      out += css.slice(i, end); i = start = end;
      continue;
    }
    i++;
  }
  if (start < css.length) out += seg(css.slice(start));
  return mergeAdjacentCssRules(out);
}

// Losslessly merge adjacent CSS rules with identical bodies (`a{X}b{X}` -> `a,b{X}`) or identical selectors
// (`a{X}a{Y}` -> `a{X;Y}`), recursing into @media blocks while never touching `.boot` or @keyframes.
function mergeAdjacentCssRules(css) {
  const items = [];
  for (let i = 0; i < css.length;) {
    const start = i;
    let b = -1;
    for (let j = i; j < css.length; j++) {
      const ch = css[j];
      if (ch === '"' || ch === "'") { j = skipQuoted(css, j) - 1; continue; }
      if (ch === '{') { b = j; break; }
      if (ch === ';') { items.push({ raw: css.slice(start, j + 1) }); i = j + 1; b = -2; break; }
    }
    if (b === -2) continue;
    if (b < 0) { items.push({ raw: css.slice(start) }); break; }
    let d = 0, j = b;
    for (; j < css.length; j++) {
      const ch = css[j];
      if (ch === '"' || ch === "'") { j = skipQuoted(css, j) - 1; continue; }
      if (ch === '{') d++;
      else if (ch === '}') { d--; if (d === 0) { j++; break; } }
    }
    const hdr = css.slice(start, b);
    let body = css.slice(b + 1, j - 1);
    const isAt = hdr.startsWith('@');
    if (isAt && hdr.startsWith('@media')) body = mergeAdjacentCssRules(body);
    items.push({ hdr, body, isAt, keep: isAt || hdr === '.boot ' || hdr === '.boot' || /::-(?:webkit|moz)-/i.test(hdr) });
    i = j;
  }
  const merged = [];
  for (const it of items) {
    const prev = merged[merged.length - 1];
    if (prev && !prev.raw && !it.raw) {
      if (prev.isAt && it.isAt && prev.hdr.startsWith('@media') && prev.hdr === it.hdr) {
        prev.body = mergeAdjacentCssRules(prev.body + it.body);
        continue;
      }
      if (!prev.keep && !it.keep) {
        if (prev.body === it.body) { prev.hdr += ',' + it.hdr; continue; }
        if (prev.hdr === it.hdr) { prev.body += (prev.body && it.body ? ';' : '') + it.body; continue; }
      }
    }
    merged.push(it);
  }
  return merged.map((it) => (it.raw !== undefined ? it.raw : `${it.hdr}{${it.body}}`)).join('');
}

function inlineCss(file, seen = new Set()) {
  if (seen.has(file)) return '';
  seen.add(file);
  const raw = read(file).replace(/@import\s+(?:url\()?['"]([^'"]+)['"]\)?\s*;/g, (m, rel) => {
    if (isRemote(rel)) throw new Error(`remote @import not allowed: ${rel} in ${file}`);
    return inlineCss(path.resolve(path.dirname(file), rel), seen);
  });
  return stripCss(raw);
}

// Skip a '…' / "…" string or a `…${…}…` template starting at code[i]; returns the index just past it.
function skipQuoted(code, i) {
  const q = code[i];
  for (i++; i < code.length; i++) {
    const c = code[i];
    if (c === '\\') { i++; continue; }
    if (c === q) return i + 1;
    if (q === '`' && c === '$' && code[i + 1] === '{') {
      let depth = 1;
      for (i += 2; i < code.length && depth; i++) {
        const d = code[i];
        if (d === '"' || d === "'" || d === '`') { i = skipQuoted(code, i) - 1; continue; }
        if (d === '{') depth++; else if (d === '}') depth--;
      }
      i--;
    }
  }
  return code.length;
}

// The code with strings, templates and comments blanked (newlines kept), for keyword checks.
function blankLiterals(code) {
  let out = '';
  for (let i = 0; i < code.length;) {
    const c = code[i];
    let end = -1;
    if (c === '"' || c === "'" || c === '`') end = skipQuoted(code, i);
    else if (c === '/' && code[i + 1] === '/') { end = code.indexOf('\n', i); if (end < 0) end = code.length; }
    else if (c === '/' && code[i + 1] === '*') { end = code.indexOf('*/', i + 2); end = end < 0 ? code.length : end + 2; }
    if (end < 0) { out += c; i++; continue; }
    out += code.slice(i, end).replace(/[^\n]/g, ' ');
    i = end;
  }
  return out;
}

// Deterministic JS comment, whitespace and lossless syntax compactor (Rulings 61/65/70, zero identifier renaming):
// removes comments, indentation, redundant spaces/newlines, HTML template indentation, leading 0 on decimals,
// single-param arrow parens, boolean literal verbosity (true->!0, false->!1), and merges adjacent const/let declarations
// while keeping strings, template literals, regex literals, ASI and all identifier names intact.
const REGEX_KW = new Set(['return', 'case', 'throw', 'in', 'instanceof', 'typeof', 'void', 'delete', 'new', 'of', 'yield', 'await', 'else', 'do']);
const CTRL_KW = new Set(['if', 'while', 'for', 'with']);
const STMT_PAREN_KW = new Set(['if', 'while', 'for', 'with', 'switch', 'catch']);
const STMT_BLOCK_KW = new Set(['else', 'try', 'finally', 'do', 'catch']);
const DECL_OR_STMT_KW = new Set(['const', 'let', 'var', 'function', 'class', 'export', 'import', 'default', 'switch', 'try', 'catch', 'finally', 'if', 'while', 'for', 'with', 'break', 'continue', 'debugger']);
const ID_START = /[A-Za-z_$]/;
const ID_CONT = /[A-Za-z0-9_$]/;
const WORDISH = /[A-Za-z0-9_$\\\u0080-\uffff]/;
const keepSpace = (p, c, endedRegex = false) => (WORDISH.test(p) && (WORDISH.test(c) || c === '.')) || (p === '+' && c === '+') || (p === '-' && (c === '-' || c === '>'))
  || (p === '/' && (c === '/' || c === '*' || (endedRegex && WORDISH.test(c)))) || (p === '<' && c === '!');

function stripJs(code) {
  let out = '', lineStart = true, regexOk = true, afterDot = false, lastWord = '', pend = false, pendNl = false, endedRegex = false;
  let emptyStmtTarget = false, stmtStart = true, expectFnName = false, fnDeclHead = false, afterStmtParen = false, lastBraceKind = '', bracketDepth = 0, memberOk = false;
  const parenStack = [], braceStack = [], nestStack = [];
  const blockStack = [{ decl: '', parenBase: 0, bracketBase: 0 }];
  const topBlock = () => blockStack[blockStack.length - 1];

  const skipWsComments = (idx) => {
    while (idx < code.length) {
      const ch = code[idx];
      if (ch === ' ' || ch === '\t' || ch === '\n') { idx++; continue; }
      if (ch === '/' && code[idx + 1] === '/') { const nl = code.indexOf('\n', idx + 2); idx = nl < 0 ? code.length : nl + 1; continue; }
      if (ch === '/' && code[idx + 1] === '*') { const e = code.indexOf('*/', idx + 2); idx = e < 0 ? code.length : e + 2; continue; }
      break;
    }
    return idx;
  };
  const peekNext = (idx) => code[skipWsComments(idx)] || '';
  const peekWordAt = (idx) => {
    const s = skipWsComments(idx);
    if (s >= code.length || !ID_START.test(code[s])) return null;
    let e = s + 1;
    while (e < code.length && ID_CONT.test(code[e])) e++;
    return { word: code.slice(s, e), start: s, end: e };
  };

  // Unquote simple HTML5 attributes inside complete <tag ...> segments (no spaces, quotes, =, <, >, `, /, or $).
  // Preserves <link>/<script> tags and `id="boot"`/`role="status"` when keepBoot is set (council-w2-f S1-28).
  const unquoteAttrs = (attrs, keepBoot = false) => attrs.replace(/ ([a-z][a-z0-9:-]*)=["']([A-Za-z0-9._-]+)["'](?=[ >/]|$)/gi, (m, k, v) => {
    if (keepBoot && ((k === 'id' && v === 'boot') || (k === 'role' && v === 'status'))) return m;
    return ` ${k}=${v}`;
  });
  const compactHtmlAttrs = (s, keepBoot = false) => s.replace(/<([a-z][a-z0-9-]*)(\s[^<>]*)>/gi, (tag, name, attrs) => {
    if (/^(?:link|script)$/i.test(name)) return tag;
    return '<' + name + unquoteAttrs(attrs, keepBoot) + '>';
  });

  const compactHtmlChunk = (chunk, isHtmlTmpl, openTag = false) => {
    let outChunk = chunk;
    if (outChunk.includes('\n')) {
      if (/[<>]/.test(outChunk)) {
        outChunk = outChunk.replace(/>[ \t]*\n[ \t]*</g, '><').replace(/>[ \t]*\n[ \t]+/g, '>').replace(/[ \t]*\n[ \t]+(?=<)/g, '').replace(/>[ \t]+</g, '><').replace(/^[ \t]*\n[ \t]+/, '').replace(/[ \t]*\n[ \t]+$/, '');
      } else if (isHtmlTmpl && /^[ \t]*\n[ \t]+$/.test(outChunk)) return '';
    }
    if (openTag) {
      const gt = outChunk.indexOf('>');
      if (gt >= 0) outChunk = unquoteAttrs(outChunk.slice(0, gt + 1), false) + outChunk.slice(gt + 1);
      else outChunk = unquoteAttrs(outChunk, false);
    }
    if ((isHtmlTmpl || /<[a-z]/i.test(outChunk)) && outChunk.includes('<')) {
      outChunk = compactHtmlAttrs(outChunk, false);
      // Also compact attributes inside a trailing unclosed `<tag ...` before `${...}` interpolation
      outChunk = outChunk.replace(/<([a-z][a-z0-9-]*)(\s[^<>]*)$/i, (tag, name, attrs) => (
        /^(?:link|script)$/i.test(name) ? tag : '<' + name + unquoteAttrs(attrs, false)
      ));
    }
    return outChunk;
  };

  const copyTemplate = (i, isHtmlTmpl, openTag = false) => {
    out += code[i++];
    lineStart = false; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; lastBraceKind = ''; endedRegex = false;
    let chunk = '';
    while (i < code.length) {
      const c = code[i];
      if (c === '\\') { chunk += code.slice(i, i + 2); i += 2; continue; }
      if (c === '`') { out += compactHtmlChunk(chunk, isHtmlTmpl, openTag) + c; i++; regexOk = false; afterDot = false; lastWord = ''; return i; }
      if (c === '$' && code[i + 1] === '{') {
        const htmlNow = isHtmlTmpl || /[<>]/.test(chunk);
        const compacted = compactHtmlChunk(chunk, htmlNow, openTag);
        const lastLt = compacted.lastIndexOf('<'), lastGt = compacted.lastIndexOf('>');
        const stillInTag = (lastLt > lastGt) || (openTag && lastGt < 0);
        out += compacted + '${'; i += 2;
        braceStack.push(stillInTag ? 'tmplTag' : htmlNow ? 'tmplHtml' : 'tmpl');
        nestStack.push('{');
        blockStack.push({ decl: '', parenBase: parenStack.length, bracketBase: bracketDepth });
        regexOk = true; afterDot = false; lastWord = '';
        return i;
      }
      chunk += c; i++;
    }
    out += compactHtmlChunk(chunk, isHtmlTmpl, openTag);
    return i;
  };

  for (let i = 0; i < code.length;) {
    const c = code[i];
    if (c === '\n') {
      out = out.replace(/[ \t]+$/, '');
      if (out.length && !/[\n;{,([=?:&|]$/.test(out)) pendNl = true;
      lineStart = true; pend = false; i++;
      continue;
    }
    if (c === ' ' || c === '\t') {
      if (!lineStart) pend = true;
      i++; continue;
    }
    if (c === '/' && code[i + 1] === '/') {
      out = out.replace(/[ \t]+$/, '');
      const nl = code.indexOf('\n', i + 2);
      i = nl < 0 ? code.length : nl;
      continue;
    }
    if (c === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      const next = end < 0 ? code.length : end + 2;
      const hasNl = code.slice(i, next).includes('\n');
      i = next;
      if (hasNl) {
        out = out.replace(/[ \t]+$/, '');
        if (out.length && !/[\n;{,([=?:&|]$/.test(out)) pendNl = true;
        lineStart = true; pend = false;
      } else if (!lineStart) pend = true;
      continue;
    }
    let emitChar = c;
    if (c === '0' && code[i + 1] === '.' && /[0-9]/.test(code[i + 2] || '') && !afterDot) emitChar = '.';
    if (pendNl) {
      const prev = out[out.length - 1] || '';
      const drop = c === '}' || (prev === '}' && (c === ')' || c === ']' || c === ',' || c === ';' || lastBraceKind === 'stmt' || /^(?:else|catch|finally)\b/.test(code.slice(i, i + 8))));
      if (!drop) out += '\n';
      else if (keepSpace(prev, emitChar, endedRegex)) out += ' ';
      pendNl = false; pend = false;
    } else if (pend) {
      if (c !== 't' && c !== 'f' && c !== 'u' && c !== '(') {
        if (keepSpace(out[out.length - 1] || '\n', emitChar, endedRegex)) out += ' ';
        pend = false;
      }
    }
    if (c === '"' || c === "'") {
      const end = skipQuoted(code, i);
      out += code.slice(i, end); i = end;
      lineStart = false; regexOk = false; afterDot = false; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; lastBraceKind = ''; endedRegex = false; memberOk = false;
      continue;
    }
    if (c === '`') {
      i = copyTemplate(i, false); memberOk = false;
      continue;
    }
    if (c === '/' && regexOk) {
      let j = i + 1, inClass = false;
      while (j < code.length) {
        const ch = code[j];
        if (ch === '\\') { j += 2; continue; }
        if (ch === '[') { inClass = true; j++; continue; }
        if (ch === ']') { inClass = false; j++; continue; }
        if (ch === '/' && !inClass) { j++; break; }
        if (ch === '\n') break;
        j++;
      }
      const flagStart = j;
      while (j < code.length && /[a-zA-Z]/.test(code[j])) j++;
      out += code.slice(i, j); i = j;
      lineStart = false; regexOk = false; afterDot = false; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; lastBraceKind = ''; memberOk = false;
      endedRegex = j === flagStart;
      continue;
    }
    if (ID_START.test(c)) {
      let j = i + 1;
      while (j < code.length && ID_CONT.test(code[j])) j++;
      const word = code.slice(i, j);
      const prev = out[out.length - 1] || '';
      const inObjLit = nestStack[nestStack.length - 1] === 'obj';
      if ((word === 'true' || word === 'false') && !afterDot) {
        const nIdx = skipWsComments(j), nc = code[nIdx] || '';
        const isObjKey = inObjLit && (prev === '{' || prev === ',') && nc === ':';
        const isPowLhs = nc === '*' && code[nIdx + 1] === '*';
        if (!isObjKey && !isPowLhs) {
          if (pend) { if (keepSpace(prev, '!', endedRegex)) out += ' '; pend = false; }
          out += word === 'true' ? '!0' : '!1'; i = j;
          lineStart = false; regexOk = false; afterDot = false; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; lastBraceKind = ''; endedRegex = false; memberOk = false;
          continue;
        }
      }
      if (word === 'undefined' && !afterDot) {
        const nIdx = skipWsComments(j), nc = code[nIdx] || '';
        const isObjKey = inObjLit && (prev === '{' || prev === ',') && (nc === ':' || nc === '}' || nc === ',');
        const isPowLhs = nc === '*' && code[nIdx + 1] === '*';
        const isAssign = nc === '=' && code[nIdx + 1] !== '=';
        const isDecl = lastWord === 'const' || lastWord === 'let' || lastWord === 'var' || lastWord === 'function' || lastWord === 'catch';
        if (!isObjKey && !isPowLhs && !isAssign && !isDecl) {
          if (pend) { if (keepSpace(prev, 'v', endedRegex)) out += ' '; pend = false; }
          out += 'void 0'; i = j;
          lineStart = false; regexOk = false; afterDot = false; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; lastBraceKind = ''; endedRegex = false; memberOk = false;
          continue;
        }
      }
      if (word === 'new' && !afterDot) {
        const nw = peekWordAt(j);
        if (nw && nw.word === 'Array' && peekNext(nw.end) === '(') {
          i = nw.start;
          continue;
        }
      }
      let emitWord = word;
      if (word === 'const' && !afterDot) {
        const nIdx = skipWsComments(j), nc = code[nIdx] || '';
        const isObjKey = inObjLit && (prev === '{' || prev === ',') && nc === ':';
        if (!isObjKey && (ID_START.test(nc) || nc === '{' || nc === '[')) emitWord = 'let';
      }
      if (pend) { if (keepSpace(prev, emitWord[0], endedRegex)) out += ' '; pend = false; }
      out += emitWord; i = j;
      lineStart = false; lastBraceKind = ''; afterStmtParen = false; endedRegex = false;
      if (afterDot) {
        regexOk = false; lastWord = ''; afterDot = false; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; memberOk = true;
      } else {
        const tb = topBlock();
        if (stmtStart && (word === 'const' || word === 'let') && parenStack.length === tb.parenBase && bracketDepth === tb.bracketBase) tb.decl = 'let';
        else if (stmtStart) tb.decl = '';
        regexOk = REGEX_KW.has(word);
        const wasStmtStart = stmtStart;
        const wasExpectFn = expectFnName;
        emptyStmtTarget = word === 'else' || word === 'do';
        expectFnName = (word === 'function' && wasStmtStart) || (word === 'async' && wasStmtStart);
        fnDeclHead = wasExpectFn && word !== 'function';
        if (word === 'function' && wasExpectFn) { expectFnName = true; fnDeclHead = false; }
        stmtStart = word === 'else' || word === 'do';
        lastWord = word;
        memberOk = !REGEX_KW.has(word) && !DECL_OR_STMT_KW.has(word);
      }
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(code[i + 1] || ''))) {
      let j = i + 1;
      while (j < code.length && /[0-9a-zA-Z_.]/.test(code[j])) {
        if ((code[j] === 'e' || code[j] === 'E') && (code[j + 1] === '+' || code[j + 1] === '-')) j += 2;
        else j++;
      }
      let num = code.slice(i, j);
      if (/^0[xX][0-9a-fA-F]+$/.test(num) && !afterDot && code[j] !== '.') {
        const nIdx = skipWsComments(j), prev = out[out.length - 1] || '';
        if (!((prev === '{' || prev === ',') && code[nIdx] === ':')) {
          const val = parseInt(num, 16);
          if (Number.isSafeInteger(val)) {
            const dec = String(val);
            if (dec.length < num.length) num = dec;
          }
        }
      }
      if (num.startsWith('0.') && /[0-9]/.test(num[2] || '') && !afterDot) num = num.slice(1);
      if (/^\d*\.\d*0+$/.test(num) && !afterDot && code[j] !== '.') {
        num = num.replace(/0+$/, '');
        if (num.endsWith('.')) num = num.slice(0, -1) || '0';
      }
      if (/^[1-9]\d*0{3,}$/.test(num) && !afterDot && code[j] !== '.') {
        const nIdx = skipWsComments(j), prev = out[out.length - 1] || '';
        if (!((prev === '{' || prev === ',') && code[nIdx] === ':')) {
          const m = /^([1-9]\d*?)(0+)$/.exec(num), sci = m[1] + 'e' + m[2].length;
          if (sci.length < num.length) num = sci;
        }
      }
      out += num; i = j;
      lineStart = false; regexOk = false; afterDot = false; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; lastBraceKind = ''; endedRegex = false; memberOk = false;
      continue;
    }
    lineStart = false; lastBraceKind = ''; endedRegex = false;
    if (c === '.') {
      out += c; i++;
      afterDot = true; regexOk = false; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false;
      continue;
    }
    afterDot = false;
    if (c === ',') {
      const nxt = peekNext(i + 1), prev = out[out.length - 1] || '';
      if (nxt === '}' || (nxt === ']' && prev !== ',' && prev !== '[')) {
        i++; regexOk = true; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false;
        continue;
      }
    }
    if (c === ';') {
      const tb = topBlock();
      const atBlockStmt = parenStack.length === tb.parenBase && bracketDepth === tb.bracketBase;
      if (atBlockStmt && !emptyStmtTarget && tb.decl === 'let') {
        const nw = peekWordAt(i + 1);
        if (nw && (nw.word === 'const' || nw.word === 'let')) {
          const afterKw = skipWsComments(nw.end);
          const chAfter = code[afterKw] || '';
          if (ID_START.test(chAfter) || chAfter === '{' || chAfter === '[') {
            out += ',';
            i = afterKw;
            regexOk = true; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false;
            continue;
          }
        }
      }
      if (atBlockStmt) tb.decl = '';
      if (!emptyStmtTarget && peekNext(i + 1) === '}') {
        i++; regexOk = true; lastWord = ''; emptyStmtTarget = false; stmtStart = true; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false;
        continue;
      }
      out += c; i++;
      regexOk = true; lastWord = ''; emptyStmtTarget = false; stmtStart = true; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false;
      continue;
    }
    if (c === '(') {
      const w = peekWordAt(i + 1);
      if (w && !STMT_PAREN_KW.has(lastWord) && !fnDeclHead && lastWord !== 'function') {
        const pClose = skipWsComments(w.end);
        if (code[pClose] === ')') {
          const arrAt = skipWsComments(pClose + 1);
          if (code[arrAt] === '=' && code[arrAt + 1] === '>') {
            const prev = out[out.length - 1] || '';
            if (pend || keepSpace(prev, w.word[0])) { if (keepSpace(prev, w.word[0])) out += ' '; pend = false; }
            out += w.word + '=>';
            i = arrAt + 2;
            regexOk = true; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false;
            continue;
          }
        }
      }
      if (pend) { if (keepSpace(out[out.length - 1] || '\n', c)) out += ' '; pend = false; }
      const pKind = fnDeclHead ? 'fnDecl' : CTRL_KW.has(lastWord) ? 'ctrl' : STMT_PAREN_KW.has(lastWord) ? 'stmtParen' : 'expr';
      parenStack.push(pKind);
      nestStack.push('(');
      out += c; i++; regexOk = true; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false;
      continue;
    }
    if (c === ')') {
      const pKind = parenStack.pop() || 'expr';
      if (nestStack.length) nestStack.pop();
      regexOk = pKind === 'ctrl';
      emptyStmtTarget = pKind === 'ctrl';
      afterStmtParen = pKind === 'ctrl' || pKind === 'stmtParen' || pKind === 'fnDecl';
      stmtStart = pKind === 'ctrl';
      out += c; i++; lastWord = ''; expectFnName = false; fnDeclHead = false; memberOk = pKind === 'expr';
      continue;
    }
    if (c === '[') {
      if (memberOk) {
        const qAt = skipWsComments(i + 1);
        if (code[qAt] === '"' || code[qAt] === "'") {
          const qEnd = skipQuoted(code, qAt);
          const cl = skipWsComments(qEnd);
          if (code[cl] === ']') {
            const inner = code.slice(qAt + 1, qEnd - 1);
            if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(inner)) {
              out += '.' + inner;
              i = cl + 1;
              regexOk = false; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = true;
              continue;
            }
          }
        }
      }
      bracketDepth++; nestStack.push('['); out += c; i++; regexOk = true; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false; continue;
    }
    if (c === '{') {
      const isStmt = afterStmtParen || STMT_BLOCK_KW.has(lastWord) || out.endsWith('=>');
      braceStack.push(isStmt ? 'stmt' : 'expr');
      nestStack.push(isStmt ? '{' : 'obj');
      blockStack.push({ decl: '', parenBase: parenStack.length, bracketBase: bracketDepth });
      out += c; i++; regexOk = true; lastWord = ''; emptyStmtTarget = false; stmtStart = isStmt; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false;
      continue;
    }
    if (c === '}') {
      const kind = braceStack.pop() || 'expr';
      if (nestStack.length) nestStack.pop();
      if (blockStack.length > 1) blockStack.pop();
      if (kind === 'tmpl' || kind === 'tmplHtml' || kind === 'tmplTag') { i = copyTemplate(i, kind !== 'tmpl', kind === 'tmplTag'); memberOk = false; continue; }
      out += c; i++; regexOk = true; lastWord = ''; emptyStmtTarget = false; stmtStart = kind === 'stmt'; lastBraceKind = kind; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false;
      continue;
    }
    if (c === ']') {
      if (bracketDepth > 0) bracketDepth--;
      if (nestStack.length) nestStack.pop();
      out += c; i++; regexOk = false; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = true;
      continue;
    }
    if ((c === '+' && code[i + 1] === '+') || (c === '-' && code[i + 1] === '-')) {
      out += code.slice(i, i + 2); i += 2; regexOk = false; lastWord = ''; emptyStmtTarget = false; stmtStart = false; expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false;
      continue;
    }
    if (c === '*' && expectFnName) {
      out += c; i++; regexOk = true; lastWord = ''; emptyStmtTarget = false; stmtStart = false; afterStmtParen = false; memberOk = false;
      continue;
    }
    out += c; i++;
    regexOk = true; lastWord = '';
    emptyStmtTarget = c === ':';
    stmtStart = c === ';';
    expectFnName = false; fnDeclHead = false; afterStmtParen = false; memberOk = false;
  }
  return elideBlocks(out.replace(/[ \t\n]+$/, ''));
}

// Lexer-safe block-brace elision for single-statement and pure expression-statement blocks after if(...), for(...), while(...), and else.
// Never touches blocks containing nested braces, newlines, declarations, control keywords, arrows at depth 0, or labels.
const BLOCK_FORBID_KW = new Set(['const', 'let', 'var', 'function', 'class', 'if', 'else', 'for', 'while', 'do', 'switch', 'try', 'catch', 'finally', 'import', 'export', 'with', 'debugger', 'yield', 'await']);
const BLOCK_JUMP_KW = new Set(['return', 'break', 'continue', 'throw']);
function skipRegexLit(code, i) {
  let j = i + 1, inClass = false;
  while (j < code.length) {
    const ch = code[j];
    if (ch === '\\') { j += 2; continue; }
    if (ch === '[') { inClass = true; j++; continue; }
    if (ch === ']') { inClass = false; j++; continue; }
    if (ch === '/' && !inClass) { j++; break; }
    if (ch === '\n') break;
    j++;
  }
  while (j < code.length && /[a-zA-Z]/.test(code[j])) j++;
  return j;
}
function tryCompactBlockBody(body) {
  let p = 0, b = 0, semi = [], hasJump = false, regexOk = true, afterDot = false, stmtStart = true;
  for (let i = 0; i < body.length;) {
    const c = body[i];
    if (c === '"' || c === "'" || c === '`') { i = skipQuoted(body, i); regexOk = false; afterDot = false; stmtStart = false; continue; }
    if (c === '/' && regexOk) { i = skipRegexLit(body, i); regexOk = false; afterDot = false; stmtStart = false; continue; }
    if (c === '{' || c === '}' || c === '\n') return null;
    if (ID_START.test(c)) {
      let j = i + 1;
      while (j < body.length && ID_CONT.test(body[j])) j++;
      const w = body.slice(i, j);
      if (!afterDot) {
        if (BLOCK_FORBID_KW.has(w)) return null;
        if (BLOCK_JUMP_KW.has(w)) {
          if (p !== 0 || b !== 0 || !stmtStart) return null;
          hasJump = true;
        }
        if (stmtStart && p === 0 && b === 0 && body[j] === ':') return null;
        regexOk = REGEX_KW.has(w);
      } else { regexOk = false; }
      afterDot = false; stmtStart = false; i = j; continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < body.length && /[0-9a-zA-Z_.]/.test(body[j])) {
        if ((body[j] === 'e' || body[j] === 'E') && (body[j + 1] === '+' || body[j + 1] === '-')) j += 2;
        else j++;
      }
      regexOk = false; afterDot = false; stmtStart = false; i = j; continue;
    }
    if (c === '.') { afterDot = true; regexOk = false; stmtStart = false; i++; continue; }
    afterDot = false;
    if (c === '(') { p++; regexOk = true; stmtStart = false; i++; continue; }
    if (c === ')') { p--; regexOk = false; stmtStart = false; i++; continue; }
    if (c === '[') { b++; regexOk = true; stmtStart = false; i++; continue; }
    if (c === ']') { b--; regexOk = false; stmtStart = false; i++; continue; }
    if (c === '=' && body[i + 1] === '>') { if (p === 0 && b === 0) return null; regexOk = true; stmtStart = false; i += 2; continue; }
    if (c === ';' && p === 0 && b === 0) {
      if (i + 1 < body.length) semi.push(i);
      regexOk = true; stmtStart = true; i++; continue;
    }
    regexOk = c !== '+' && c !== '-' ? true : body[i + 1] !== c;
    if ((c === '+' || c === '-') && body[i + 1] === c) i += 2; else i++;
    stmtStart = false;
  }
  if (p !== 0 || b !== 0) return null;
  if (!body.length) return ';';
  if (hasJump) return semi.length === 0 ? body : null;
  if (!semi.length) return body;
  let joined = '', prev = 0;
  for (const s of semi) { joined += body.slice(prev, s) + ','; prev = s + 1; }
  return joined + body.slice(prev);
}
function elideBlocks(code) {
  let out = '', regexOk = true, afterDot = false, lastWord = '';
  const parenKinds = [];
  for (let i = 0; i < code.length;) {
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') {
      const end = skipQuoted(code, i);
      out += code.slice(i, end); i = end; regexOk = false; afterDot = false; lastWord = '';
      continue;
    }
    if (c === '/' && regexOk) {
      const end = skipRegexLit(code, i);
      out += code.slice(i, end); i = end; regexOk = false; afterDot = false; lastWord = '';
      continue;
    }
    if (ID_START.test(c)) {
      let j = i + 1;
      while (j < code.length && ID_CONT.test(code[j])) j++;
      const w = code.slice(i, j);
      if (!afterDot && w === 'else' && code[j] === '{') {
        const end = findBlockBraceEnd(code, j);
        if (end > j) {
          const compact = tryCompactBlockBody(code.slice(j + 1, end - 1));
          if (compact !== null) {
            const nxt = code[end] || '';
            const needSemi = compact !== ';' && nxt !== '' && nxt !== '}' && nxt !== ';' && nxt !== ')';
            const needSp = compact !== ';' && WORDISH.test(compact[0]);
            const rep = 'else' + (needSp ? ' ' : '') + compact + (needSemi ? ';' : '');
            if (rep.length < end - i) {
              out += rep; i = end; regexOk = true; afterDot = false; lastWord = '';
              continue;
            }
          }
        }
      }
      out += w; i = j;
      if (afterDot) { regexOk = false; afterDot = false; lastWord = ''; }
      else { regexOk = REGEX_KW.has(w); lastWord = w; }
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < code.length && /[0-9a-zA-Z_.]/.test(code[j])) {
        if ((code[j] === 'e' || code[j] === 'E') && (code[j + 1] === '+' || code[j + 1] === '-')) j += 2;
        else j++;
      }
      out += code.slice(i, j); i = j; regexOk = false; afterDot = false; lastWord = '';
      continue;
    }
    if (c === '.') { out += c; i++; afterDot = true; regexOk = false; lastWord = ''; continue; }
    afterDot = false;
    if (c === '(') {
      parenKinds.push(CTRL_KW.has(lastWord) ? 'ctrl' : 'expr');
      out += c; i++; regexOk = true; lastWord = '';
      continue;
    }
    if (c === ')') {
      const pk = parenKinds.pop() || 'expr';
      out += c; i++; lastWord = '';
      if (pk === 'ctrl' && code[i] === '{') {
        const end = findBlockBraceEnd(code, i);
        if (end > i) {
          const compact = tryCompactBlockBody(code.slice(i + 1, end - 1));
          if (compact !== null) {
            const nxt = code[end] || '';
            const needSemi = compact !== ';' && nxt !== '' && nxt !== '}' && nxt !== ';' && nxt !== ')';
            const rep = compact + (needSemi ? ';' : '');
            if (rep.length < end - i) {
              out += rep; i = end; regexOk = true;
              continue;
            }
          }
        }
      }
      regexOk = pk === 'ctrl';
      continue;
    }
    if ((c === '+' || c === '-') && code[i + 1] === c) { out += code.slice(i, i + 2); i += 2; regexOk = false; lastWord = ''; continue; }
    out += c; i++;
    regexOk = c !== ']'; lastWord = '';
  }
  return out;
}
function findBlockBraceEnd(code, openAt) {
  let d = 0, regexOk = true;
  for (let i = openAt; i < code.length;) {
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') { i = skipQuoted(code, i); regexOk = false; continue; }
    if (c === '/' && regexOk) { i = skipRegexLit(code, i); regexOk = false; continue; }
    if (c === '{') { d++; i++; regexOk = true; continue; }
    if (c === '}') { d--; i++; regexOk = true; if (d === 0) return i; continue; }
    if (ID_START.test(c)) {
      let j = i + 1; while (j < code.length && ID_CONT.test(code[j])) j++;
      regexOk = REGEX_KW.has(code.slice(i, j)); i = j; continue;
    }
    regexOk = !/[0-9)\]]/.test(c);
    i++;
  }
  return -1;
}

// Names bound by the declarators of `export const|let|var …` starting at code[i]:
//   a = 1, b = 2   { a, b: c, d = 1, ...e } = o   [x, , y] = arr
// Scans to the end of the statement (top-level `;`, or a newline that ASI would end it at).
function declaredNames(code, i, where) {
  const names = [];
  let depth = 0, expectName = true, last = '';
  while (i < code.length) {
    if (expectName) {
      const m = /^\s*([\w$]+|\{[^{}]*\}|\[[^[\]]*\])/.exec(code.slice(i, i + 4000));
      if (!m) throw new Error(`unsupported export declaration in ${where}: ${code.slice(i, i + 60).trim()}`);
      const p = m[1];
      if (p[0] === '{' || p[0] === '[') {
        for (let part of p.slice(1, -1).split(',')) {
          part = part.trim().replace(/^\.\.\./, '').split('=')[0].trim();
          if (p[0] === '{' && part.includes(':')) part = part.split(':')[1].trim();
          if (!part) continue;
          if (!/^[\w$]+$/.test(part)) throw new Error(`unsupported destructuring export in ${where}: ${p}`);
          names.push(part);
        }
      } else names.push(p);
      i += m[0].length; expectName = false; last = 'x';
      continue;
    }
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') { i = skipQuoted(code, i); last = 'x'; continue; }
    if (c === '/' && code[i + 1] === '/') { const e = code.indexOf('\n', i); i = e < 0 ? code.length : e; continue; }
    if (c === '/' && code[i + 1] === '*') { const e = code.indexOf('*/', i + 2); i = e < 0 ? code.length : e + 2; continue; }
    if (c === '\\') { i += 2; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth === 0 && c === ',') expectName = true;
    else if (depth === 0 && c === ';') break;
    else if (depth === 0 && c === '\n') {
      const next = (/\S/.exec(code.slice(i, i + 200)) || [''])[0];
      if (!/[,=+\-*/%&|^<>?:([{.!~]/.test(last) && !/[,.?:+\-*/%&|^=<>]/.test(next)) break;
    }
    if (!/\s/.test(c)) last = c;
    i++;
  }
  return names;
}

// Built-in / browser global identifiers that a hoisted module must never shadow at outer IIFE scope.
const HOIST_RESERVED = new Set([
  'window', 'document', 'globalThis', 'self', 'top', 'parent', 'frames', 'opener', 'closed', 'origin',
  'location', 'history', 'navigator', 'screen', 'innerWidth', 'innerHeight', 'devicePixelRatio',
  'name', 'status', 'length', 'event', 'performance', 'localStorage', 'sessionStorage', 'console',
  'Math', 'Object', 'Array', 'Number', 'String', 'Boolean', 'JSON', 'Date', 'Promise', 'Map', 'Set',
  'WeakMap', 'WeakSet', 'RegExp', 'Error', 'TypeError', 'RangeError', 'Symbol', 'Proxy', 'Reflect', 'Intl',
  'Float32Array', 'Float64Array', 'Uint8Array', 'Uint16Array', 'Uint32Array', 'Int8Array', 'Int16Array', 'Int32Array',
  'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'queueMicrotask', 'structuredClone', 'getComputedStyle', 'ResizeObserver', 'IntersectionObserver', 'MutationObserver',
  'CustomEvent', 'Event', 'StorageEvent', 'HTMLCanvasElement', 'Image', 'URL', 'Blob', 'FileReader', 'fetch',
  'atob', 'btoa', 'crypto', 'focus', 'blur', 'print', 'stop', 'open', 'close', 'alert', 'confirm', 'prompt',
  'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'encodeURIComponent', 'decodeURIComponent', 'Infinity', 'NaN', 'undefined',
  'AudioContext', 'OfflineAudioContext', 'THREE', 'PB_ASSETS', 'arguments', 'eval',
]);

// All depth-0 declared identifiers in a module's post-import/post-export code (const/let/var, function, class).
function topLevelDecls(code, where) {
  const bl = blankLiterals(code), decls = new Set();
  let d = 0, p = 0, b = 0, prevTok = ';';
  for (let i = 0; i < bl.length; i++) {
    const ch = bl[i];
    if (d === 0 && p === 0 && b === 0 && (prevTok === ';' || prevTok === '\n' || prevTok === '}')) {
      const rest = bl.slice(i, i + 120);
      const mf = /^(?:async\s+)?function\s*\*?\s+([\w$]+)/.exec(rest);
      if (mf) decls.add(mf[1]);
      else {
        const mc = /^class\s+([\w$]+)/.exec(rest);
        if (mc) decls.add(mc[1]);
        else {
          const mv = /^(?:const|let|var)(?=[\s{[])/.exec(rest);
          if (mv) for (const n of declaredNames(bl, i + mv[0].length, where)) decls.add(n);
        }
      }
    }
    if (ch === '{') d++; else if (ch === '}') d--;
    else if (ch === '(') p++; else if (ch === ')') p--;
    else if (ch === '[') b++; else if (ch === ']') b--;
    if (ch === '\n' || !/\s/.test(ch)) prevTok = ch;
  }
  return decls;
}

// Minimal ES module bundler for local relative imports. Supports:
//   import X from './a.js'; import { a, b as c } from './a.js'; import * as ns from './a.js'; import './a.js';
//   export const/let/var a = 1, b = 2; export const { a, b } = o; export function/class name;
//   export { a, b as c }; export default expr;
// Any other `export` form fails the build rather than shipping a stray keyword.
function bundleModules(entryFile) {
  const order = [];
  const ids = new Map();
  const usedNames = new Map();
  const usedAll = new Set();
  const markUsed = (dep, name) => {
    let s = usedNames.get(dep);
    if (!s) { s = new Set(); usedNames.set(dep, s); }
    s.add(name);
  };
  const visit = (file, stack = []) => {
    if (ids.has(file)) return;
    if (stack.includes(file)) throw new Error('circular import: ' + [...stack, file].map((f) => path.relative(srcDir, f)).join(' → '));
    const code = read(file);
    const deps = [];
    code.replace(/^\s*import\s+(?:([\s\S]*?)\s+from\s+)?['"]([^'"]+)['"]\s*;?/gm, (m, what, spec) => {
      if (isRemote(spec)) throw new Error(`remote import not allowed: ${spec} in ${file}`);
      if (!spec.startsWith('.')) throw new Error(`bare import not supported (vendor it into src/): ${spec} in ${file}`);
      const dep = path.resolve(path.dirname(file), spec);
      deps.push(dep);
      if (what) {
        what = what.trim();
        if (/^\*\s+as\s+/.test(what)) usedAll.add(dep);
        else {
          const def = what.match(/^([\w$]+)\s*(?:,\s*(\{[\s\S]*\}))?$/);
          let named = what.startsWith('{') ? what : null;
          if (def) { markUsed(dep, 'default'); named = def[2] || null; }
          if (named) {
            for (const s of named.replace(/[{}]/g, '').split(',').map((x) => x.trim()).filter(Boolean)) {
              markUsed(dep, s.split(/\s+as\s+/)[0].trim());
            }
          }
        }
      }
    });
    for (const d of deps) visit(d, [...stack, file]);
    ids.set(file, '_' + ids.size);
    order.push(file);
  };
  visit(entryFile);

  // Hoist collision-free modules and non-colliding shared exports directly into the outer strict IIFE
  // (zero identifier renaming; private collisions keep their own IIFE wrapper; large async-only
  // modules are deterministically deflate-raw compressed and inflated once on first call).
  const hoistedNames = new Set();
  const hoistedExports = new Map(); // depFile -> Set of exported names already bound in outer scope
  const parts = [];
  let needLazyHelper = false;
  for (let idx = 0; idx < order.length; idx++) {
    const file = order[idx];
    const id = ids.get(file);
    let code = read(file);
    const exportsList = [];
    const asyncExports = new Set();
    const localImportNames = new Set();
    const hoistedAliases = []; // [outerName, localAlias]
    const extParams = new Map(); // localName -> outerExpr (for lazy-inflated modules)
    code = code.replace(/^\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?/gm, (m, what, spec) => {
      const depFile = path.resolve(path.dirname(file), spec);
      const dep = ids.get(depFile);
      const depHoisted = hoistedExports.get(depFile);
      const out = [];
      what = what.trim();
      const ns = what.match(/^\*\s+as\s+([\w$]+)$/);
      if (ns) { localImportNames.add(ns[1]); extParams.set(dep, dep); return `const ${ns[1]}=${dep};`; }
      const def = what.match(/^([\w$]+)\s*(?:,\s*(\{[\s\S]*\}))?$/);
      let named = what.startsWith('{') ? what : null;
      if (def) { localImportNames.add(def[1]); extParams.set(dep, dep); out.push(`const ${def[1]}=${dep}.default;`); named = def[2] || null; }
      if (named) {
        const fromDep = [];
        for (const s of named.replace(/[{}]/g, '').split(',').map((x) => x.trim()).filter(Boolean)) {
          const [a0, b0] = s.split(/\s+as\s+/);
          const a = a0.trim(), b = b0 ? b0.trim() : a;
          if (depHoisted && depHoisted.has(a)) {
            extParams.set(b, a);
            if (b !== a) { localImportNames.add(b); hoistedAliases.push([a, b]); }
          } else {
            extParams.set(dep, dep);
            localImportNames.add(b);
            fromDep.push(b !== a ? `${a}:${b}` : a);
          }
        }
        if (fromDep.length) out.push(`const{${fromDep.join(',')}}=${dep};`);
      }
      return out.join('');
    });
    code = code.replace(/^\s*import\s+['"]([^'"]+)['"]\s*;?/gm, '');
    let hasDefault = false;
    code = code.replace(/^(\s*)export\s+default\s+/m, (m, ws) => { hasDefault = true; exportsList.push('default:__default'); return `${ws}const __default = `; });
    const where = path.relative(srcDir, file);
    code = code.replace(/^(\s*)export\s+(const|let|var)(?=[\s{[])/gm, (m, ws, kw, off, all) => {
      exportsList.push(...declaredNames(all, off + m.length, where));
      return `${ws}${kw}`;
    });
    code = code.replace(/^(\s*)export\s+(function\s*\*?|async\s+function\s*\*?|class)\s*([\w$]+)/gm, (m, ws, kw, name) => {
      exportsList.push(name);
      if (/^async\s+function\b/.test(kw)) asyncExports.add(name);
      return `${ws}${kw.trim()} ${name}`;
    });
    code = code.replace(/^\s*export\s*\{([^}]*)\}\s*;?/gm, (m, list) => {
      for (const s of list.split(',').map((x) => x.trim()).filter(Boolean)) {
        const [a, b] = s.split(/\s+as\s+/);
        exportsList.push(b ? `${b.trim()}:${a.trim()}` : a.trim());
      }
      return '';
    });
    const stray = /^[ \t]*export\b.*$/m.exec(blankLiterals(code));
    if (stray) {
      const line = code.slice(0, stray.index).split('\n').length;
      throw new Error(`unsupported export form in ${where} (bundled line ${line}): ${stray[0].trim().slice(0, 80)}`);
    }
    const keepAll = usedAll.has(file);
    const need = usedNames.get(file);
    const liveExports = keepAll ? exportsList : need ? exportsList.filter((e) => need.has(e.split(':')[0])) : [];
    if (!keepAll && file !== entryFile) {
      const keepLocal = new Set(liveExports.map((e) => { const p = e.split(':'); return p[p.length - 1]; }));
      code = pruneDeadTopLevel(code, keepLocal);
    }
    const decls = topLevelDecls(code, where);
    for (const n of localImportNames) decls.add(n);
    const hasAliasExp = liveExports.some((e) => e.includes(':'));
    const body = stripJs(code);
    const sep = !body || /[;}]$/.test(body) ? '' : ';';
    const canLazyDeflate = file !== entryFile && !keepAll && !hasDefault && !hasAliasExp
      && liveExports.length > 0 && body.length >= 32768
      && liveExports.every((e) => asyncExports.has(e) && !hoistedNames.has(e) && !HOIST_RESERVED.has(e));
    if (canLazyDeflate) {
      const paramNames = [...extParams.keys()].join(',');
      const argExprs = [...extParams.values()].join(',');
      const payload = `window.__hsg_m((${paramNames})=>{"use strict";${body}${sep}return{${liveExports.join(',')}}});`;
      new vm.Script(payload, { filename: where });
      const b64 = zlib.deflateRawSync(Buffer.from(payload, 'utf8'), { level: 9 }).toString('base64');
      needLazyHelper = true;
      for (const n of liveExports) hoistedNames.add(n);
      hoistedExports.set(file, new Set(liveExports));
      const modVar = `__lm${idx}`, promVar = `__lp${idx}`;
      const fns = liveExports.map((n) => `async function ${n}(...args){if(!${modVar})${modVar}=await(${promVar}||=__hsg_load("${b64}",[${argExprs}]).catch(e=>{${promVar}=null;throw e}));return ${modVar}.${n}(...args)}`).join('');
      parts.push(`let ${modVar},${promVar};${fns}`);
      continue;
    }
    const canHoistBody = file !== entryFile && !keepAll && !hasDefault && !hasAliasExp
      && !/\b(?:eval|with)\b/.test(blankLiterals(code))
      && [...decls].every((n) => !hoistedNames.has(n) && !HOIST_RESERVED.has(n));
    const aliasParams = hoistedAliases.map(([, b]) => b).join(',');
    const aliasArgs = hoistedAliases.map(([a]) => a).join(',');
    const aliasDecl = canHoistBody && hoistedAliases.length ? `let ${hoistedAliases.map(([a, b]) => `${b}=${a}`).join(',')};` : '';
    if (canHoistBody) {
      for (const n of decls) hoistedNames.add(n);
      hoistedExports.set(file, new Set(liveExports));
      parts.push(`${aliasDecl}${body}${sep}`);
    } else if (!liveExports.length) {
      parts.push(`((${aliasParams})=>{${body}})(${aliasArgs});`);
    } else {
      const expNames = liveExports.map((e) => e.split(':')[0]);
      const canHoistExp = !keepAll && !hasDefault && expNames.every((n) => !hoistedNames.has(n) && !HOIST_RESERVED.has(n));
      if (canHoistExp) {
        for (const n of expNames) hoistedNames.add(n);
        hoistedExports.set(file, new Set(expNames));
        parts.push(`let{${expNames.join(',')}}=((${aliasParams})=>{${body}${sep}return{${liveExports.join(',')}}})(${aliasArgs});`);
      } else {
        parts.push(`let ${id}=((${aliasParams})=>{${body}${sep}return{${liveExports.join(',')}}})(${aliasArgs});`);
      }
    }
  }
  const lazyHelper = needLazyHelper
    ? 'let __hsg_inf=async b=>{let s=atob(b),u=new Uint8Array(s.length),i=0;for(;i<s.length;i++)u[i]=s.charCodeAt(i);let d=new DecompressionStream("deflate-raw"),w=d.writable.getWriter(),wp=w.write(u).then(()=>w.close()),r=d.readable.getReader(),t=new TextDecoder,o="";for(;;){let c=await r.read();if(c.done)break;o+=t.decode(c.value,{stream:!0})}await wp;return o+t.decode()},__hsg_load=(b,a)=>__hsg_inf(b).then(src=>{let f,s=document.createElement("script");window.__hsg_m=x=>{f=x};s.textContent=src;try{document.head.appendChild(s)}finally{s.remove();delete window.__hsg_m}return f(...a)});'
    : '';
  const bundled = `(()=>{"use strict";${lazyHelper}${parts.join('')}})();`;
  new vm.Script(bundled, { filename: 'index.html' });
  return bundled;
}

// Losslessly prune unreferenced pure top-level declarations (function declarations and single pure const literals/arrows)
// that are not exported to any consumer and have zero internal references (e.g. test-only helpers kept in src/).
function findDeclEnd(code, start, isFn) {
  let d = 0, p = 0, b = 0, seenBrace = false;
  for (let i = start; i < code.length;) {
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') { i = skipQuoted(code, i); continue; }
    if (c === '/' && code[i + 1] === '/') { const e = code.indexOf('\n', i); i = e < 0 ? code.length : e + 1; continue; }
    if (c === '/' && code[i + 1] === '*') { const e = code.indexOf('*/', i + 2); i = e < 0 ? code.length : e + 2; continue; }
    if (c === '{') { d++; seenBrace = true; i++; continue; }
    if (c === '}') { d--; i++; if (isFn && seenBrace && d === 0 && p === 0 && b === 0) return i; continue; }
    if (c === '(') p++; else if (c === ')') p--;
    else if (c === '[') b++; else if (c === ']') b--;
    else if (!isFn && d === 0 && p === 0 && b === 0 && c === ';') return i + 1;
    i++;
  }
  return -1;
}
function blankForRefs(code) {
  let out = '';
  for (let i = 0; i < code.length;) {
    const c = code[i];
    if (c === '"' || c === "'") { const e = skipQuoted(code, i); out += code.slice(i, e).replace(/[^\n]/g, ' '); i = e; continue; }
    if (c === '/' && code[i + 1] === '/') { const e = code.indexOf('\n', i); const end = e < 0 ? code.length : e; out += ' '.repeat(end - i); i = end; continue; }
    if (c === '/' && code[i + 1] === '*') { const e = code.indexOf('*/', i + 2); const end = e < 0 ? code.length : e + 2; out += code.slice(i, end).replace(/[^\n]/g, ' '); i = end; continue; }
    out += c; i++;
  }
  return out;
}
function pruneDeadTopLevel(code, keepSet) {
  if (/\b(?:eval|with)\b/.test(blankLiterals(code))) return code;
  let changed = true;
  while (changed) {
    changed = false;
    const bl = blankLiterals(code), refsText = blankForRefs(code);
    for (const [isFn, re] of [
      [true, /^(?:async\s+)?function\s*\*?\s+([\w$]+)\s*\(/gm],
      [false, /^const\s+([\w$]+)\s*=\s*(?:(?:\([^)]*\)|[\w$]+)\s*=>|(?:-?\d|['"`\[{]))/gm],
    ]) {
      let m;
      while ((m = re.exec(bl)) !== null) {
        const name = m[1];
        if (keepSet.has(name)) continue;
        let d = 0, p = 0, b = 0;
        for (let k = 0; k < m.index; k++) {
          const ch = bl[k];
          if (ch === '{') d++; else if (ch === '}') d--;
          else if (ch === '(') p++; else if (ch === ')') p--;
          else if (ch === '[') b++; else if (ch === ']') b--;
        }
        if (d !== 0 || p !== 0 || b !== 0) continue;
        if ((refsText.match(new RegExp('\\b' + name.replace(/\$/g, '\\$') + '\\b', 'g')) || []).length !== 1) continue;
        const end = findDeclEnd(code, m.index, isFn);
        if (end <= m.index) continue;
        if (!isFn) {
          const sn = bl.slice(m.index, end);
          let dd = 0, pp = 0, bb = 0, hasComma = false;
          for (const ch of sn) {
            if (ch === '{') dd++; else if (ch === '}') dd--;
            else if (ch === '(') pp++; else if (ch === ')') pp--;
            else if (ch === '[') bb++; else if (ch === ']') bb--;
            else if (ch === ',' && dd === 0 && pp === 0 && bb === 0) hasComma = true;
          }
          if (hasComma) continue;
          const rhs = sn.slice(sn.indexOf('=') + 1).trim();
          const isArrow = /^(?:\([^)]*\)|[\w$]+)\s*=>/.test(rhs);
          if (!isArrow && /\(/.test(rhs)) continue;   // skip non-arrow initializers that may call a side-effecting function
        }
        code = code.slice(0, m.index) + code.slice(end);
        changed = true;
        break;
      }
      if (changed) break;
    }
  }
  return code;
}

function build() {
  let html = read(entry)
    .replace(/<!--(?!\s*@inline\b)[\s\S]*?-->/g, '')
    .replace(/^[ \t]+/gm, '')
    .replace(/\n{2,}/g, '\n')
    .replace(/>\n+(?=<)/g, '>')
    .replace(/<([a-z][a-z0-9-]*)(\s[^<>]*)>/gi, (tag, name, attrs) => {
      if (/^(?:link|script)$/i.test(name)) return tag;
      return '<' + name + attrs.replace(/ ([a-z][a-z0-9:-]*)=["']([A-Za-z0-9._-]+)["'](?=[ >/])/gi, (m, k, v) => {
        if ((k === 'id' && v === 'boot') || (k === 'role' && v === 'status')) return m;
        return ` ${k}=${v}`;
      }) + '>';
    });
  html = html.replace(/<link\s+[^>]*rel=["']stylesheet["'][^>]*>/gi, (tag) => {
    const href = (tag.match(/href=["']([^"']+)["']/i) || [])[1];
    if (!href) return tag;
    if (isRemote(href)) throw new Error('remote stylesheet not allowed: ' + href);
    return `<style>${safeStyle(inlineCss(path.resolve(srcDir, href)))}</style>`;
  });
  html = html.replace(/<script\s+([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi, (tag, pre, src, post) => {
    if (isRemote(src)) throw new Error('remote script not allowed: ' + src);
    const file = path.resolve(srcDir, src);
    if (/type=["']module["']/i.test(pre + post)) return `<script>${safeScript(bundleModules(file))}</script>`;
    return `<script>${safeScript(read(file))}</script>`;
  });
  html = html.replace(/<!--\s*@inline\s+(\S+)\s+as\s+(\w+)\s*-->/g, (m, rel, name) => {
    const file = path.resolve(srcDir, rel);
    const raw = read(file);
    const value = rel.endsWith('.json') ? JSON.stringify(JSON.parse(raw)) : JSON.stringify(raw);
    return `<script>const ${name}=${safeScript(value)};</script>`;
  });
  const banner = `<!-- GENERATED by shared/tools/inline.mjs from src/ – edit src/, not this file. ${new Date().toISOString()} -->\n`;
  html = html.replace(/^(<!doctype html>)/i, `$1\n${banner}`);
  fs.writeFileSync(outFile, html);
  console.log(`built ${path.relative(process.cwd(), outFile)} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
}

build();
if (args.includes('--watch')) {
  let timer = null;
  fs.watch(srcDir, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => { try { build(); } catch (e) { console.error('build failed:', e.message); } }, 100);
  });
  console.log('watching ' + path.relative(process.cwd(), srcDir));
}
