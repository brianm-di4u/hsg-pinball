// Seeded RNG (mulberry32): rules, mystery awards and attract shows draw from it so tests replay exactly.
export function mulberry32(seed) {
  let a = seed >>> 0;
  const next = function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.state = () => a;
  return next;
}

export function makeRng(seed) {
  const next = mulberry32(seed);
  const r = { seed, next, state: next.state };
  r.int = (n) => Math.floor(r.next() * n);
  r.pick = (arr) => arr[r.int(arr.length)];
  r.range = (a, b) => a + r.next() * (b - a);
  return r;
}
