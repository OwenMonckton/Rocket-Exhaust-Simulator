import { afterEach, describe, expect, it } from 'vitest';
import { simulate } from '../physics/engine';
import { getPreset } from '../physics/presets';
import { plasmaStart } from '../physics/pulsePlasma';
import { SIM_NX, SIM_NY } from './fluidSim';
import { engineProfile } from './geometry';
import { plasmaGrid } from './plasmaInputs';
import { PLASMA_FORWARD, PLASMA_NX, PLASMA_NY, PLASMA_REACH, setPlasmaReach } from './plasmaSize';

const cfg = getPreset('mini-mag-orion')!.config;
const mini = plasmaStart(cfg, simulate(cfg, { altitudeKm: 1000, throttle: 1 }), engineProfile(cfg).magPulse)!;

afterEach(() => setPlasmaReach(1));

describe("the plasma grid's reach", () => {
  it("is the plume grid's unless asked", () => {
    expect([PLASMA_NX, PLASMA_NY, PLASMA_REACH]).toEqual([SIM_NX, SIM_NY, 1]);
  });

  it('widens the grid round the same cell', () => {
    const before = plasmaGrid(3, 1.5, mini);
    setPlasmaReach(2);
    const after = plasmaGrid(3, 1.5, mini);
    expect([PLASMA_NX, PLASMA_NY]).toEqual([2 * SIM_NX, 2 * SIM_NY]);
    expect(after.cell).toBeCloseTo(before.cell, 12);
    expect(after.span).toBeCloseTo(2 * before.span, 12);
    // The ship's end and the pellet stay where they were, in nozzle radii.
    const pellet = (g: typeof before) => (g.focusCol + 0.5) * g.cell - g.upstream;
    expect(Math.abs(pellet(after) - pellet(before))).toBeLessThanOrEqual(before.cell);
    expect(Math.abs(after.shipRows - before.shipRows)).toBe(0);
  });

  it('gives the grid more of its length forward of the ship when asked, and a sixteenth when not', () => {
    expect(PLASMA_FORWARD).toBe(1 / 16);
    const before = plasmaGrid(3, 1.5, mini);
    setPlasmaReach(2, 3 / 8);
    const after = plasmaGrid(3, 1.5, mini);
    expect(after.cell).toBeCloseTo(before.cell, 12);
    expect(after.upstream).toBeCloseTo((3 / 8) * 2 * before.span, 12);
    expect(after.shipCols).toBe((3 / 8) * 2 * SIM_NX);
    // The pellet is still where it was, measured from the ship's end.
    const pellet = (g: typeof before) => (g.focusCol + 0.5) * g.cell - g.upstream;
    expect(Math.abs(pellet(after) - pellet(before))).toBeLessThanOrEqual(before.cell);
    setPlasmaReach(2);
    expect(PLASMA_FORWARD).toBe(1 / 16);
  });

  it("refuses a forward share that does not put the ship's end on a cell's edge", () => {
    expect(() => setPlasmaReach(2, 0.4)).toThrow();
    expect(() => setPlasmaReach(2, 1)).toThrow();
    expect([PLASMA_REACH, PLASMA_FORWARD]).toEqual([1, 1 / 16]);
  });

  it('refuses a reach that does not give whole cells', () => {
    expect(() => setPlasmaReach(1.3)).toThrow();
    expect(() => setPlasmaReach(0.5)).toThrow();
    expect(PLASMA_REACH).toBe(1);
  });
});
