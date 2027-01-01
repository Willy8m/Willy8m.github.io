// Orbit Garden — compact (de)serialisation of a garden for share links. Pure, no DOM.
export const MAX_SHARED = 150;
const r2 = v => Math.round(v * 100) / 100;
const r4 = v => Math.round(v * 10000) / 10000;

function b64urlEncode(s) {
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return atob(s);
}

/** bodies: [{x,y,vx,vy,m,color}] -> URL-safe string */
export function encodeGarden(bodies) {
  const b = bodies.slice(0, MAX_SHARED).map(o => [r2(o.x), r2(o.y), r4(o.vx), r4(o.vy), r2(o.m), o.color ?? 0]);
  return b64urlEncode(JSON.stringify({ v: 1, b }));
}

function validColor(c) {
  if (c === 'star' || c === 'star2') return c;
  return Number.isInteger(c) && c >= 0 && c < 64 ? c : 0;
}

/** URL-safe string -> [{x,y,vx,vy,m,color}] or null if invalid. */
export function decodeGarden(str) {
  try {
    const d = JSON.parse(b64urlDecode(String(str)));
    if (!d || d.v !== 1 || !Array.isArray(d.b)) return null;
    const out = [];
    for (const a of d.b.slice(0, MAX_SHARED)) {
      if (!Array.isArray(a) || !a.slice(0, 5).every(n => typeof n === 'number' && Number.isFinite(n))) continue;
      const [x, y, vx, vy, m] = a;
      if (m <= 0 || m > 1e6 || Math.abs(x) > 1e5 || Math.abs(y) > 1e5 || Math.abs(vx) > 1e3 || Math.abs(vy) > 1e3) continue;
      out.push({ x, y, vx, vy, m, color: validColor(a[5]) });
    }
    return out.length ? out : null;
  } catch { return null; }
}

/** Where to draw an edge marker for an off-screen point (sx, sy) in a W×H view, or null if visible. */
export function edgeMarker(sx, sy, W, H, pad = 14) {
  if (sx >= 0 && sx <= W && sy >= 0 && sy <= H) return null;
  const cx = W / 2, cy = H / 2;
  const dx = sx - cx, dy = sy - cy;
  const hx = cx - pad, hy = cy - pad;
  const t = Math.min(dx ? hx / Math.abs(dx) : Infinity, dy ? hy / Math.abs(dy) : Infinity);
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) };
}
