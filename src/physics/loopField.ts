// The magnetic field of circular loops of current, exactly, as a flux function.
//
// With everything the same all the way round an axis, a field that does not go round the axis is
// given by one number at each place: psi(x, r), the magnetic flux through the circle of radius r
// at x, over 2 pi. The field is its slope, B_x = (1/r) dpsi/dr and B_r = -(1/r) dpsi/dx, and the
// lines of equal psi are the field lines. For one loop it is a standard result in the complete
// elliptic integrals (Jackson, Classical Electrodynamics, section 5.5; Smythe, section 7.10).

/** The magnetic constant, T m/A. */
export const MU0 = 4e-7 * Math.PI;

/** The complete elliptic integrals of the first and second kind, for parameter m = k², 0 <= m < 1, by the arithmetic-geometric mean. */
export function ellipticKE(m: number): { K: number; E: number } {
  const mm = Math.min(Math.max(0, m), 1 - 1e-15);
  let a = 1;
  let b = Math.sqrt(1 - mm);
  let c = Math.sqrt(mm);
  // E = K (1 - sum of 2^(n-1) c_n²), c_0² = m.
  let sum = 0.5 * c * c;
  let pow = 0.5;
  for (let n = 0; n < 40 && Math.abs(c) > 1e-17; n++) {
    const an = (a + b) / 2;
    c = (a - b) / 2;
    b = Math.sqrt(a * b);
    a = an;
    pow *= 2;
    sum += pow * c * c;
  }
  const K = Math.PI / (2 * a);
  return { K, E: K * (1 - sum) };
}

/** A loop of current round the axis: where it stands, its radius (m), and its current (A). */
export interface Loop { x: number; r: number; currentA: number }

/** The flux function of one loop at (x, r), T m²: r times the vector potential. Zero on the axis. */
export function loopFlux(loop: Loop, x: number, r: number): number {
  if (!(r > 0) || !(loop.r > 0) || loop.currentA === 0) return 0;
  const dx = x - loop.x;
  // Just short of 1 at the loop itself, where the true value has no limit: a wire has a thickness.
  const k2 = Math.min((4 * loop.r * r) / ((loop.r + r) ** 2 + dx * dx), 1 - 1e-12);
  const k = Math.sqrt(k2);
  const { K, E } = ellipticKE(k2);
  return ((MU0 * loop.currentA) / (Math.PI * k)) * Math.sqrt(loop.r * r) * ((1 - k2 / 2) * K - E);
}

/** The flux function of several loops together. */
export function loopsFlux(loops: Loop[], x: number, r: number): number {
  let psi = 0;
  for (const loop of loops) psi += loopFlux(loop, x, r);
  return psi;
}

/** The field of several loops at (x, r), tesla: along the axis and away from it. */
export function loopsField(loops: Loop[], x: number, r: number): { bx: number; br: number } {
  const size = Math.max(0, ...loops.map((l) => l.r));
  const h = 1e-4 * size;
  if (!(h > 0)) return { bx: 0, br: 0 };
  if (r < h) {
    // On the axis, the closed form: mu0 I a² / (2 (a² + x²)^1.5), and nothing sideways.
    let bx = 0;
    for (const l of loops) bx += (MU0 * l.currentA * l.r * l.r) / (2 * (l.r * l.r + (x - l.x) ** 2) ** 1.5);
    return { bx, br: 0 };
  }
  const bx = (loopsFlux(loops, x, r + h) - loopsFlux(loops, x, r - h)) / (2 * h * r);
  const br = -(loopsFlux(loops, x + h, r) - loopsFlux(loops, x - h, r)) / (2 * h * r);
  return { bx, br };
}

/**
 * The flux function at the surface of loop `index`'s wire, taken at its inner edge (its radius
 * less the wire's): its own flux there and the other loops'. A thin loop's flux at its own centre
 * line has no finite value, so a wire radius is needed to say what flux the loop holds.
 */
export function fluxAtWire(loops: Loop[], index: number, wireRadiusM: number): number {
  const loop = loops[index];
  if (!loop) return 0;
  return loopsFlux(loops, loop.x, Math.max(loop.r - wireRadiusM, 0));
}
