import { describe, expect, it } from 'vitest';
import { engineProfile } from '../render/geometry';
import { JET_SHARE } from './magPulse';
import { getPreset } from './presets';
import { LASER_DEBRIS_SHARE, PLASMA_GAMMA, WIRE_SHARE, plasmaStart, stoppingRadius } from './pulsePlasma';
import { simulate } from './engine';

const space = { altitudeKm: 1000, throttle: 1 };
const of = (id: string) => {
  const cfg = getPreset(id)!.config;
  const result = simulate(cfg, space);
  return { cfg, result, start: plasmaStart(cfg, result, engineProfile(cfg).magPulse)! };
};

describe('what a magnetic pulse starts with', () => {
  it('gives Mini-Mag Orion’s plasma the energy the formula puts in its jet', () => {
    const { cfg, result, start } = of('mini-mag-orion');
    expect(start.energyJ / (JET_SHARE['pellet-fission'] * 280e9)).toBeCloseTo(1, 6);
    expect(start.massKg).toBe(11.2);
    expect(start.gamma).toBe(PLASMA_GAMMA);
    expect(PLASMA_GAMMA).toBeCloseTo(5 / 3, 12);
    expect(start.formulaKickNs).toBe(result.magPulse!.kick);
    expect(start.nozzleRadiusM).toBe(cfg.exitDia / 2);
  });
  it('shares the nozzle’s whole current equally among the four hoops, where the picture has them', () => {
    const { cfg, start } = of('mini-mag-orion');
    const layout = engineProfile(cfg).magPulse!;
    expect(start.loops).toHaveLength(4);
    start.loops.forEach((loop, i) => {
      expect(loop.currentA).toBeCloseTo(50e6 / 4, 3);
      expect(loop.x).toBe(layout.coils[i].x);
      expect(loop.r).toBe(layout.coils[i].r);
    });
    expect(start.focusXM).toBe(layout.focusX);
    expect(start.shipLenM).toBe(layout.shipLen);
    expect(start.shipRadiusM).toBe(layout.shipRadius);
  });
  it('gives each hoop a wire a fiftieth of the nozzle’s width in radius', () => {
    const { cfg, start } = of('mini-mag-orion');
    expect(WIRE_SHARE).toBe(0.02);
    expect(start.wireRadiusM).toBeCloseTo(0.02 * cfg.exitDia, 12);
  });
  it('starts VISTA’s capsule with its charged debris, which the paper gives', () => {
    const { result, start } = of('vista');
    expect(LASER_DEBRIS_SHARE).toBeCloseTo(1840 / 7500, 12);
    expect(start.energyJ / ((1840 / 7500) * result.magPulse!.energyJ)).toBeCloseTo(1, 9);
  });
  it('leaves the lithium’s ionisation out of the Fusion Driven Rocket’s plasma, as the formula does', () => {
    const { cfg, result, start } = of('fusion-driven-rocket');
    const m = result.magPulse!;
    expect(start.energyJ / (m.kick ** 2 / (2 * cfg.pulseMassKg))).toBeCloseTo(1, 9);
    expect(start.energyJ).toBeLessThan(JET_SHARE['pellet-liner'] * m.energyJ);
  });
  it('has nothing to say of an engine that is not a magnetic pulse engine', () => {
    const cfg = getPreset('merlin-1d')!.config;
    expect(plasmaStart(cfg, simulate(cfg, { altitudeKm: 0, throttle: 1 }), engineProfile(cfg).magPulse)).toBeNull();
  });
});

describe('where a ball of plasma stops in a field the same everywhere', () => {
  it('is where pushing the field out has cost the ball’s energy', () => {
    expect(stoppingRadius(1e9, 1)).toBeCloseTo(7.368, 3);
    expect(stoppingRadius(1e9, 2)).toBeLessThan(stoppingRadius(1e9, 1));
    expect(Number.isFinite(stoppingRadius(1e-9, 1e-9))).toBe(true);
  });
});
