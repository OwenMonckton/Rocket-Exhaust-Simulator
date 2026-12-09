import { describe, expect, it } from 'vitest';
import { simulate } from '../physics/engine';
import { MU0, fluxAtWire, loopsFlux, type Loop } from '../physics/loopField';
import { getPreset } from '../physics/presets';
import { plasmaStart, type PlasmaStart } from '../physics/pulsePlasma';
import { SIM_NX, SIM_NY } from './fluidSim';
import { engineProfile } from './geometry';
import {
  ALFVEN_CAP, BALL_MIN_CELLS, currentAt, fastSpeed, plasmaCells, plasmaGrid, plasmaUnits, relaxOnce, relaxStencil,
} from './plasmaInputs';

const space = { altitudeKm: 1000, throttle: 1 };
function startOf(id: string, over: Record<string, number> = {}): PlasmaStart {
  const cfg = { ...getPreset(id)!.config, ...over };
  return plasmaStart(cfg, simulate(cfg, space), engineProfile(cfg).magPulse)!;
}
const mini = startOf('mini-mag-orion');

describe('the units a pulse is worked in', () => {
  it('are the nozzle’s radius, the pulse’s mass, and the speed its energy would give it', () => {
    const u = plasmaUnits(mini);
    expect(u.lengthM).toBe(5);
    expect(u.massKg).toBe(11.2);
    expect(u.speed).toBeCloseTo(Math.sqrt((2 * mini.energyJ) / mini.massKg), 6);
    expect(u.timeS).toBeCloseTo(u.lengthM / u.speed, 15);
    expect(u.density).toBeCloseTo(11.2 / 125, 12);
    expect(u.pressure).toBeCloseTo(u.density * u.speed ** 2, 3);
    expect(u.impulseNs).toBeCloseTo(u.massKg * u.speed, 6);
    expect(u.fieldT).toBeCloseTo(Math.sqrt(MU0 * u.density) * u.speed, 9);
    expect(u.fluxWb).toBeCloseTo(u.fieldT * 25, 9);
    expect(u.currentA).toBeCloseTo((u.fieldT * 5) / MU0, 3);
  });
});

describe('the grid a pulse runs on', () => {
  const grid = plasmaGrid(2, 1, mini);
  it('holds the end of the ship and every hoop, with half a radius to spare', () => {
    expect(grid.cell).toBeCloseTo(grid.span / SIM_NX, 15);
    expect(grid.upstream).toBeGreaterThanOrEqual(0.2);
    expect(grid.shipCols).toBe(Math.round(grid.upstream / grid.cell));
    for (const loop of mini.loops) {
      const x = (loop.x - mini.shipLenM) / mini.nozzleRadiusM;
      const r = loop.r / mini.nozzleRadiusM;
      expect(x + 0.5).toBeLessThanOrEqual(grid.span - grid.upstream);
      expect(r + 0.5).toBeLessThanOrEqual(SIM_NY * grid.cell);
    }
  });
  it('puts the pellet on the axis among the hoops and the ship’s side where the picture has it', () => {
    const focus = (mini.focusXM - mini.shipLenM) / mini.nozzleRadiusM;
    expect((grid.focusCol + 0.5) * grid.cell - grid.upstream).toBeCloseTo(focus, 1);
    expect(grid.shipRows).toBe(Math.floor(mini.shipRadiusM / mini.nozzleRadiusM / grid.cell + 1e-9));
  });
  it('never shrinks for a wider view', () => {
    let last = 0;
    for (const across of [1, 2, 3, 5, 8, 13, 40]) {
      const span = plasmaGrid(across, across / 2, mini).span;
      expect(span).toBeGreaterThanOrEqual(last);
      expect(span - plasmaGrid(across, across / 2, mini).upstream).toBeGreaterThanOrEqual(across);
      last = span;
    }
  });
});

function check(start: PlasmaStart, across = 2, up = 1) {
  const units = plasmaUnits(start);
  const grid = plasmaGrid(across, up, start);
  const cells = plasmaCells(start, units, grid);
  let mass = 0;
  let heat = 0;
  let ball = 0;
  let moving = 0;
  let thinnest = Infinity;
  for (let j = 0; j < SIM_NY; j++) {
    const volume = 2 * Math.PI * (j + 0.5) * grid.cell ** 3;
    for (let i = 0; i < SIM_NX; i++) {
      const k = j * SIM_NX + i;
      const own = cells.scalar[2 * k];
      mass += own * volume;
      if (own > 0) {
        ball++;
        heat += cells.state[4 * k + 3] * volume;
        moving += Math.abs(cells.state[4 * k + 1]) + Math.abs(cells.state[4 * k + 2]);
      }
      thinnest = Math.min(thinnest, cells.state[4 * k]);
    }
  }
  expect(thinnest).toBeGreaterThan(0);
  const all = [cells.state, cells.scalar, cells.psi];
  expect(all.every((a) => a.every(Number.isFinite))).toBe(true);
  // Fast enough for the first step: a hot ball let go into nothing spreads at up to three times
  // its speed of sound, and the field's waves run at up to the cap.
  expect(cells.maxFast).toBeGreaterThanOrEqual(3 * Math.sqrt((5 / 3) * (2 / 3) * 0.5) + ALFVEN_CAP - 1e-9);
  expect(Number.isFinite(cells.maxFast)).toBe(true);
  return { units, grid, cells, mass, heat, ball, moving };
}

describe('the cells a pulse starts from', () => {
  const c = check(mini);
  it('hold exactly the pulse’s mass and its energy, all as heat in a still ball', () => {
    expect(c.mass).toBeCloseTo(1, 6);
    expect(c.heat).toBeCloseTo(0.5, 6);
    expect(c.moving).toBe(0);
  });
  it('make the ball a few cells across at least, centred where the pellet goes off', () => {
    expect(c.ball).toBeGreaterThanOrEqual(5 * BALL_MIN_CELLS);
    expect(c.cells.scalar[2 * c.grid.focusCol]).toBeGreaterThan(0);
  });
  it('carry the loops’ own field', () => {
    for (let n = 0; n < 20; n++) {
      const i = 30 + 17 * n;
      const j = 3 + 7 * n;
      const k = j * SIM_NX + i;
      if (c.cells.hold[k]) continue;
      const x = mini.shipLenM + ((i + 0.5) * c.grid.cell - c.grid.upstream) * mini.nozzleRadiusM;
      const r = (j + 0.5) * c.grid.cell * mini.nozzleRadiusM;
      expect(c.cells.psi[k] / (loopsFlux(mini.loops, x, r) / c.units.fluxWb)).toBeCloseTo(1, 6);
    }
    const col = c.grid.focusCol;
    expect(c.cells.psi[1 * SIM_NX + col]).toBeGreaterThan(c.cells.psi[col]);
    expect(c.cells.psi[col]).toBeGreaterThan(0);
  });
  it('give every hoop cells that hold its flux', () => {
    mini.loops.forEach((loop, n) => {
      const i = Math.floor(((loop.x - mini.shipLenM) / mini.nozzleRadiusM + c.grid.upstream) / c.grid.cell);
      const j = Math.floor(loop.r / mini.nozzleRadiusM / c.grid.cell);
      const k = j * SIM_NX + i;
      expect(c.cells.hold[k]).toBe(1);
      expect(c.cells.psi[k]).toBeCloseTo(fluxAtWire(mini.loops, n, mini.wireRadiusM) / c.units.fluxWb, 6);
    });
  });
  it('fill the rest with a still, cold, thin gas', () => {
    expect(c.cells.ambient.density).toBeLessThan(0.01);
    expect(c.cells.ambient.pressure).toBeLessThan(1e-4);
    expect(c.cells.state[4 * (100 * SIM_NX + 300)]).toBeCloseTo(c.cells.ambient.density, 7);
  });
  it('hold together at the ends of the sliders, on a close view and a far one', () => {
    const ends: [string, Record<string, number>][] = [
      ['fusion-driven-rocket', { exitDia: 200, pulseMassKg: 1e-4 }],
      ['mini-mag-orion', { exitDia: 2, coilCurrentMA: 500 }],
      ['mini-mag-orion', { pulseYieldKt: 1e-5 }],
      ['daedalus', { coilCurrentMA: 1, pulseMassKg: 50 }],
      ['vista', {}],
    ];
    for (const [id, over] of ends) {
      for (const across of [2, 30]) {
        const e = check(startOf(id, over), across, across / 2);
        expect(e.mass, id).toBeCloseTo(1, 6);
        expect(e.heat, id).toBeCloseTo(0.5, 6);
        expect(e.ball, id).toBeGreaterThanOrEqual(4);
        expect(e.cells.hold.reduce((a, b) => a + b, 0), id).toBeGreaterThanOrEqual(4);
      }
    }
  }, 30_000);
});

describe('the fastest signal in a cell', () => {
  it('is the sound’s with no field', () => {
    expect(fastSpeed(1, 0.6, 0, 5 / 3)).toBeCloseTo(1, 12);
  });

  it('adds the field’s waves, slowed a little by the cap: B²/(density + B²/cap²)', () => {
    const field = 3 / (1 + 3 / ALFVEN_CAP ** 2);
    expect(fastSpeed(1, 0.6, 3, 5 / 3)).toBeCloseTo(Math.sqrt(1 + field), 12);
    // Dense plasma in a weak field hardly feels the cap.
    expect(fastSpeed(100, 0, 1, 5 / 3)).toBeCloseTo(0.1, 4);
  });

  it('never has the field’s waves faster than the cap, however thin the gas or strong the field', () => {
    for (const [density, b2] of [[1e-9, 1], [1e-6, 1e6], [0, 50], [0.002, 0.74]]) {
      expect(fastSpeed(density, 0, b2, 5 / 3)).toBeLessThanOrEqual(ALFVEN_CAP);
    }
    expect(Number.isFinite(fastSpeed(0, 0, 1, 5 / 3))).toBe(true);
    expect(Number.isFinite(fastSpeed(0, 0, 0, 5 / 3))).toBe(true);
  });
});

describe('the field in empty space', () => {
  const NX = 64;
  const NY = 32;
  const cell = 0.25;
  const loop: Loop = { x: 8, r: 4, currentA: 1 / MU0 };
  const exact = new Float32Array(NX * NY);
  const fixed = new Uint8Array(NX * NY);
  let top = 0;
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const x = (i + 0.5) * cell;
      const r = (j + 0.5) * cell;
      exact[j * NX + i] = loopsFlux([loop], x, r);
      if (Math.hypot(x - loop.x, r - loop.r) < 2.5 * cell) fixed[j * NX + i] = 1;
      top = Math.max(top, exact[j * NX + i]);
    }
  }
  it('has weights that are finite on the centreline and, off it, share out a whole', () => {
    const axis = relaxStencil(0);
    expect(axis.down).toBe(0);
    expect(Number.isFinite(axis.up) && Number.isFinite(axis.side)).toBe(true);
    for (const j of [1, 2, 50]) {
      const w = relaxStencil(j);
      expect(2 * w.side + w.up + w.down).toBeCloseTo(1, 12);
      expect(w.down).toBeGreaterThan(w.up);
    }
  });
  it('leaves a field the same everywhere exactly as it is, the centreline included', () => {
    const psi = new Float32Array(NX * NY);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) psi[j * NX + i] = 0.5 * ((j + 0.5) * cell) ** 2;
    const out = new Float32Array(NX * NY);
    expect(relaxOnce(psi, new Uint8Array(NX * NY), NX, NY, out)).toBeLessThan(1e-5);
    expect(Math.abs(currentAt(psi, NX, NY, 20, 0, cell))).toBeLessThan(1e-4);
    expect(Math.abs(currentAt(psi, NX, NY, 20, 9, cell))).toBeLessThan(1e-4);
  });
  it('leaves a loop’s own field nearly as it is', () => {
    const out = new Float32Array(NX * NY);
    expect(relaxOnce(exact, fixed, NX, NY, out) / top).toBeLessThan(2e-3);
  });
  it('finds a loop’s field from nothing, given the loop and the edges', () => {
    let a = new Float32Array(exact);
    let b = new Float32Array(exact);
    for (let j = 1; j < NY - 1; j++) for (let i = 1; i < NX - 1; i++) if (!fixed[j * NX + i]) a[j * NX + i] = 0;
    for (let i = 1; i < NX - 1; i++) a[i] = 0;
    for (let n = 0; n < 4000; n++) {
      relaxOnce(a, fixed, NX, NY, b);
      [a, b] = [b, a];
    }
    let worst = 0;
    for (let k = 0; k < NX * NY; k++) worst = Math.max(worst, Math.abs(a[k] - exact[k]));
    expect(worst / top).toBeLessThan(0.02);
  });
  it('carries no current there', () => {
    expect(Math.abs(currentAt(exact, NX, NY, 50, 6, cell)) * cell * cell / top).toBeLessThan(1e-3);
    expect(Number.isFinite(currentAt(exact, NX, NY, 10, 0, cell))).toBe(true);
  });
});
