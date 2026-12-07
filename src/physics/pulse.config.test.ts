// A nuclear pulse engine (Project Orion) as a kind of engine: its parts, its settings, its links.
import { describe, expect, it } from 'vitest';
import { RANGES, rangesFor, sanitize } from './engine';
import { ENERGY_IDS, ENERGY_SOURCES, isBeam, isElectric, isPulse, propellantsFor } from './parts';
import { getPreset } from './presets';
import { starterEngine, withEnergy } from './reshape';
import { decodeState, encodeState } from '../state/share';
import { createStore, isModified } from '../state/store';
import { energyGroup } from '../ui/controls';

const merlin = getPreset('merlin-1d')!.config;
const pulse = withEnergy(starterEngine(), 'pulse');

describe('nuclear pulse as an energy source', () => {
  it('is its own kind: not electric, not a beam', () => {
    expect(ENERGY_IDS).toContain('pulse');
    expect(ENERGY_SOURCES.pulse.name).toBe('Nuclear pulse');
    expect(isPulse('pulse')).toBe(true);
    expect(isPulse('saltwater')).toBe(false);
    expect(isElectric('pulse')).toBe(false);
    expect(isBeam('pulse')).toBe(false);
    expect(energyGroup('pulse')).toBe('Nuclear');
    expect(propellantsFor('pulse')).toEqual(['pulse-tungsten']);
  });

  it('starts as the 10 m Orion, whatever engine was there before', () => {
    expect(pulse).toMatchObject({
      energy: 'pulse', exhaust: 'none', propellant: 'pulse-tungsten', chambers: 1, presetId: null,
      pulseYieldKt: 1, pulseMassKg: 141, pulseStandoffM: 23.2, exitDia: 10, wall: 0.075, absorberTravelM: 13,
    });
    expect(pulse.pulseRate).toBeCloseTo(1 / 0.86, 3);
    expect(withEnergy(merlin, 'pulse')).toEqual(pulse);
    // Coming back starts from the blank engine, as from a beam thruster.
    expect(withEnergy(pulse, 'combustion').throatDia).toBe(starterEngine().throatDia);
  });

  it('holds each of its settings in range', () => {
    const wild = sanitize({ ...pulse, pulseYieldKt: 900, pulseMassKg: 1, pulseStandoffM: NaN, pulseRate: 50, absorberTravelM: -3, exitDia: 500, wall: 9, exhaust: 'bell', chambers: 4 });
    expect(wild).toMatchObject({
      pulseYieldKt: RANGES.pulseYieldKt.max, pulseMassKg: RANGES.pulseMassKg.min, pulseStandoffM: RANGES.pulseStandoffM.fallback,
      pulseRate: RANGES.pulseRate.max, absorberTravelM: RANGES.absorberTravelM.min,
      exitDia: rangesFor('pulse').exitDia.max, wall: rangesFor('pulse').wall.max, exhaust: 'none', chambers: 1,
    });
    expect(rangesFor('pulse').exitDia).toEqual({ min: 4, max: 40, fallback: 10 });
    expect(rangesFor('pulse').wall).toEqual({ min: 0.02, max: 0.5, fallback: 0.075 });
  });

  it('is carried by every other engine, untouched', () => {
    expect(merlin).toMatchObject({ pulseYieldKt: 1, pulseMassKg: 141, pulseStandoffM: 23.2, absorberTravelM: 13 });
    expect(sanitize({ ...merlin, pulseYieldKt: 3 }).pulseYieldKt).toBe(3);
  });
});

describe('links', () => {
  it('carry a pulse engine whole', () => {
    const s = { config: sanitize({ ...pulse, pulseYieldKt: 0.15, pulseStandoffM: 30, absorberTravelM: 20 }), flight: { altitudeKm: 12, throttle: 0.8 } };
    expect(encodeState(s).startsWith('v10.')).toBe(true);
    expect(decodeState(encodeState(s))).toEqual(s);
  });

  it('open as before when made before pulse engines', () => {
    const s = { config: merlin, flight: { altitudeKm: 3, throttle: 1 } };
    const packed = JSON.parse(atob(encodeState(s).split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    // A v8 link: the same entries without the five pulse settings before the world.
    const old = [...packed.slice(0, -7), packed[packed.length - 1]];
    const v8 = `v8.${btoa(JSON.stringify(old)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
    expect(decodeState(v8)).toEqual(s);
  });
});

describe('the store', () => {
  it('knows a changed charge from the stock engine', () => {
    const store = createStore({ config: merlin, flight: { altitudeKm: 0, throttle: 1 } });
    store.setEnergy('pulse');
    expect(store.get().config.energy).toBe('pulse');
    expect(isModified({ ...merlin, pulseYieldKt: 2 })).toBe(true);
  });
});
