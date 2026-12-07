// The picture of a nuclear pulse engine: when things happen in a cycle, and how far they have got.
import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from '../physics/engine';
import { getPreset } from '../physics/presets';
import { engineProfile } from './geometry';
import { ARRIVAL_S, absorberSleeve, blastArrival, struckRegion, cyclePhase, plateOffset, plateSwing, prefersCalm, pulseCaption, shellRadius, slowdown, thump } from './pulseView';
import { silhouettePath } from '../ui/picker';
import { simulationOffered, skyOnly } from '../sim/stageRules';

const ten = getPreset('orion-10m')!.config;
const space = { altitudeKm: 100, throttle: 1 };
const sea = { altitudeKm: 0, throttle: 1 };
const inSpace = simulate(ten, space);
const atSea = simulate(sanitize({ ...ten, pulseYieldKt: 0.15 }), sea);

describe('the layout', () => {
  it('is the ship’s end, the absorbers and the plate, with the plate’s face at the exit', () => {
    const p = engineProfile(ten);
    expect(p.pulse).toBeDefined();
    expect(p.maxRadius).toBe(5);
    expect(p.points.at(-1)).toEqual({ x: p.length, r: 5 });
    expect(p.exitX).toBe(p.length);
    // Room for the absorbers' whole travel between the ship and the plate.
    expect(p.pulse!.plateX - p.pulse!.shipLen).toBeGreaterThan(ten.absorberTravelM);
    expect(p.pulse!.plateX).toBeCloseTo(p.length - ten.wall, 9);
  });

  it('has a card outline, and no gas simulation', () => {
    expect(silhouettePath(ten)).toMatch(/^M[\d. ]+L/);
    expect(silhouettePath(ten)).not.toMatch(/NaN/);
    expect(skyOnly(ten)).toBe(true);
    expect(simulationOffered(ten)).toBe(false);
  });
});

describe('how long the blast takes', () => {
  it('is the debris crossing the gap in a vacuum: 116 millionths of a second', () => {
    expect(blastArrival(ten, inSpace)).toBeCloseTo(23.2 / 2e5, 9);
    expect(shellRadius(blastArrival(ten, inSpace), ten, inSpace)).toBeCloseTo(23.2, 6);
  });

  it('is the far slower fireball in air', () => {
    const cfg = sanitize({ ...ten, pulseYieldKt: 0.15 });
    const t = blastArrival(cfg, atSea);
    expect(t).toBeGreaterThan(10 * (23.2 / atSea.pulse!.debrisSpeed));
    expect(shellRadius(t, cfg, atSea)).toBeCloseTo(23.2, 3);
    // It slows as it grows: half the time is well over half the way.
    expect(shellRadius(t / 2, cfg, atSea)).toBeGreaterThan(0.7 * 23.2);
  });

  it('is slowed so that it takes a quarter of a second on screen, and the caption says by how much', () => {
    expect(slowdown(ten, inSpace)).toBeCloseTo(ARRIVAL_S / (23.2 / 2e5), 6);
    expect(pulseCaption(ten, inSpace)).toBe('Blast slowed 2,200 times');
    expect(pulseCaption(sanitize({ ...ten, pulseYieldKt: 0.15 }), atSea)).toMatch(/^Blast slowed \d[\d,]* times: a fireball in this air$/);
  });
});

describe('one cycle', () => {
  it('goes charge out, flash, shell, then the kick when the shell arrives', () => {
    const T = 0.86;
    // Just before the blast the next charge is nearly at its place.
    expect(cyclePhase(T - 0.01, T).charge).toBeCloseTo(1, 1);
    expect(cyclePhase(0.4, T).charge).toBe(0);
    expect(cyclePhase(0, T).flash).toBe(1);
    expect(cyclePhase(0.2, T).flash).toBe(0);
    expect(cyclePhase(ARRIVAL_S / 2, T).shell).toBeCloseTo(0.5, 9);
    expect(cyclePhase(ARRIVAL_S, T).shell).toBeCloseTo(1, 9);
    expect(cyclePhase(ARRIVAL_S - 0.01, T).sinceKick).toBeCloseTo(T - 0.01, 9);
    expect(cyclePhase(ARRIVAL_S + 0.1, T).sinceKick).toBeCloseTo(0.1, 9);
    // It repeats.
    expect(cyclePhase(3 * T + 0.3, T)).toEqual(cyclePhase(0.3, T));
  });

  it('swings the plate out and back under a steady push', () => {
    const kick = 65.1;
    const T = 0.86;
    expect(plateOffset(0, kick, T)).toBe(0);
    expect(plateOffset(T / 2, kick, T)).toBeCloseTo((kick * T) / 8, 9);
    expect(plateOffset(T, kick, T)).toBeCloseTo(0, 9);
    expect(plateOffset(T / 4, kick, T)).toBeCloseTo(plateOffset((3 * T) / 4, kick, T), 9);
  });

  it('thumps once a pulse, and dies away between', () => {
    expect(thump(0)).toBe(1);
    expect(thump(0.1)).toBeLessThan(0.5);
    expect(thump(0.5)).toBeLessThan(0.02);
  });
});

describe('the shock absorbers', () => {
  it('telescope: the cylinder on the ship never reaches past the rod it holds, however far the plate swings', () => {
    // Ship's end at 5 m, plate at rest 20.5 m back from the front, as on the 10 m engine.
    expect(absorberSleeve(5, 20.5, 19.8)).toBeCloseTo(5 + 0.55 * 15.5, 9);
    // Swung 12 m toward the ship, the rod ends at 7.8 m: the cylinder has closed up to there.
    expect(absorberSleeve(5, 20.5, 7.8)).toBe(7.8);
    expect(absorberSleeve(5, 20.5, 5.2)).toBe(5.2);
  });
});

describe('the debris that strikes the plate', () => {
  it('follows the plate in as it swings, no wider than the plate between where it stood and where it is', () => {
    // Plate's face at rest at 300 px, swung in to 260 px; centre line 200 px, plate radius 50 px; stage 800 by 400.
    expect(struckRegion(300, 260, 200, 50, 800, 400)).toEqual([
      { x: 300, y: 0, w: 500, h: 400 },
      { x: 260, y: 150, w: 40, h: 100 },
    ]);
    // At rest there is nothing between the two.
    expect(struckRegion(300, 300, 200, 50, 800, 400)[1].w).toBe(0);
  });
});

describe('with the blast simulated', () => {
  it('moves the kick with the arrival time it is given, and stays at a quarter second without', () => {
    expect(cyclePhase(0.4, 0.86, 0.4).shell).toBeCloseTo(1, 9);
    expect(cyclePhase(0.5, 0.86, 0.4).sinceKick).toBeCloseTo(0.1, 9);
    expect(cyclePhase(ARRIVAL_S, 0.86).shell).toBeCloseTo(1, 9);
  });
  it('swings the plate as far as the drawn plate swings, never past what the absorbers allow', () => {
    const p = inSpace.pulse!;
    const layout = engineProfile(ten).pulse!;
    const room = layout.plateX - layout.shipLen - 0.1 * ten.exitDia;
    expect(plateSwing(ten, p, 1, p.periodS / 2)).toBeCloseTo(Math.min(room, plateOffset(p.periodS / 2, p.kick, p.periodS)), 9);
    expect(plateSwing(ten, p, 0.5, p.periodS / 4)).toBeCloseTo(Math.min(room, 0.5 * plateOffset(p.periodS / 4, p.kick, p.periodS)), 9);
    expect(plateSwing(ten, p, 1, 0)).toBe(0);
    expect(plateSwing(ten, { ...p, kick: 1e6 }, 1, p.periodS / 2)).toBeCloseTo(room, 9);
  });
  it('has no one asking for less motion in node', () => {
    expect(prefersCalm()).toBe(false);
  });
});
