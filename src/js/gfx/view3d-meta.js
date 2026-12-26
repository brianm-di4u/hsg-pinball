// Synchronous 3D capability probe and required-model inventory, kept separate from view3d.js so
// the heavy 3D renderer module can stay lazy-inflated until a 3D tier boots.
import { K, LAYER } from '../sim/physics.js';
import { BATHHOUSES } from '../sim/table-spa-city.js';

export function probeGL() {
  if (!window.THREE) return false;
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

export function requiredModels(T) {
  const n = ['tower', 'arlington', 'vapors', 'bumper', 'flipper', 'spinner'];
  if (T && Array.isArray(T.segs)) { for (const s of T.segs) if (s.vis !== 'none' && s.mask === LAYER.FIELD && s.kind === K.TARGET && s.name && s.name.startsWith('bh')) n.push('bh_' + s.name.slice(2).toLowerCase()); }
  else for (const h of BATHHOUSES) n.push('bh_' + h.toLowerCase());
  return [...new Set(n)];
}
