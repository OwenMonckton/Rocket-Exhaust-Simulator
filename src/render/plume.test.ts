import { describe, expect, it } from 'vitest';
import { CFL, SIM_NX, STEPS_PER_FRAME, leanFrom } from './fluidSim';
import { SIM_MAX_LENGTH, gridLength } from './plume';

describe('simulation grid length', () => {
  it('always covers what is needed, up to the cap', () => {
    for (let needed = 0; needed <= 40; needed += 0.137) {
      const length = gridLength(needed);
      expect(length).toBeGreaterThanOrEqual(Math.min(Math.max(4, needed), SIM_MAX_LENGTH) - 1e-9);
      expect(length).toBeLessThanOrEqual(SIM_MAX_LENGTH);
    }
  });

  it('never starts shorter than 4 exit radii', () => {
    expect(gridLength(0)).toBe(4);
    expect(gridLength(4)).toBe(4);
  });

  it('changes in steps, so a smooth zoom only resizes the grid now and then', () => {
    const sizes = new Set<number>();
    for (let n = 0; n <= 400; n++) sizes.add(gridLength(4 + n / 100));
    // Doubling the view takes 8 steps, not hundreds.
    expect(sizes.size).toBe(9);
  });

  it('is never more than one step (about 9%) longer than needed', () => {
    for (let needed = 4; needed <= SIM_MAX_LENGTH; needed += 0.137) {
      expect(gridLength(needed) / needed).toBeLessThan(2 ** (1 / 8) + 1e-9);
    }
  });
});

describe('which columns the lean shader takes', () => {
  it('starts three columns clear of the nozzle exit on a plain bell', () => {
    // 2 radii of grid upstream of the exit, cells of 0.1: the exit plane is at column 20.
    expect(leanFrom(0, 2, 0.1)).toBe(23);
  });

  it('starts three clear of the end of a wall or a spike that reaches downstream', () => {
    expect(leanFrom(3.14, 2, 0.1)).toBe(Math.ceil(51.4) + 3);
  });

  it('leaves every column it takes a stencil of open gas: two columns either side, all past what is solid', () => {
    for (const [reach, upstream, dx] of [[0, 2, 0.1], [3.14, 1.2, 0.073], [7.7, 0.6, 0.031], [0.02, 0, 0.5]]) {
      const first = leanFrom(reach, upstream, dx);
      // Centre of the farthest-upstream cell a lean column reads, in radii from the exit plane.
      const read = (first - 2 + 0.5) * dx - upstream;
      expect(read, `${reach} ${upstream} ${dx}`).toBeGreaterThan(reach);
    }
  });

  it('takes no columns when what is solid runs off the end of the grid, and never a negative one', () => {
    expect(leanFrom(1000, 2, 0.1)).toBe(SIM_NX);
    expect(leanFrom(-5, 0, 0.1)).toBe(3);
  });
});

describe('how much time a frame of the plume solver covers', () => {
  it('is what it was at 48 steps of 0.3 of the largest stable step, in fewer, longer steps', () => {
    expect(STEPS_PER_FRAME * CFL).toBeCloseTo(48 * 0.3, 9);
    expect(STEPS_PER_FRAME).toBeLessThan(48);
  });

  it('keeps each step under half the largest a cell could take, where the method is sure to hold', () => {
    expect(CFL).toBeLessThan(0.5);
  });
});
