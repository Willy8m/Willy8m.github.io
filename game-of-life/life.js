// Pure Game of Life logic — no DOM. Usable from the browser and from node.

/** Create an empty world of w×h cells. */
export function createWorld(w, h) {
  return { w, h, cells: new Uint8Array(w * h) };
}

export function idx(world, x, y) {
  return y * world.w + x;
}

export function get(world, x, y) {
  if (x < 0 || y < 0 || x >= world.w || y >= world.h) return 0;
  return world.cells[y * world.w + x];
}

export function set(world, x, y, v) {
  if (x < 0 || y < 0 || x >= world.w || y >= world.h) return;
  world.cells[y * world.w + x] = v ? 1 : 0;
}

export function population(world) {
  let n = 0;
  const c = world.cells;
  for (let i = 0; i < c.length; i++) n += c[i];
  return n;
}

/**
 * Parse a rule string like "B3/S23" (also accepts "23/3" S/B notation).
 * Returns { birth: bool[9], survive: bool[9] } or null when invalid.
 */
export function parseRule(str) {
  const s = String(str).trim().toUpperCase().replace(/\s+/g, '');
  let b, sv;
  let m = s.match(/^B([0-8]*)\/S([0-8]*)$/);
  if (m) { b = m[1]; sv = m[2]; }
  else if ((m = s.match(/^S([0-8]*)\/B([0-8]*)$/))) { sv = m[1]; b = m[2]; }
  else if ((m = s.match(/^([0-8]*)\/([0-8]*)$/))) { sv = m[1]; b = m[2]; }
  else return null;
  const birth = new Array(9).fill(false);
  const survive = new Array(9).fill(false);
  for (const ch of b) birth[+ch] = true;
  for (const ch of sv) survive[+ch] = true;
  return { birth, survive };
}

export function ruleToString(rule) {
  const b = rule.birth.map((v, i) => (v ? i : '')).join('');
  const s = rule.survive.map((v, i) => (v ? i : '')).join('');
  return `B${b}/S${s}`;
}

export const CONWAY = parseRule('B3/S23');

/**
 * Advance one generation. Returns a new world plus the number of changed cells.
 * wrap = true makes the edges toroidal; otherwise cells beyond the edge are dead.
 */
export function step(world, rule = CONWAY, wrap = true, out = null) {
  const { w, h, cells } = world;
  const next = out && out.w === w && out.h === h ? out : createWorld(w, h);
  const nc = next.cells;
  const birth = rule.birth, survive = rule.survive;
  let changed = 0;
  for (let y = 0; y < h; y++) {
    let ym = y - 1, yp = y + 1;
    if (wrap) { if (ym < 0) ym = h - 1; if (yp >= h) yp = 0; }
    const rowM = ym >= 0 ? ym * w : -1;
    const row = y * w;
    const rowP = yp < h ? yp * w : -1;
    for (let x = 0; x < w; x++) {
      let xm = x - 1, xp = x + 1;
      if (wrap) { if (xm < 0) xm = w - 1; if (xp >= w) xp = 0; }
      const hasL = xm >= 0, hasR = xp < w;
      let n = 0;
      if (rowM >= 0) {
        if (hasL) n += cells[rowM + xm];
        n += cells[rowM + x];
        if (hasR) n += cells[rowM + xp];
      }
      if (hasL) n += cells[row + xm];
      if (hasR) n += cells[row + xp];
      if (rowP >= 0) {
        if (hasL) n += cells[rowP + xm];
        n += cells[rowP + x];
        if (hasR) n += cells[rowP + xp];
      }
      const alive = cells[row + x];
      const v = alive ? (survive[n] ? 1 : 0) : (birth[n] ? 1 : 0);
      nc[row + x] = v;
      if (v !== alive) changed++;
    }
  }
  return { world: next, changed };
}

/** Fill randomly with the given density (0..1). rng defaults to Math.random. */
export function randomize(world, density = 0.3, rng = Math.random) {
  const c = world.cells;
  for (let i = 0; i < c.length; i++) c[i] = rng() < density ? 1 : 0;
  return world;
}

/** Copy the overlapping region of src into a world of a new size (centred). */
export function resize(world, w, h) {
  const next = createWorld(w, h);
  const ox = Math.floor((w - world.w) / 2);
  const oy = Math.floor((h - world.h) / 2);
  for (let y = 0; y < world.h; y++) {
    for (let x = 0; x < world.w; x++) {
      if (world.cells[y * world.w + x]) set(next, x + ox, y + oy, 1);
    }
  }
  return next;
}

/**
 * Parse a pattern in RLE (with optional header) or plaintext (.cells / "O." / "*." art).
 * Returns { w, h, cells: [[x,y],...], rule: string|null, name: string|null }.
 */
export function parsePattern(text) {
  const lines = String(text).replace(/\r/g, '').split('\n');
  if (lines.some((l) => /^\s*x\s*=/.test(l))) return parseRle(lines);
  // Headerless RLE: only lowercase run tokens, and either a run marker ($ ! digits b) or a single line.
  // Plaintext like "O\nO\nO" (uppercase, no markers, several rows) must not be read as RLE.
  const body = lines.filter((l) => l.trim() && !l.startsWith('#') && !l.startsWith('!'));
  const joined = body.join('');
  const isRle = /^[\s0-9bo$!]+$/.test(joined) && (/[$!0-9b]/.test(joined) || body.length === 1);
  return isRle ? parseRle(lines) : parsePlain(lines);
}

function parseRle(lines) {
  let rule = null, name = null;
  const body = [];
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) continue;
    if (l.startsWith('#')) {
      if (/^#N/.test(l)) name = l.slice(2).trim() || null;
      continue;
    }
    if (/^x\s*=/.test(l)) {
      const m = l.match(/rule\s*=\s*([^,\s]+)/i);
      if (m) rule = m[1];
      continue;
    }
    body.push(l);
  }
  const src = body.join('');
  const cells = [];
  let x = 0, y = 0, num = '', maxX = 0;
  for (const ch of src) {
    if (ch >= '0' && ch <= '9') { num += ch; continue; }
    const n = num ? parseInt(num, 10) : 1;
    num = '';
    if (ch === 'b' || ch === '.') x += n;
    else if (ch === 'o' || ch === 'A' || ch === '*') {
      for (let i = 0; i < n; i++) cells.push([x + i, y]);
      x += n;
      if (x > maxX) maxX = x;
    } else if (ch === '$') { y += n; x = 0; }
    else if (ch === '!') break;
    else if (/\s/.test(ch)) continue;
    else if (/[a-z]/i.test(ch)) { // other multi-state letters: treat as alive
      for (let i = 0; i < n; i++) cells.push([x + i, y]);
      x += n;
      if (x > maxX) maxX = x;
    }
    if (x > maxX) maxX = x;
  }
  return normalize(cells, rule, name);
}

function parsePlain(lines) {
  let name = null;
  const cells = [];
  let y = 0;
  for (const raw of lines) {
    if (raw.startsWith('!')) {
      const m = raw.match(/^!Name:\s*(.*)/);
      if (m) name = m[1].trim();
      continue;
    }
    if (raw.startsWith('#')) continue;
    for (let x = 0; x < raw.length; x++) {
      const ch = raw[x];
      if (ch === 'O' || ch === 'o' || ch === '*' || ch === '#' || ch === 'X' || ch === 'x' || ch === '1') cells.push([x, y]);
    }
    y++;
  }
  // trim leading/trailing empty rows are handled by normalize
  return normalize(cells, null, name);
}

function normalize(cells, rule, name) {
  if (!cells.length) return { w: 0, h: 0, cells: [], rule, name };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of cells) {
    if (x < minX) minX = x; if (y < minY) minY = y;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y;
  }
  return {
    w: maxX - minX + 1,
    h: maxY - minY + 1,
    cells: cells.map(([x, y]) => [x - minX, y - minY]),
    rule,
    name,
  };
}

/** Stamp a parsed pattern into the world with its top-left at (ox, oy). */
export function stamp(world, pattern, ox, oy, wrap = true) {
  for (const [x, y] of pattern.cells) {
    let px = x + ox, py = y + oy;
    if (wrap) {
      px = ((px % world.w) + world.w) % world.w;
      py = ((py % world.h) + world.h) % world.h;
    }
    set(world, px, py, 1);
  }
  return world;
}

/** Encode the live cells of a world (cropped to their bounding box) as RLE. */
export function toRle(world, rule = 'B3/S23') {
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
  for (let y = 0; y < world.h; y++) {
    for (let x = 0; x < world.w; x++) {
      if (world.cells[y * world.w + x]) {
        if (x < minX) minX = x; if (y < minY) minY = y;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return `x = 0, y = 0, rule = ${rule}\n!`;
  const w = maxX - minX + 1, h = maxY - minY + 1;
  const rows = [];
  for (let y = minY; y <= maxY; y++) {
    let row = '';
    let run = 0, cur = null;
    const flush = () => {
      if (run > 0) row += (run > 1 ? run : '') + cur;
    };
    for (let x = minX; x <= maxX; x++) {
      const c = world.cells[y * world.w + x] ? 'o' : 'b';
      if (c === cur) run++;
      else { flush(); cur = c; run = 1; }
    }
    if (cur === 'o') flush(); // drop trailing dead cells
    rows.push(row);
  }
  // merge consecutive empty rows into $ counts
  let body = '';
  let pendingDollars = 0;
  rows.forEach((r, i) => {
    if (i > 0) pendingDollars++;
    if (r) {
      if (pendingDollars) body += (pendingDollars > 1 ? pendingDollars : '') + '$';
      pendingDollars = 0;
      body += r;
    }
  });
  body += '!';
  const wrapped = body.match(/.{1,70}/g).join('\n');
  return `x = ${w}, y = ${h}, rule = ${rule}\n${wrapped}`;
}

/** Cheap 32-bit hash of the cell state — used to detect still lifes / short cycles. */
export function hashWorld(world) {
  let h = 2166136261 >>> 0;
  const c = world.cells;
  for (let i = 0; i < c.length; i++) {
    if (c[i]) { h ^= i; h = Math.imul(h, 16777619) >>> 0; }
  }
  return h;
}

/** Rotate a parsed pattern 90° clockwise. */
export function rotatePattern(p) {
  return {
    ...p,
    w: p.h,
    h: p.w,
    cells: p.cells.map(([x, y]) => [p.h - 1 - y, x]),
  };
}
