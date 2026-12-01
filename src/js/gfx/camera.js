// The play camera as numbers: how far it leans, where it stands for a canvas of some shape, and where it sees a point of the table against the
// floor. The 3D view frames the table with this; tools/check-layout.mjs uses it to find what a tall toy covers.
export const FOV = 28;                 // degrees, top to bottom
export const PITCH_MAX = 0.36;         // radians off straight down; the follow camera that leaned to 0.75 is gone (CD-WF2-03)
export const pitchFor = (aspect) => (aspect < 0.75 ? 0.32 : Math.min(PITCH_MAX, 0.32 + (aspect - 0.75) * 0.6));
export const AIM = 0.47;               // the camera looks at the middle of the table, this far up it

/** Where the camera stands over a table w by h mm, in a canvas of this aspect: {x, y, z} in table mm (z up), its lean and its distance from the point it looks at. */
export function cameraFor(aspect, w, h) {
  const pitch = pitchFor(aspect), c = Math.cos(pitch), s = Math.sin(pitch), f = 1 / Math.tan((FOV * Math.PI) / 360);
  const corners = [[0, 0, 0], [w, 0, 0], [0, h, 0], [w, h, 0], [w * 0.85, 870, 80]];
  let lo = 500, hi = 12000;
  for (let it = 0; it < 30; it++) {
    const d = (lo + hi) / 2;
    const ok = corners.every(([x, y, z]) => {
      const dy = y - h * AIM, depth = d - z * c + dy * s;   // along the view, and up the picture
      return depth > 0 && Math.abs((x - w / 2) * f / depth / aspect) < 0.98 && Math.abs((dy * c + z * s) * f / depth) < 0.97;
    });
    if (ok) hi = d; else lo = d;
  }
  return { x: w / 2, y: h * AIM - s * hi, z: c * hi, pitch, d: hi };
}

/** Where a point of the table is seen against the floor by a camera from cameraFor: [x, y]. */
export function seenOnFloor([x, y, z], cam) { const k = cam.z / (cam.z - z); return [cam.x + (x - cam.x) * k, cam.y + (y - cam.y) * k]; }
