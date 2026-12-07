// A charge's blast laid out on the gas solver's grid, checked against the totals it must carry.
import { describe, expect, it } from 'vitest';
import { blastStart } from '../physics/blast';
import { altitudeRange, rangesFor, sanitize, simulate } from '../physics/engine';
import { getPreset } from '../physics/presets';
import { CONE_HALF, KT_J, SIGMA } from '../physics/pulse';
import type { WorldId } from '../physics/types';
import { blastCells, blastGrid, blastUnits, platePush, type BlastCells, type BlastGrid } from './blastInputs';
import { SIM_NX, SIM_NY } from './fluidSim';

const ten = getPreset('orion-10m')!.config;
const inSpace = simulate(ten, { altitudeKm: 1000, throttle: 1 });
const onGround = simulate(ten, { altitudeKm: 0, throttle: 1 });

const s = blastStart(ten, inSpace.pulse!, 0);
const u = blastUnits(s);
const g = blastGrid(8, 3, s.standoffM / s.plateRadiusM);
const c = blastCells(s, u, g);

/** Volume of the ring a cell in row `j` stands for. */
const ring = (grid: BlastGrid, j: number) => 2 * Math.PI * (j + 0.5) * grid.cell * grid.cell ** 2;
/** Component `k` of the state, summed over the grid by volume. */
function total(k: number, cells: BlastCells = c, grid: BlastGrid = g): number {
  let sum = 0;
  for (let j = 0; j < SIM_NY; j++) for (let i = 0; i < SIM_NX; i++) sum += cells.state[(j * SIM_NX + i) * 4 + k] * ring(grid, j);
  return sum;
}
function totalScalar(cells: BlastCells = c, grid: BlastGrid = g): number {
  let sum = 0;
  for (let j = 0; j < SIM_NY; j++) for (let i = 0; i < SIM_NX; i++) sum += cells.scalar[j * SIM_NX + i] * ring(grid, j);
  return sum;
}
function volumeOf(grid: BlastGrid): number {
  let sum = 0;
  for (let j = 0; j < SIM_NY; j++) sum += SIM_NX * ring(grid, j);
  return sum;
}
const gridVolume = volumeOf(g);

describe('a blast on the grid', () => {
  it('measures in plate radii, debris speeds and charge masses', () => {
    expect(u.lengthM).toBe(5); expect(u.speed).toBeCloseTo(2e5, 6); expect(u.impulseNs).toBeCloseTo(141 * 2e5, 3);
    expect(u.pressure).toBeCloseTo((141 / 125) * 4e10, -3);
  });

  it('holds the plate, a strip behind it and the charge with room, whatever the view', () => {
    for (const [across, up, standoff] of [[8, 3, 4.64], [1, 0.5, 4.64], [40, 20, 4.64], [3, 1, 75], [200, 90, 2.5]]) {
      const g = blastGrid(across, up, standoff);
      expect(g.upstream).toBeGreaterThanOrEqual(1);
      expect(g.span - g.upstream).toBeGreaterThanOrEqual(standoff + Math.max(1, 0.25 * standoff));
      expect(SIM_NY * g.cell).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('regrids in steps, not on every frame of a zoom', () => {
    const spans = new Set<number>();
    for (let across = 6; across <= 12 + 1e-9; across += 0.01) spans.add(blastGrid(across, 3, 4.64).span);
    expect(spans.size).toBeGreaterThan(1);
    expect(spans.size).toBeLessThan(12);
  });

  it("starts with the charge's mass, the slug's momentum toward the plate and a quarter of the yield", () => {
    const background = c.ambient.density * gridVolume;
    const within = (got: number, want: number, share: number) => expect(Math.abs(got / want - 1)).toBeLessThan(share);
    within(total(0) - background, 1, 0.02);
    within(totalScalar(), 1, 0.02);
    within(total(1), -SIGMA * (1 + Math.cos(CONE_HALF)) / 2, 0.02);   // axial momentum, toward the plate: the rest's cancels
    within(total(3) * u.massKg * u.speed ** 2, 0.25 * KT_J, 0.03);
  });

  it('heats only air in sight of the charge, and adds up to half the yield at sea level', () => {
    const sg = blastStart(ten, onGround.pulse!, onGround.pa);
    const ug = blastUnits(sg);
    const gg = blastGrid(8, 3, sg.standoffM / sg.plateRadiusM);
    const cg = blastCells(sg, ug, gg);
    const ambientEnergy = cg.ambient.pressure / (sg.gamma - 1);
    const above = (total(3, cg, gg) - ambientEnergy * volumeOf(gg)) * ug.massKg * ug.speed ** 2;
    expect(Math.abs(above / (0.5 * KT_J) - 1)).toBeLessThan(0.03);

    // A centreline cell half a radius behind the face sees the charge only through the plate.
    const i = Math.floor((gg.upstream - 0.5) / gg.cell);
    expect((i + 0.5) * gg.cell - gg.upstream).toBeLessThan(-gg.plateThickness);
    expect(cg.state[i * 4 + 3]).toBeCloseTo(ambientEnergy, 6);

    // With a fireball that reaches past the plate, the air behind the plate stays cold and the air beside the charge is heated.
    const wide = { ...sg, fireballRadiusM: 100 * sg.plateRadiusM };
    const cw = blastCells(wide, ug, gg);
    expect(cw.state[i * 4 + 3]).toBeCloseTo(ambientEnergy, 6);
    const beside = (j: number) => cw.state[(j * SIM_NX + i) * 4 + 3];
    const rimRow = Math.floor(3 / gg.cell);   // three radii out, well past the rim and in clear sight
    expect(beside(rimRow)).toBeGreaterThan(ambientEnergy * 10);

    // With no plate at all, nothing is shadowed.
    const bare = blastCells(wide, ug, { ...gg, plateCells: 0 });
    expect(bare.state[i * 4 + 3]).toBeGreaterThan(ambientEnergy * 10);
  });

  /** Energy above the ambient gas in the grid, J, over what the charge leaves in motion and heat. */
  function energyShare(st: ReturnType<typeof blastStart>, cells: BlastCells, grid: BlastGrid): number {
    const un = blastUnits(st);
    const above = (total(3, cells, grid) - (cells.ambient.pressure / (st.gamma - 1)) * volumeOf(grid)) * un.massKg * un.speed ** 2;
    return above / (st.kineticJ + st.xrayHeatJ);
  }
  /** Whether the ball the X-rays heat lies wholly inside the grid and clear of the plate. */
  function ballInside(st: ReturnType<typeof blastStart>, grid: BlastGrid): boolean {
    const radius = Math.max(st.fireballRadiusM / st.plateRadiusM, 6 * grid.cell, 0.08 * grid.standoff);
    return grid.standoff - radius > 0 && grid.standoff + radius <= grid.span - grid.upstream && radius <= SIM_NY * grid.cell;
  }

  it('brings all the heat of a fireball smaller than a few cells', () => {
    for (const world of ['venus', 'earth'] as WorldId[]) {
      const cfg = sanitize({ ...ten, pulseYieldKt: 0.01 });
      const r = simulate(cfg, { altitudeKm: 0, throttle: 1, world });
      const st = blastStart(cfg, r.pulse!, r.pa);
      const grid = blastGrid(8, 3, st.standoffM / st.plateRadiusM);
      expect(st.fireballRadiusM / st.plateRadiusM, world).toBeLessThan(0.08 * grid.standoff);
      expect(ballInside(st, grid), world).toBe(true);
      expect(Math.abs(energyShare(st, blastCells(st, blastUnits(st), grid), grid) - 1), world).toBeLessThan(0.03);
    }
  });

  it('is finite everywhere at both ends of every pulse slider on every world', () => {
    const R = rangesFor('pulse');
    const ends = (k: 'pulseYieldKt' | 'pulseMassKg' | 'pulseStandoffM' | 'exitDia') => [R[k].min, R[k].max];
    let inside = 0;
    for (const world of ['earth', 'venus', 'mars', 'titan'] as WorldId[]) {
      for (const altitudeKm of [0, altitudeRange(world).max]) {
        for (const pulseYieldKt of ends('pulseYieldKt'))
          for (const pulseMassKg of ends('pulseMassKg'))
            for (const pulseStandoffM of ends('pulseStandoffM'))
              for (const exitDia of ends('exitDia')) {
                const cfg = sanitize({ ...ten, pulseYieldKt, pulseMassKg, pulseStandoffM, exitDia });
                const r = simulate(cfg, { altitudeKm, throttle: 1, world });
                const st = blastStart(cfg, r.pulse!, r.pa);
                const un = blastUnits(st);
                const grid = blastGrid(8, 3, st.standoffM / st.plateRadiusM);
                const cells = blastCells(st, un, grid);
                const why = `${world} ${altitudeKm} km ${pulseYieldKt} kt ${pulseMassKg} kg ${pulseStandoffM} m ${exitDia} m`;
                if (ballInside(st, grid)) {
                  inside++;
                  expect(Math.abs(energyShare(st, cells, grid) - 1), why).toBeLessThan(0.03);
                }
                let bad = '';
                for (let n = 0; n < SIM_NX * SIM_NY && !bad; n++) {
                  const [rho, mu, mv, e] = cells.state.subarray(n * 4, n * 4 + 4);
                  if (![rho, mu, mv, e, cells.scalar[n]].every(Number.isFinite)) bad = `not finite at ${n}`;
                  else if (!(rho > 0)) bad = `density ${rho} at ${n}`;
                  else if (Math.hypot(mu, mv) / rho > 1.5 + 1e-4) bad = `speed ${Math.hypot(mu, mv) / rho} at ${n}`;
                }
                expect(bad, why).toBe('');
                expect(Number.isFinite(cells.maxSpeed), why).toBe(true);
                expect(cells.maxSpeed, why).toBeGreaterThan(0);
              }
      }
    }
    expect(inside).toBeGreaterThan(0);
  });

  it('turns a steady pressure on the face into force times time', () => {
    const face = new Float32Array(SIM_NY).fill(1), back = new Float32Array(SIM_NY);
    expect(platePush(face, back, g, u)).toBeCloseTo(Math.PI * u.impulseNs, -3);
    expect(platePush(face, face, g, u)).toBe(0);
    expect(platePush(face, back, { ...g, plateCells: 0 }, u)).toBe(0);
  });
});
