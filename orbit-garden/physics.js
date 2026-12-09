// Orbit Garden — pure N-body physics (no DOM). Units: world pixels, G = 1.
export const G = 1;
export const DEFAULT_SOFTENING = 2;

let nextId = 1;

export function radiusFor(m) {
  return Math.max(2.5, 0.85 * Math.cbrt(m));
}

export function createBody({ x = 0, y = 0, vx = 0, vy = 0, m = 100, color = null } = {}) {
  return { id: nextId++, x, y, vx, vy, ax: 0, ay: 0, m, r: radiusFor(m), color, trail: [] };
}

export function computeAccelerations(bodies, eps = DEFAULT_SOFTENING) {
  const n = bodies.length;
  const e2 = eps * eps;
  for (let i = 0; i < n; i++) { bodies[i].ax = 0; bodies[i].ay = 0; }
  for (let i = 0; i < n; i++) {
    const a = bodies[i];
    for (let j = i + 1; j < n; j++) {
      const b = bodies[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy + e2;
      const inv = G / (d2 * Math.sqrt(d2));
      a.ax += dx * inv * b.m; a.ay += dy * inv * b.m;
      b.ax -= dx * inv * a.m; b.ay -= dy * inv * a.m;
    }
  }
}

/** Merge overlapping bodies, conserving mass and momentum. Returns number of merges. */
export function mergeCollisions(bodies) {
  let merges = 0;
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const lim = (a.r + b.r) * 0.75;
      if (dx * dx + dy * dy < lim * lim) {
        const big = a.m >= b.m ? a : b;
        const m = a.m + b.m;
        const merged = {
          ...big,
          x: (a.x * a.m + b.x * b.m) / m,
          y: (a.y * a.m + b.y * b.m) / m,
          vx: (a.vx * a.m + b.vx * b.m) / m,
          vy: (a.vy * a.m + b.vy * b.m) / m,
          m, r: radiusFor(m),
          flash: 1,
        };
        bodies[i] = merged;
        bodies.splice(j, 1);
        merges++;
        j = i; // re-check merged body against all others
      }
    }
  }
  return merges;
}

/** One velocity-Verlet step. Assumes ax/ay are current (call computeAccelerations once first). */
export function step(bodies, dt, { eps = DEFAULT_SOFTENING, merge = true } = {}) {
  const h = dt / 2;
  for (const b of bodies) {
    b.vx += b.ax * h; b.vy += b.ay * h;
    b.x += b.vx * dt; b.y += b.vy * dt;
  }
  computeAccelerations(bodies, eps);
  for (const b of bodies) { b.vx += b.ax * h; b.vy += b.ay * h; }
  let merges = 0;
  if (merge) {
    merges = mergeCollisions(bodies);
    if (merges) computeAccelerations(bodies, eps);
  }
  return merges;
}

export function totalEnergy(bodies, eps = DEFAULT_SOFTENING) {
  let k = 0, u = 0;
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    k += 0.5 * a.m * (a.vx * a.vx + a.vy * a.vy);
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j];
      const d = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2 + eps * eps);
      u -= G * a.m * b.m / d;
    }
  }
  return k + u;
}

export function momentum(bodies) {
  let px = 0, py = 0;
  for (const b of bodies) { px += b.m * b.vx; py += b.m * b.vy; }
  return { px, py };
}

export function centerOfMass(bodies) {
  let m = 0, x = 0, y = 0, vx = 0, vy = 0;
  for (const b of bodies) { m += b.m; x += b.x * b.m; y += b.y * b.m; vx += b.vx * b.m; vy += b.vy * b.m; }
  if (!m) return { x: 0, y: 0, vx: 0, vy: 0, m: 0 };
  return { x: x / m, y: y / m, vx: vx / m, vy: vy / m, m };
}

/** Shift the whole system so its centre of mass sits at rest at the origin. */
export function recenter(bodies) {
  const c = centerOfMass(bodies);
  for (const b of bodies) {
    b.x -= c.x; b.y -= c.y; b.vx -= c.vx; b.vy -= c.vy;
    for (const p of b.trail) { p[0] -= c.x; p[1] -= c.y; }
  }
}

/** Speed for a circular orbit at distance r around mass M (accounts for softening). */
export function circularSpeed(M, r, eps = DEFAULT_SOFTENING) {
  return Math.sqrt(G * M * r * r / Math.pow(r * r + eps * eps, 1.5));
}

/** Create a body on a circular orbit around `parent`. dir = 1 counter-clockwise (screen), -1 clockwise. */
export function orbiter(parent, r, angle, m, color, dir = 1, eps = DEFAULT_SOFTENING) {
  const v = circularSpeed(parent.m + m, r, eps);
  const c = Math.cos(angle), s = Math.sin(angle);
  return createBody({
    x: parent.x + r * c, y: parent.y + r * s,
    vx: parent.vx - s * v * dir, vy: parent.vy + c * v * dir,
    m, color,
  });
}

export function heaviest(bodies) {
  let best = null;
  for (const b of bodies) if (!best || b.m > best.m) best = b;
  return best;
}

/** Predict the path of `candidate` among `bodies` without mutating them. */
export function predictPath(bodies, candidate, steps, dt, eps = DEFAULT_SOFTENING, every = 3) {
  const sim = bodies.map(b => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, m: b.m, r: b.r, ax: 0, ay: 0 }));
  const c = { x: candidate.x, y: candidate.y, vx: candidate.vx, vy: candidate.vy, m: candidate.m, r: radiusFor(candidate.m), ax: 0, ay: 0 };
  sim.push(c);
  computeAccelerations(sim, eps);
  const pts = [[c.x, c.y]];
  let hit = false;
  for (let s = 0; s < steps; s++) {
    step(sim, dt, { eps, merge: false });
    if (s % every === 0) pts.push([c.x, c.y]);
    for (let i = 0; i < sim.length - 1; i++) {
      const b = sim[i];
      const lim = (b.r + c.r) * 0.75;
      if ((b.x - c.x) ** 2 + (b.y - c.y) ** 2 < lim * lim) { hit = true; break; }
    }
    if (hit) { pts.push([c.x, c.y]); break; }
  }
  return { points: pts, hit };
}

// ---------- Presets ----------
export const PRESETS = {
  solar: 'Solar system',
  binary: 'Binary stars',
  eight: 'Figure-eight',
  disk: 'Dust disk',
  empty: 'Lone star',
};

export function makePreset(name, palette, rand = Math.random) {
  const col = i => palette[i % palette.length];
  const bodies = [];
  if (name === 'binary') {
    const m = 10000, d = 160;
    const v = m * Math.sqrt(G / (d * 2 * m));
    bodies.push(createBody({ x: -d / 2, y: 0, vx: 0, vy: -v, m, color: 'star' }));
    bodies.push(createBody({ x: d / 2, y: 0, vx: 0, vy: v, m, color: 'star2' }));
    const com = { x: 0, y: 0, vx: 0, vy: 0, m: 2 * m };
    bodies.push(orbiter(com, 300, 0.4, 60, col(0)));
    bodies.push(orbiter(com, 360, 2.8, 120, col(2)));
  } else if (name === 'eight') {
    const L = 150, M = 4000, vs = Math.sqrt(G * M / L);
    const p = [0.97000436, -0.24308753], v3 = [-0.93240737, -0.86473146];
    bodies.push(createBody({ x: p[0] * L, y: p[1] * L, vx: -v3[0] / 2 * vs, vy: -v3[1] / 2 * vs, m: M, color: col(0) }));
    bodies.push(createBody({ x: -p[0] * L, y: -p[1] * L, vx: -v3[0] / 2 * vs, vy: -v3[1] / 2 * vs, m: M, color: col(1) }));
    bodies.push(createBody({ x: 0, y: 0, vx: v3[0] * vs, vy: v3[1] * vs, m: M, color: col(3) }));
  } else if (name === 'disk') {
    const sun = createBody({ m: 20000, color: 'star' });
    bodies.push(sun);
    for (let i = 0; i < 36; i++) {
      const r = 70 + rand() * 260;
      const b = orbiter(sun, r, rand() * Math.PI * 2, 8 + rand() * 30, col(i));
      b.vx *= 0.92 + rand() * 0.16; b.vy *= 0.92 + rand() * 0.16;
      bodies.push(b);
    }
  } else if (name === 'empty') {
    bodies.push(createBody({ m: 20000, color: 'star' }));
  } else {
    const sun = createBody({ m: 20000, color: 'star' });
    bodies.push(sun);
    // Spacing tuned so neighbours stay well outside each other's Hill spheres.
    bodies.push(orbiter(sun, 75, 0.5, 15, col(4)));
    bodies.push(orbiter(sun, 135, 2.2, 80, col(0)));
    const giant = orbiter(sun, 240, 3.9, 400, col(1));
    bodies.push(giant);
    bodies.push(orbiter(giant, 18, 0, 5, col(5)));
    bodies.push(orbiter(sun, 390, 5.6, 60, col(2)));
  }
  recenter(bodies);
  return bodies;
}
