// W6-S2-03: which FACTS keys a source file can show in play. A fact() or factTurn() call reaches the keys written in it as strings, the
// keys of a `const NAME = [...]` list it names, and 'bh' + each bathhouse for 'bh' + name. Used by tools/check-facts.mjs and its test.
import { BATHHOUSES } from '../../src/js/sim/table-spa-city.js';

export function reachable(src) {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1')).join('\n');
  const lists = new Map([...code.matchAll(/const\s+([A-Za-z_$][\w$]*)\s*=\s*\[([^\]]*)\]/g)].map((m) => [m[1], [...m[2].matchAll(/'([^']+)'/g)].map((q) => q[1])]));
  const out = new Set();
  for (const m of code.matchAll(/\b(fact|factTurn)\(/g)) {
    if (/(?:const|function)\s+$/.test(code.slice(Math.max(0, m.index - 12), m.index))) continue;   // the helper's own definition
    let i = m.index + m[0].length, depth = 1;
    const start = i;
    while (i < code.length && depth) { const c = code[i++]; if (c === '(' || c === '[') depth++; else if (c === ')' || c === ']') depth--; }
    const args = code.slice(start, i - 1);
    for (const q of args.matchAll(/'([^']+)'/g)) out.add(q[1]);
    for (const id of args.match(/[A-Za-z_$][\w$]*/g) || []) for (const k of lists.get(id) || []) out.add(k);
    if (/'bh'\s*\+/.test(args)) for (const b of BATHHOUSES) out.add('bh' + b);
  }
  return out;
}
