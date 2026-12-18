// A simple greedy lookahead bot used by the tests to check that runs are survivable and balanced.
import { COLS, T, getCell, move, tick, clearEvents } from '../logic.js';

const VALUE = { [T.EMPTY]: 0.2, [T.DIRT]: 0, [T.ROCK]: -3, [T.GEM]: 6, [T.FUEL]: 14, [T.LAVA]: -30, [T.BED]: -12 };

export function chooseCol(s, look = 5) {
  let best = s.col, bestV = -Infinity;
  for (let c = 0; c < COLS; c++) {
    // cost of reaching column c along the current row
    let v = 0, ok = true;
    const step = c > s.col ? 1 : -1;
    for (let x = s.col + step; c !== s.col && x !== c + step; x += step) {
      const t = getCell(s, s.depth, x);
      if (t === T.BED) { ok = false; break; }
      v += VALUE[t];
    }
    if (!ok) continue;
    for (let r = 1; r <= look; r++) v += VALUE[getCell(s, s.depth + r, c)] / r;
    v -= Math.abs(c - s.col) * 0.3;
    if (v > bestV) { bestV = v; best = c; }
  }
  return best;
}

export function playBot(s, maxTicks = 20000, skill = 1, rng = Math.random) {
  for (let i = 0; i < maxTicks && s.alive; i++) {
    if (rng() < skill) {
      const target = chooseCol(s);
      let guard = 0;
      while (s.col !== target && guard++ < COLS) if (!move(s, target > s.col ? 1 : -1)) break;
    }
    tick(s, false);
    clearEvents(s);
  }
  return s;
}
