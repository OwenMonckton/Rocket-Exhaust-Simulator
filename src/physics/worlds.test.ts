import { describe, expect, it } from 'vitest';
import { ambientPressure } from './atmosphere';
import { WORLDS, WORLD_IDS, fromProfile, isWorldId, worldOf } from './worlds';

describe('the four worlds', () => {
  it('are Earth first, then the three others with air worth the name', () => {
    expect(WORLD_IDS).toEqual(['earth', 'venus', 'mars', 'titan']);
    for (const id of WORLD_IDS) expect(WORLDS[id].id).toBe(id);
    expect(isWorldId('titan')).toBe(true);
    for (const v of ['pluto', '', 'constructor', undefined, 3]) expect(isWorldId(v), String(v)).toBe(false);
    expect(worldOf({})).toBe(WORLDS.earth);
    expect(worldOf({ world: 'mars' })).toBe(WORLDS.mars);
    expect(worldOf({ world: 'io' as never })).toBe(WORLDS.earth);
  });

  it('leaves Earth’s air exactly as it was', () => {
    for (const km of [-1, 0, 0.5, 5, 11, 20, 32, 50, 71, 85.9, 86, 100, NaN]) {
      expect(WORLDS.earth.pressure(km * 1000), `${km} km`).toBe(ambientPressure(km * 1000));
    }
    expect(WORLDS.earth).toMatchObject({ maxAltitudeKm: 100, vacuumKm: 86, surfaceName: 'Sea level', hasOxygen: true });
    expect(WORLDS.earth.marks).toEqual([
      { at: 0, label: 'Sea level' },
      { at: 10, label: '10 km' },
      { at: 40, label: '40 km' },
      { at: 86, label: 'Vacuum' },
    ]);
  });

  it('have the surfaces their sources give', () => {
    // Venus: 92.1 atm and 735 K (the Venus International Reference Atmosphere's surface).
    expect(WORLDS.venus.pressure(0) / 101325).toBeCloseTo(92.1, 1);
    expect(WORLDS.venus.temperature(0)).toBeCloseTo(735.15, 6);
    // Mars: NASA Glenn's fit, 0.699 kPa and -31 C at the surface.
    expect(WORLDS.mars.pressure(0)).toBeCloseTo(699, 6);
    expect(WORLDS.mars.temperature(0)).toBeCloseTo(242.1, 1);
    // Titan: Huygens measured 1467 hPa and 93.65 K where it landed.
    expect(WORLDS.titan.pressure(0)).toBeCloseTo(146700, 6);
    expect(WORLDS.titan.temperature(0)).toBeCloseTo(93.65, 6);
    for (const id of ['venus', 'mars', 'titan'] as const) expect(WORLDS[id]).toMatchObject({ hasOxygen: false, surfaceName: 'Surface' });
  });

  it('match the points measured higher up', () => {
    // Venus: one Earth atmosphere at about 50 km.
    expect(WORLDS.venus.pressure(50000) / 101325).toBeCloseTo(1.066, 2);
    // Titan, from Huygens: about 115 hPa at the 44 km tropopause, about 0.3 hPa at 250 km.
    expect(Math.abs(WORLDS.titan.pressure(44000) - 11500) / 11500).toBeLessThan(0.03);
    expect(Math.abs(WORLDS.titan.pressure(250000) - 30) / 30).toBeLessThan(0.06);
    // Mars: the fit itself, between its rows.
    expect(Math.abs(WORLDS.mars.pressure(25000) - 699 * Math.exp(-0.09 * 25)) / 73.7).toBeLessThan(0.01);
  });

  it('thin out smoothly to under a pascal, then end', () => {
    for (const id of WORLD_IDS) {
      const w = WORLDS[id];
      expect(w.vacuumKm, id).toBeLessThanOrEqual(w.maxAltitudeKm);
      let last = w.pressure(0);
      for (let m = 100; m < w.vacuumKm * 1000; m += 100) {
        const p = w.pressure(m);
        expect(p, `${id} ${m} m`).toBeLessThan(last);
        // No step: never more than 3% in 100 m, even on Mars and Venus's steepest stretches.
        expect(p / last, `${id} ${m} m`).toBeGreaterThan(0.97);
        expect(w.temperature(m), `${id} ${m} m`).toBeGreaterThan(50);
        last = p;
      }
      expect(last, id).toBeLessThan(1);
      expect(last, id).toBeGreaterThan(0);
      expect(w.pressure(w.vacuumKm * 1000), id).toBe(0);
      expect(w.pressure(w.maxAltitudeKm * 1000), id).toBe(0);
      expect(w.pressure(-5), id).toBe(w.pressure(0));
      expect(w.pressure(NaN), id).toBe(w.pressure(0));
    }
  });

  it('mark the surface, round heights and the top of the air', () => {
    for (const id of WORLD_IDS) {
      const w = WORLDS[id];
      expect(w.marks[0], id).toEqual({ at: 0, label: w.surfaceName });
      expect(w.marks.at(-1), id).toEqual({ at: w.vacuumKm, label: 'Vacuum' });
      for (let i = 1; i < w.marks.length; i++) expect(w.marks[i].at, id).toBeGreaterThan(w.marks[i - 1].at);
      expect(w.thinningKm, id).toBeGreaterThan(0);
      expect(w.thinningKm, id).toBeLessThan(w.vacuumKm);
      expect(w.tip.length, id).toBeGreaterThan(30);
      expect(w.airR, id).toBeGreaterThan(150);
    }
    expect(WORLDS.venus.maxAltitudeKm).toBeGreaterThan(100);
    expect(WORLDS.titan.maxAltitudeKm).toBeGreaterThan(400);
  });
});

describe('a table of an atmosphere', () => {
  const air = fromProfile([[0, 100, 200], [10, 1, 100]], 10);

  it('reads pressure off between its rows by ratio, and temperature by difference', () => {
    expect(air.pressure(0)).toBe(100);
    expect(air.pressure(5000)).toBeCloseTo(10, 9);
    expect(air.temperature(5000)).toBeCloseTo(150, 9);
    expect(air.pressure(2500)).toBeCloseTo(100 * 10 ** -0.5, 9);
  });

  it('is nothing at and above the top of the air, and the surface below it', () => {
    expect(air.pressure(10000)).toBe(0);
    expect(air.pressure(50000)).toBe(0);
    expect(air.temperature(50000)).toBe(100);
    expect(air.pressure(-100)).toBe(100);
  });
});

describe('Venus\u2019s table, row for row (sources check)', () => {
  it('has every row of the published table, at its pressure in atmospheres and its temperature', () => {
    // Blumenthal, Kay, Palen and Smith, Understanding Our Universe (2012), p. 167: km, C, atm.
    const table: [number, number, number][] = [
      [0, 462, 92.1], [5, 424, 66.65], [10, 385, 47.39], [15, 348, 33.04], [20, 306, 22.52], [25, 264, 14.93],
      [30, 222, 9.851], [35, 180, 5.917], [40, 143, 3.501], [45, 110, 1.979], [50, 75, 1.066], [55, 27, 0.5314],
      [60, -10, 0.2357], [65, -30, 0.09765], [70, -43, 0.0369], [80, -76, 0.00476], [90, -104, 0.0003736], [100, -112, 0.0000266],
    ];
    for (const [km, celsius, atm] of table) {
      expect(WORLDS.venus.pressure(km * 1000) / 101325 / atm, `${km} km pressure`).toBeCloseTo(1, 9);
      expect(WORLDS.venus.temperature(km * 1000), `${km} km temperature`).toBeCloseTo(celsius + 273.15, 6);
    }
  });
});
