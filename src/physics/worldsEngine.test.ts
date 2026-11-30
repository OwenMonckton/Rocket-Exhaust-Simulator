import { describe, expect, it } from 'vitest';
import { chokeRatio, sanitize, simulate } from './engine';
import { destroys } from './limits';
import { PRESETS, getPreset } from './presets';
import { starterEngine, withEnergy } from './reshape';
import type { EngineConfig, WorldId } from './types';
import { WORLDS, WORLD_IDS } from './worlds';
import { latchesNow } from '../sim/rebuild';
import { failureCopy } from '../ui/copy';

const on = (world: WorldId, altitudeKm = 0, throttle = 1) => ({ altitudeKm, throttle, world });
const merlin = getPreset('merlin-1d')!.config;
const raptor = getPreset('raptor-2')!.config;

describe('Earth, however it is named (review focus 1)', () => {
  it('gives every example exactly the figures it had before there were other worlds', () => {
    for (const p of PRESETS) {
      for (const altitudeKm of [0, 12.5, 100]) {
        const plain = simulate(p.config, { altitudeKm, throttle: 1 });
        expect(simulate(p.config, on('earth', altitudeKm)), p.id).toEqual(plain);
        expect(simulate(p.config, { altitudeKm, throttle: 1, world: 'pluto' as never }), p.id).toEqual(plain);
        expect(plain.failure === 'backpressure', p.id).toBe(false);
      }
    }
  });
});

describe('the pressure a throat needs to work against', () => {
  it('is the ratio at which the gas reaches the speed of sound', () => {
    expect(chokeRatio(1.4)).toBeCloseTo(1.893, 3);
    expect(chokeRatio(1.2)).toBeCloseTo(1.772, 3);
    expect(chokeRatio(5 / 3)).toBeCloseTo(2.053, 3);
  });
});

describe('Venus: the air presses back', () => {
  it('stops a Merlin at the surface, unharmed, and lets it run once it is high enough', () => {
    const down = simulate(merlin, on('venus'));
    expect(down.pa / 1e5).toBeGreaterThan(90);
    expect(down.failure).toBe('backpressure');
    expect(down.thrust).toBe(0);
    expect(down.isp).toBe(0);
    expect(down.ispSeaLevel).toBe(0);
    expect(down.ispVacuum).toBeGreaterThan(300);
    expect(destroys('backpressure')).toBe(false);
    expect(latchesNow('backpressure', 0.01)).toBe(true);
    for (const [k, v] of Object.entries(down)) if (typeof v === 'number') expect(Number.isFinite(v), k).toBe(true);
    // 97 bar chokes against about 54 bar outside, which is some 8 km up.
    expect(simulate(merlin, on('venus', 5)).failure).toBe('backpressure');
    const up = simulate(merlin, on('venus', 12));
    expect(up.failure).toBeNull();
    expect(up.thrust).toBeGreaterThan(0);
    expect(simulate(merlin, on('venus', 115)).thrust).toBeCloseTo(simulate(merlin, { altitudeKm: 100, throttle: 1 }).thrust, 6);
  });

  it('lets a Raptor run at the surface flat out, and stops it when throttled right down', () => {
    const full = simulate(raptor, on('venus'));
    expect(full.failure).toBeNull();
    expect(full.thrust).toBeGreaterThan(0);
    // Far less than on Earth: the air takes back most of the push.
    expect(full.thrust).toBeLessThan(0.75 * simulate(raptor, { altitudeKm: 0, throttle: 1 }).thrust);
    expect(full.ispSeaLevel).toBeCloseTo(full.isp, 9);
    expect(simulate(raptor, on('venus', 0, 0.4)).failure).toBe('backpressure');
  });

  it('turns over at the ratio, with nothing strange either side of it (review focus 3)', () => {
    const g = simulate(merlin, on('venus', 50)).gamma;
    const need = (chokeRatio(g) * WORLDS.venus.pressure(0)) / 1e5;
    const under = simulate(sanitize({ ...merlin, chamberPressureBar: Math.floor(need) - 1 }), on('venus'));
    const over = simulate(sanitize({ ...merlin, chamberPressureBar: Math.ceil(need) + 1, wall: merlin.wall * 3 }), on('venus'));
    expect(under.failure).toBe('backpressure');
    expect(over.failure).toBeNull();
    expect(over.thrust).toBeGreaterThanOrEqual(0);
  });

  it('says what happened and what to do', () => {
    const copy = failureCopy('backpressure', 'combustion');
    expect(copy.title).toBe('The air is pressing back too hard');
    expect(copy.text).toMatch(/chamber pressure/);
    expect(copy.text).toMatch(/climb|higher/);
    expect(copy.text).toMatch(/unharmed/);
  });
});

describe('Mars and Titan', () => {
  it('leaves a sea-level engine under-expanded on Mars, giving nearly its vacuum thrust', () => {
    const r = simulate(merlin, on('mars'));
    expect(r.state).toBe('under');
    expect(r.failure).toBeNull();
    const vac = simulate(merlin, { altitudeKm: 100, throttle: 1 }).thrust;
    expect(r.thrust / vac).toBeGreaterThan(0.99);
    expect(r.thrust).toBeLessThan(vac);
    expect(r.ispSeaLevel).toBeCloseTo(r.isp, 9);
  });

  it('costs an engine more at Titan’s surface than at Earth’s, and goes on costing it far higher', () => {
    const earth = simulate(merlin, { altitudeKm: 0, throttle: 1 });
    expect(simulate(merlin, on('titan')).thrust).toBeLessThan(earth.thrust);
    // At 100 km Earth's air is gone; Titan's is still ten millibar.
    expect(simulate(merlin, on('titan', 100)).pa).toBeGreaterThan(500);
    expect(simulate(merlin, on('titan', 100)).thrust).toBeLessThan(simulate(merlin, { altitudeKm: 100, throttle: 1 }).thrust);
    expect(simulate(merlin, on('titan', 460)).pa).toBe(0);
  });

  it('lights a beam thruster only near the top of each world’s air', () => {
    const ion = withEnergy(starterEngine(), 'ion');
    for (const id of WORLD_IDS) {
      const w = WORLDS[id];
      expect(simulate(ion, on(id, 0)).failure, id).toBe('noVacuum');
      expect(simulate(ion, on(id, w.maxAltitudeKm)).failure, id).toBeNull();
    }
  });
});

describe('the same rule on Earth', () => {
  it('stops an engine set below what sea-level air lets out, and runs it higher up', () => {
    const faint = sanitize({ ...withEnergy(starterEngine(), 'arcjet'), chamberPressureBar: 0.5, powerKW: 0.3 });
    expect(simulate(faint, { altitudeKm: 0, throttle: 1 }).failure).toBe('backpressure');
    expect(simulate(faint, { altitudeKm: 30, throttle: 1 }).failure).not.toBe('backpressure');
    // An ordinary engine at its lowest pressure, throttled right down: 2 bar against 1.
    const low = sanitize({ ...starterEngine(), chamberPressureBar: 5 });
    expect(simulate(low, { altitudeKm: 0, throttle: 1 }).failure).toBeNull();
  });
});

describe('every world, every kind of engine', () => {
  it('gives finite figures from the surface to the top of the range', () => {
    const engines: EngineConfig[] = [merlin, raptor, getPreset('rl10b-2')!.config, getPreset('xrs-2200')!.config, getPreset('nerva')!.config, getPreset('mr-510')!.config, getPreset('nstar')!.config];
    for (const id of WORLD_IDS) {
      const w = WORLDS[id];
      for (const cfg of engines) {
        for (const km of [0, w.thinningKm, w.vacuumKm / 2, w.vacuumKm - 0.1, w.maxAltitudeKm]) {
          for (const throttle of [1, 0.4]) {
            const r = simulate(cfg, on(id, km, throttle));
            for (const [k, v] of Object.entries(r)) if (typeof v === 'number') expect(Number.isFinite(v), `${id} ${cfg.presetId} ${km} ${k}`).toBe(true);
            for (const v of Object.values(r.limits)) expect(Number.isFinite(v)).toBe(true);
            expect(r.thrust).toBeGreaterThanOrEqual(0);
          }
        }
      }
    }
  });
});
