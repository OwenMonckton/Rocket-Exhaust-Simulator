/**
 * The pressure equation of a step that does not have to follow sound, and how many sweeps it
 * takes to settle. Stage 3b of docs/superpowers/specs/2026-12-09-magpulse-pressure-solve-design.md:
 * a proving tool, run off the graphics card. Nothing in the app uses it.
 *
 * The method is Kwatra and others' (2009, "A method for avoiding the acoustic time step
 * restriction in compressible flow"). With the gas already carried along at its own speed, the
 * pressure at the end of the step answers
 *
 *   p - dt² gamma p0 div( grad(p) / rho ) = p0 - dt gamma p0 div(u)
 *
 * where p0, rho and u are the gas before the pressure acts. Here it is set up on the solver's
 * grid: x along the axis, r out from it, each cell a ring. The density at a face between two
 * cells is the mean of the two (my choice; the paper's too).
 */
export interface PressureProblem {
  nx: number;
  ny: number;
  cell: number;
  dt: number;
  gamma: number;
  /** Per cell, row by row from the axis outward. */
  density: Float64Array;
  pressure: Float64Array;
  ux: Float64Array;
  ur: Float64Array;
  /** 1 where the cell is solid: nothing crosses into it. */
  wall: Uint8Array;
  /** 1 where the cell keeps the pressure it has, as the grid's open edges do. */
  kept: Uint8Array;
}

/** One row a cell: diag p + west p(west) + east p(east) + south p(inward) + north p(outward) = rhs. */
export interface PressureEquation {
  nx: number;
  ny: number;
  diag: Float64Array;
  west: Float64Array;
  east: Float64Array;
  south: Float64Array;
  north: Float64Array;
  rhs: Float64Array;
  /** 1 where the cell is swept: not a wall and not kept. */
  swept: Uint8Array;
}

export function pressureEquation(g: PressureProblem): PressureEquation {
  const { nx, ny, cell, dt, gamma } = g;
  const n = nx * ny;
  const eq: PressureEquation = {
    nx, ny, diag: new Float64Array(n).fill(1), west: new Float64Array(n), east: new Float64Array(n),
    south: new Float64Array(n), north: new Float64Array(n), rhs: Float64Array.from(g.pressure), swept: new Uint8Array(n),
  };
  for (let j = 0; j < ny; j++) {
    const rIn = j * cell, rOut = rIn + cell, rMid = rIn + 0.5 * cell;
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (g.wall[k] || g.kept[k]) continue;
      eq.swept[k] = 1;
      const stiff = (dt * dt * gamma * g.pressure[k]) / (cell * cell);
      let spread = 0;
      // Each face: the neighbour, how much of the cell's rim the face is, which way is out.
      const face = (to: number, inGrid: boolean, rim: number, out: number, along: Float64Array, into: Float64Array) => {
        if (!inGrid || g.wall[to] || rim === 0) return;
        const w = (stiff * rim) / (0.5 * (g.density[k] + g.density[to]));
        into[k] = -w;
        eq.diag[k] += w;
        spread += out * rim * 0.5 * (along[k] + along[to]);
      };
      face(k - 1, i > 0, 1, -1, g.ux, eq.west);
      face(k + 1, i < nx - 1, 1, 1, g.ux, eq.east);
      face(k - nx, j > 0, rIn / rMid, -1, g.ur, eq.south);
      face(k + nx, j < ny - 1, rOut / rMid, 1, g.ur, eq.north);
      eq.rhs[k] = g.pressure[k] - (dt * gamma * g.pressure[k] * spread) / cell;
    }
  }
  return eq;
}

const at = (eq: PressureEquation, p: Float64Array, k: number): number =>
  (eq.west[k] ? eq.west[k] * p[k - 1] : 0) + (eq.east[k] ? eq.east[k] * p[k + 1] : 0) +
  (eq.south[k] ? eq.south[k] * p[k - eq.nx] : 0) + (eq.north[k] ? eq.north[k] * p[k + eq.nx] : 0);

/** One sweep, as the graphics card would do it: every other cell, then the rest, each over-relaxed by `omega`. */
export function sweep(eq: PressureEquation, p: Float64Array, omega: number): void {
  for (let colour = 0; colour < 2; colour++) {
    for (let j = 0; j < eq.ny; j++) {
      for (let i = (j + colour) % 2; i < eq.nx; i += 2) {
        const k = j * eq.nx + i;
        if (eq.swept[k]) p[k] += omega * ((eq.rhs[k] - at(eq, p, k)) / eq.diag[k] - p[k]);
      }
    }
  }
}

/** How far `p` is from answering the equation: the worst cell's miss over the largest right-hand side. */
export function residualOf(eq: PressureEquation, p: Float64Array): number {
  let miss = 0, scale = 0;
  for (let k = 0; k < p.length; k++) {
    if (!eq.swept[k]) continue;
    miss = Math.max(miss, Math.abs(eq.diag[k] * p[k] + at(eq, p, k) - eq.rhs[k]));
    scale = Math.max(scale, Math.abs(eq.rhs[k]));
  }
  return scale > 0 ? miss / scale : 0;
}

/**
 * The sweeps from `start` until every swept cell's pressure is within the share `within` of
 * `exact`, the equation's answer; Infinity if `most` sweeps do not do it. `start` is not changed.
 */
export function sweepsToSettle(eq: PressureEquation, start: Float64Array, exact: Float64Array, within: number, omega: number, most: number): number {
  const p = Float64Array.from(start);
  const settled = () => {
    for (let k = 0; k < p.length; k++) if (eq.swept[k] && Math.abs(p[k] - exact[k]) > within * Math.abs(exact[k])) return false;
    return true;
  };
  for (let sweeps = 0; sweeps <= most; sweeps++) {
    if (settled()) return sweeps;
    if (sweeps < most) sweep(eq, p, omega);
  }
  return Infinity;
}
