import { describe, expect, it } from 'vitest';
import { getPreset } from '../physics/presets';
import { simulate } from '../physics/engine';
import { engineProfile } from './geometry';
import { SIM_NX, SIM_NY } from './fluidSim';
import { NO_WALL } from './fieldWall';
import { WALL_RUN_TIME, WALL_VIEW, wallGlowScale, wallOutline, wallPulse, wallReadingPush } from './wallInputs';
import { WHITE_AT_K } from './blast.frag';
import type { EngineConfig } from '../physics/types';

const space = { altitudeKm: 1000, throttle: 1, world: 'earth' } as Parameters<typeof simulate>[1];
const pulseOf = (cfg: EngineConfig) => wallPulse(cfg, simulate(cfg, space), engineProfile(cfg).magPulse);

describe('the pulse the blast solver runs for a magnetic pulse engine', () => {
  const stock = getPreset('mini-mag-orion')!.config;

  it('is the one measured at gate 1: Mini-Mag Orion’s wall at 0.8435 of its nozzle, 74 rows open at the pellet', () => {
    const p = pulseOf(stock)!;
    expect(p.shrink).toBeCloseTo(0.8435, 3);
    expect(p.rows[p.grid.focusCol]).toBe(74);
    expect(WALL_VIEW).toEqual({ across: 3, up: 1.5 });
    expect(WALL_RUN_TIME).toBe(5);
  });

  it('hands the solver one number of the pellet’s material a cell, no plate, and the wall', () => {
    const p = pulseOf(stock)!;
    expect(p.cells.scalar.length).toBe(SIM_NX * SIM_NY);
    expect(p.cells.state.length).toBe(4 * SIM_NX * SIM_NY);
    expect(p.setup.plateCells).toBe(0);
    expect(p.setup.plateThickness).toBe(0);
    expect(p.setup.wall).toBe(p.rows);
    expect(p.setup.maxSpeed).toBe(p.cells.maxSpeed);
    let own = 0;
    for (const v of p.cells.scalar) own += v;
    expect(own).toBeGreaterThan(0);
  });

  it('is nothing when the field is broken: there is no wall to run', () => {
    expect(pulseOf({ ...stock, coilCurrentMA: 1 })).toBeNull();
  });

  it('is nothing for an engine that is not a magnetic pulse engine', () => {
    const merlin = getPreset('merlin-1d')!.config;
    expect(wallPulse(merlin, simulate(merlin, space), engineProfile(merlin).magPulse)).toBeNull();
  });
});

describe('the wall’s line for the picture', () => {
  it('starts on the centreline at the shut front and steps along the open rows, in nozzle radii from the ship’s end', () => {
    const rows = Float32Array.from([0, 0, 2, 3, NO_WALL]);
    expect(wallOutline(rows, 10, 0.1, 0.15)).toEqual([
      { x: 0.05, r: 0 }, { x: 0.05, r: 0.2 }, { x: 0.15, r: 0.2 }, { x: 0.15, r: 0.3 }, { x: 0.25, r: 0.3 },
    ]);
  });

  it('is empty with no wall', () => {
    expect(wallOutline(Float32Array.from([NO_WALL, NO_WALL]), 10, 0.1, 0)).toEqual([]);
  });

  it('leaves out columns the wall does not reach into the grid at', () => {
    // Twelve open rows in a grid of ten: the wall is off the top of the grid there.
    const rows = Float32Array.from([0, 12, 3, NO_WALL]);
    expect(wallOutline(rows, 10, 0.1, 0)).toEqual([{ x: 0.2, r: 0.3 }, { x: 0.3, r: 0.3 }]);
  });
});

describe('the push from a reading of the grid’s running totals', () => {
  // Four numbers a cell as they come back; the total is the second.
  const raw = (totals: number[]) => Float32Array.from(totals.flatMap((t) => [0, t, 0, 0]));

  it('is the wall’s push on those totals', () => {
    const rows = Float32Array.from([0, 2, 2]);
    const totals = new Array(3 * 4).fill(1);
    expect(wallReadingPush(raw(totals), rows, 3, 4, 0.1)).toBeCloseTo(Math.PI * 0.2 * 0.2, 6);
  });

  it('is not a number when any cell was marked as put back, so no figures are shown from it', () => {
    const rows = Float32Array.from([0, 2, 2]);
    const totals = new Array(3 * 4).fill(1);
    totals[7] = -1e30;
    expect(wallReadingPush(raw(totals), rows, 3, 4, 0.1)).toBeNaN();
  });
});

describe('how the gas is coloured', () => {
  it('is white hot at the heat the pellet’s ball starts with, whatever that is in kelvin', () => {
    // The ball holds all the energy: half a unit of speed squared for each unit of mass, so its
    // pressure over density is (gamma - 1) / 2. The scale turns that into the shader's white heat.
    const gamma = 5 / 3;
    expect(wallGlowScale(gamma) * ((gamma - 1) / 2)).toBeCloseTo(WHITE_AT_K, 6);
  });
});
