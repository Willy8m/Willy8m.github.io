// Pure color utilities: parsing, WCAG 2.x contrast, and fix suggestions.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Parse #rgb, #rrggbb, #rrggbbaa (alpha ignored), rgb(), hsl(). Returns {r,g,b} 0-255 or null. */
export function parseColor(input) {
  if (typeof input !== 'string') return null;
  const s = input.trim().toLowerCase();
  let m = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  m = s.match(/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/);
  if (m) {
    const [r, g, b] = m.slice(1, 4).map(Number);
    if ([r, g, b].some((v) => v > 255)) return null;
    return { r, g, b };
  }
  m = s.match(/^hsla?\(\s*(-?[\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/);
  if (m) return hslToRgb({ h: Number(m[1]), s: Number(m[2]), l: Number(m[3]) });
  return null;
}

export function toHex({ r, g, b }) {
  return '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
}

export function normalizeHex(input) {
  const c = parseColor(input);
  return c ? toHex(c) : null;
}

/** Extract every color-looking token from free text (hex, rgb(), hsl()). */
export function extractColors(text) {
  const re = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi;
  const out = [];
  for (const tok of String(text).match(re) || []) {
    const hex = normalizeHex(tok);
    if (hex && !out.includes(hex)) out.push(hex);
  }
  return out;
}

function channel(v) {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance({ r, g, b }) {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a, b) {
  const ca = typeof a === 'string' ? parseColor(a) : a;
  const cb = typeof b === 'string' ? parseColor(b) : b;
  const la = luminance(ca);
  const lb = luminance(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** WCAG 2.x rating for text. */
export function rating(ratio) {
  if (ratio >= 7) return { level: 'AAA', label: 'AAA', pass: true };
  if (ratio >= 4.5) return { level: 'AA', label: 'AA', pass: true };
  if (ratio >= 3) return { level: 'AA18', label: 'AA Large', pass: false };
  return { level: 'FAIL', label: 'Fail', pass: false };
}

/** Truncate (not round) to 2 decimals so 4.499 never displays as 4.50. */
export function formatRatio(ratio) {
  return (Math.floor(ratio * 100) / 100).toFixed(2);
}

export function rgbToHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h, s: s * 100, l: l * 100 };
}

export function hslToRgb({ h, s, l }) {
  h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
}

/**
 * Find the closest color to `fg` (same hue & saturation, changed lightness)
 * that reaches `target` contrast against `bg`. Tries lighter and darker and
 * returns the smaller lightness change, or null if neither direction works.
 */
export function suggestFix(fg, bg, target) {
  const f = parseColor(fg), b = parseColor(bg);
  if (!f || !b) return null;
  if (contrast(f, b) >= target) return { hex: toHex(f), ratio: contrast(f, b), delta: 0 };
  const hsl = rgbToHsl(f);
  const candidates = [];
  for (const dir of [1, -1]) {
    const end = dir > 0 ? 100 : 0;
    const endRgb = hslToRgb({ ...hsl, l: end });
    if (contrast(endRgb, b) < target) continue;
    // binary search for the smallest lightness change meeting the target
    let lo = hsl.l, hi = end;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (contrast(hslToRgb({ ...hsl, l: mid }), b) >= target) hi = mid; else lo = mid;
    }
    let rgb = hslToRgb({ ...hsl, l: hi });
    // rounding can drop just below target; nudge until it passes
    let l = hi;
    while (contrast(rgb, b) < target && l !== end) {
      l = clamp(l + dir * 0.25, 0, 100);
      rgb = hslToRgb({ ...hsl, l });
    }
    if (contrast(rgb, b) >= target) candidates.push({ hex: toHex(rgb), ratio: contrast(rgb, b), delta: Math.abs(l - hsl.l) });
  }
  candidates.sort((x, y) => x.delta - y.delta);
  return candidates[0] || null;
}

/** Text color (black or white) that reads best on a given background. */
export function inkFor(bg) {
  const c = parseColor(bg);
  return contrast(c, { r: 0, g: 0, b: 0 }) >= contrast(c, { r: 255, g: 255, b: 255 }) ? '#000000' : '#ffffff';
}
