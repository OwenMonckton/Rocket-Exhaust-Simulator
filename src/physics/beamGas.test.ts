import { describe, expect, it } from 'vitest';
import { simulate } from './engine';
import { getPreset } from './presets';
import { beamGas, beamGasOffered, VASIMR_NOZZLE_RADII, MPD_JET_SHARE, MPD_TEMP_EV, PLASMA_GAMMA, plasmaExit, VASIMR_TEMP_EV } from './beamGas';

const VACUUM = { altitudeKm: 400, throttle: 1 };
const E = 1.602176634e-19;
const U = 1.6605390666e-27;

describe('plasmaExit', () => {
  it('splits the push between the gas rushing out and its pressure on the way out, and the two add up to the push', () => {
    // Argon at 12 eV pushed to 13,700 m/s of push per kg/s.
    const x = plasmaExit(13700, 39.95, 12);
    const a2 = (12 * E) / (39.95 * U);
    expect(x.speed + a2 / x.speed).toBeCloseTo(13700, 6);
    expect(x.pressureShare).toBeCloseTo(a2 / x.speed / 13700, 9);
    expect(x.choked).toBe(false);
    expect(x.tempEV).toBe(12);
  });

  it('gives the speed over the speed of sound in the plasma', () => {
    const x = plasmaExit(13700, 39.95, 12);
    const sound = Math.sqrt((PLASMA_GAMMA * 12 * E) / (39.95 * U));
    expect(x.mach).toBeCloseTo(x.speed / sound, 9);
    // Worked by hand: 11,085 m/s against 6,950 m/s.
    expect(x.speed).toBeGreaterThan(11000);
    expect(x.speed).toBeLessThan(11170);
    expect(x.mach).toBeGreaterThan(1.57);
    expect(x.mach).toBeLessThan(1.62);
  });

  it('leaves faster plasma nearer its whole speed, with less of the push from pressure', () => {
    const slow = plasmaExit(13700, 39.95, 12);
    const fast = plasmaExit(48000, 39.95, 12);
    expect(fast.mach).toBeGreaterThan(slow.mach);
    expect(fast.pressureShare).toBeLessThan(slow.pressureShare);
    expect(fast.speed / 48000).toBeGreaterThan(slow.speed / 13700);
  });

  it('never leaves slower than its own sound: plasma too hot for its push leaves at exactly that speed, and its heat is what that allows', () => {
    // Hydrogen at 12 eV has a sound speed near 44 km/s; 30 km/s of push per kg/s cannot be that hot.
    const x = plasmaExit(30000, 1.008, 12);
    expect(x.choked).toBe(true);
    expect(x.mach).toBe(1);
    expect(x.speed).toBeCloseTo((30000 * PLASMA_GAMMA) / (PLASMA_GAMMA + 1), 6);
    expect(x.tempEV).toBeLessThan(12);
    // The books still balance at the lower heat.
    const a2 = (x.tempEV * E) / (1.008 * U);
    expect(x.speed + a2 / x.speed).toBeCloseTo(30000, 6);
    expect(x.pressureShare).toBeCloseTo(1 / (PLASMA_GAMMA + 1), 9);
  });

  it('is cold gas at full speed when there is no heat', () => {
    const x = plasmaExit(20000, 39.95, 0);
    expect(x.speed).toBe(20000);
    expect(x.pressureShare).toBe(0);
    expect(x.mach).toBe(Infinity);
  });
});

describe('beamGasOffered', () => {
  it('is true for the two thrusters whose exhaust is a plasma thick enough to treat as a gas', () => {
    expect(beamGasOffered(getPreset('princeton-mpd')!.config)).toBe(true);
    expect(beamGasOffered(getPreset('vx-200')!.config)).toBe(true);
  });

  it('is false for the thrusters whose atoms never meet, and for every other engine', () => {
    for (const id of ['nstar', 'spt-100', 'merlin-1d']) expect(beamGasOffered(getPreset(id)!.config)).toBe(false);
  });
});

describe('beamGas', () => {
  it('gives the Princeton thruster a jet 27% as wide as the thruster, at the measured heat, carrying the formula\u2019s push', () => {
    const cfg = getPreset('princeton-mpd')!.config;
    const r = simulate(cfg, VACUUM);
    const gas = beamGas(cfg, r)!;
    expect(gas.radiusM).toBeCloseTo((MPD_JET_SHARE * cfg.exitDia) / 2, 9);
    expect(gas.tempEV).toBe(MPD_TEMP_EV);
    const perFlow = r.thrust / r.massFlow;
    expect(gas.speed).toBeLessThan(perFlow);
    expect(gas.speed * (1 + 1 / (PLASMA_GAMMA * gas.mach ** 2))).toBeCloseTo(perFlow, 6);
  });

  it('gives the VX-200 a jet as wide as its bore, at its measured ion heat', () => {
    const cfg = getPreset('vx-200')!.config;
    const r = simulate(cfg, VACUUM);
    const gas = beamGas(cfg, r)!;
    expect(gas.radiusM).toBeCloseTo(cfg.exitDia / 2, 9);
    expect(gas.tempEV).toBe(VASIMR_TEMP_EV);
    expect(gas.mach).toBeGreaterThan(3);
  });

  it('is null for an engine it does not cover, and for a thruster that is not running', () => {
    const ion = getPreset('nstar')!.config;
    expect(beamGas(ion, simulate(ion, VACUUM))).toBeNull();
    const mpd = getPreset('princeton-mpd')!.config;
    expect(beamGas(mpd, simulate(mpd, { altitudeKm: 0, throttle: 1 }))).toBeNull();
  });

  it('spreads a lighter propellant wider: hydrogen leaves the MPD thruster nearer its own sound than argon does', () => {
    const argon = getPreset('princeton-mpd')!.config;
    const hydrogen = { ...argon, propellant: 'plasma-hydrogen' as const };
    const a = beamGas(argon, simulate(argon, VACUUM))!;
    const h = beamGas(hydrogen, simulate(hydrogen, VACUUM))!;
    expect(h.mach).toBeLessThan(a.mach);
  });
});

describe('where the gas starts', () => {
  it('is at the face of an MPD thruster', () => {
    const cfg = getPreset('princeton-mpd')!.config;
    expect(beamGas(cfg, simulate(cfg, VACUUM))!.startM).toBe(0);
  });

  it('is one bore radius behind a VASIMR\u2019s face, past its magnetic nozzle', () => {
    const cfg = getPreset('vx-200')!.config;
    expect(VASIMR_NOZZLE_RADII).toBe(1);
    expect(beamGas(cfg, simulate(cfg, VACUUM))!.startM).toBeCloseTo(cfg.exitDia / 2, 12);
  });
});
