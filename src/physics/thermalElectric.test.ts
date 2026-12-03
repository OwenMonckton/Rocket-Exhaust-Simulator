import { describe, expect, it } from 'vitest';
import { solveHeated } from './chem/pair';
import { rangesFor, sanitize, simulate } from './engine';
import { destroys } from './limits';
import { ENERGY_SOURCES, isBeam, isElectric, propellantsFor } from './parts';
import { getPreset } from './presets';
import { PROPELLANTS } from './propellants';
import { starterEngine, withEnergy, withExhaust, withPropellant } from './reshape';
import type { EngineConfig, PropellantId } from './types';

const space = { altitudeKm: 100, throttle: 1 };
const arcjet = (patch: Partial<EngineConfig> = {}) => sanitize({ ...withEnergy(starterEngine(), 'arcjet'), ...patch });
const resistojet = (patch: Partial<EngineConfig> = {}) => sanitize({ ...withEnergy(starterEngine(), 'resistojet'), ...patch });

describe('the two heated-gas electric sources', () => {
  it('are energy sources set by power, with their own propellants', () => {
    for (const id of ['resistojet', 'arcjet'] as const) {
      expect(ENERGY_SOURCES[id]).toMatchObject({ kind: 'thermal', mixKind: 'power', throttleable: true });
      expect(isElectric(id)).toBe(true);
      expect(isBeam(id)).toBe(false);
    }
    expect(isElectric('reactor')).toBe(false);
    expect(propellantsFor('resistojet')).toEqual(['rj-hydrazine', 'rj-ammonia', 'rj-hydrogen', 'rj-water']);
    expect(propellantsFor('arcjet')).toEqual(['aj-hydrazine', 'aj-ammonia', 'aj-hydrogen']);
    expect(ENERGY_SOURCES.resistojet.coreTempLimit).toBe(2400);
    expect(ENERGY_SOURCES.arcjet.coreTempLimit).toBe(6000);
    expect(propellantsFor('reactor')).toContain('ntr-ammonia');
  });

  it('may be far smaller than any other engine', () => {
    const r = rangesFor('arcjet');
    expect(r.throatDia.min).toBe(0.0003);
    expect(r.chamberPressureBar.min).toBe(0.5);
    expect(rangesFor('combustion').throatDia.min).toBe(0.02);
    const small = arcjet({ throatDia: 0.0004, chamberPressureBar: 0.7 });
    expect(small.throatDia).toBe(0.0004);
    expect(small.chamberPressureBar).toBe(0.7);
    expect(sanitize({ ...small, energy: 'combustion', propellant: 'kerolox' }).throatDia).toBe(0.02);
  });

  it('start as a small engine that runs within its limits', () => {
    for (const cfg of [arcjet(), resistojet()]) {
      expect(cfg.throatDia).toBeLessThan(0.002);
      const r = simulate(cfg, space);
      expect(r.failure, cfg.energy).toBeNull();
      expect(r.limits.heating, cfg.energy).toBeLessThan(0.9);
      expect(r.limits.structural, cfg.energy).toBeLessThan(0.9);
      expect(r.limits.instability, cfg.energy).toBeLessThan(0.1);
      expect(r.thrust, cfg.energy).toBeGreaterThan(0.01);
      expect(r.thrust, cfg.energy).toBeLessThan(5);
    }
  });
});

describe('gas heated by electrical power', () => {
  it('takes up exactly the share of the power that reaches it', () => {
    for (const cfg of [arcjet(), arcjet({ powerKW: 1 }), resistojet(), resistojet({ propellant: 'rj-ammonia', powerKW: 0.5 })]) {
      const r = simulate(cfg, space);
      expect(r.failure, cfg.propellant).toBeNull();
      const heat = ENERGY_SOURCES[cfg.energy].heatingShare! * cfg.powerKW * 1000;
      const q = heat / r.massFlow;
      // The same energy per kilogram, solved afresh, reaches the temperature the engine reports.
      const again = solveHeated(PROPELLANTS[cfg.propellant].fluid!, q, cfg.chamberPressureBar, r.expansionRatio);
      expect(again.ok, cfg.propellant).toBe(true);
      expect(Math.abs(again.tc - r.electric!.heatedTo!) / again.tc, cfg.propellant).toBeLessThan(0.01);
      expect(r.tc).toBe(r.electric!.heatedTo);
      expect(r.electric!.power).toBeCloseTo(cfg.powerKW * 1000, 6);
    }
  });

  it('runs hotter and more efficiently on more power, through less flow', () => {
    let last = simulate(arcjet({ powerKW: 0.5 }), space);
    for (const powerKW of [1, 1.5, 2]) {
      const now = simulate(arcjet({ powerKW }), space);
      expect(now.failure, `${powerKW} kW`).toBeNull();
      expect(now.tc).toBeGreaterThan(last.tc);
      expect(now.ispVacuum).toBeGreaterThan(last.ispVacuum);
      expect(now.massFlow).toBeLessThan(last.massFlow);
      last = now;
    }
  });

  it('holds its temperature when throttled: power and flow come down together', () => {
    const cfg = arcjet();
    const full = simulate(cfg, space);
    const half = simulate(cfg, { altitudeKm: 100, throttle: 0.5 });
    // Not exactly: at half the pressure a little more of the gas is torn into atoms, which takes heat.
    expect(Math.abs(half.tc - full.tc) / full.tc).toBeLessThan(0.06);
    expect(half.electric!.power).toBeCloseTo(full.electric!.power / 2, 6);
    expect(half.thrust).toBeLessThan(0.6 * full.thrust);
  });

  it('reports how much of the power becomes thrust', () => {
    for (const cfg of [arcjet(), resistojet(), arcjet({ propellant: 'aj-hydrogen', powerKW: 3 })]) {
      const r = simulate(cfg, space);
      const e = r.electric!.thrustEfficiency;
      expect(e).toBeCloseTo(r.thrust ** 2 / (2 * r.massFlow * r.electric!.power), 9);
      expect(e).toBeGreaterThan(0.05);
    }
    // A propellant with no heat of its own cannot put more into its jet than the arc gave it.
    const h2 = simulate(arcjet({ propellant: 'aj-hydrogen', powerKW: 3 }), space);
    expect(h2.failure).toBeNull();
    expect(h2.electric!.thrustEfficiency).toBeLessThan(ENERGY_SOURCES.arcjet.heatingShare!);
  });

  it('fails by overheating when given far too much power for its flow', () => {
    const cooked = simulate(arcjet({ powerKW: 100 }), space);
    expect(cooked.failure).toBe('meltdown');
    expect(simulate(resistojet({ powerKW: 100 }), space).failure).toBe('meltdown');
    for (const v of Object.values(cooked.limits)) expect(Number.isFinite(v)).toBe(true);
    expect(Number.isFinite(cooked.thrust)).toBe(true);
  });

  it('will not start on too little power to boil its propellant, and is not destroyed by it', () => {
    const wet = simulate(resistojet({ propellant: 'rj-water', powerKW: 0.05, throatDia: 0.002, chamberPressureBar: 4 }), space);
    expect(wet.failure).toBe('underpowered');
    expect(destroys('underpowered')).toBe(false);
    expect(wet.settled).toBe(false);
  });

  it('runs hydrazine on almost no power, on the heat of its own breakdown', () => {
    const r = simulate(resistojet({ powerKW: 0.05, throatDia: 0.002 }), space);
    expect(r.failure).toBeNull();
    expect(r.tc).toBeGreaterThan(700);
    expect(r.notes.join(' ')).not.toMatch(/adding little/);
  });

  it('says so when the heater is adding little', () => {
    // Enough to boil ammonia, not enough to make it hot.
    let found = false;
    for (const powerKW of [0.4, 0.45, 0.5, 0.55, 0.6]) {
      const r = simulate(resistojet({ propellant: 'rj-ammonia', powerKW }), space);
      if (r.failure === null && r.tc < 700) {
        expect(r.notes.join(' ')).toMatch(/adding little/);
        found = true;
      }
    }
    expect(found).toBe(true);
  });

  it('gives finite figures for every propellant at the starter engine', () => {
    for (const energy of ['resistojet', 'arcjet'] as const) {
      for (const propellant of propellantsFor(energy)) {
        const cfg = withPropellant(energy === 'arcjet' ? arcjet() : resistojet(), propellant as PropellantId);
        const r = simulate(cfg, space);
        for (const [k, v] of Object.entries(r)) if (typeof v === 'number') expect(Number.isFinite(v), `${propellant} ${k}`).toBe(true);
        for (const v of Object.values(r.electric!)) expect(Number.isFinite(v), propellant).toBe(true);
      }
    }
  });
});

describe('swapping to and from a heated-gas electric source', () => {
  it('goes from a big burning engine to an arcjet and back without breaking anything', () => {
    const big = sanitize({ ...starterEngine(), throatDia: 2, chamberDia: 4, exitDia: 8 });
    const small = withEnergy({ ...big, presetId: 'merlin-1d' }, 'arcjet');
    expect(small.energy).toBe('arcjet');
    // Nothing of the example is left, so it is not that example modified.
    expect(small.presetId).toBeNull();
    expect(small.propellant).toBe('aj-hydrazine');
    expect(simulate(small, space).failure).toBeNull();
    const back = withEnergy(small, 'combustion');
    expect(back.energy).toBe('combustion');
    expect(withEnergy({ ...small, presetId: 'merlin-1d' }, 'combustion').presetId).toBeNull();
    expect(back.throatDia).toBeGreaterThanOrEqual(0.02);
    expect(simulate(back, space).failure).toBeNull();
    const nuclear = withEnergy(small, 'reactor');
    expect(nuclear.energy).toBe('reactor');
    expect(simulate(nuclear, space).failure).toBeNull();
  });

  it('keeps the size and power when the propellant changes', () => {
    const a = arcjet();
    const b = withPropellant(a, 'aj-ammonia');
    expect(b).toMatchObject({ throatDia: a.throatDia, chamberPressureBar: a.chamberPressureBar, powerKW: a.powerKW, propellant: 'aj-ammonia' });
  });

  it('leaves every other source without electric figures', () => {
    expect(simulate(starterEngine(), space).electric).toBeUndefined();
  });
});

describe('the MR-510 arcjet example', () => {
  const p = getPreset('mr-510')!;
  const r = simulate(p.config, space);

  it('gives its published thrust and efficiency on its published power', () => {
    expect(p.config).toMatchObject({ energy: 'arcjet', propellant: 'aj-hydrazine', powerKW: 2 });
    expect(Math.abs(r.thrust - 0.258) / 0.258).toBeLessThan(0.02);
    expect(Math.abs(r.ispVacuum - 585) / 585).toBeLessThan(0.03);
    // The maker quotes 39 to 40% of the power ending up as thrust.
    expect(r.electric!.thrustEfficiency).toBeGreaterThan(0.33);
    expect(r.electric!.thrustEfficiency).toBeLessThan(0.42);
  });

  it('runs well inside its limits, with the arc the nearest of them', () => {
    expect(r.failure).toBeNull();
    expect(r.limits.heating).toBeGreaterThan(0.3);
    expect(r.limits.heating).toBeLessThan(0.9);
    expect(r.limits.structural).toBeLessThan(0.5);
  });

  it('has a throat well under a millimetre', () => {
    expect(p.config.throatDia).toBeGreaterThan(0.0003);
    expect(p.config.throatDia).toBeLessThan(0.001);
  });
});

describe('the arcjet against flown and tested arcjets it was not tuned to', () => {
  const base = getPreset('mr-510')!.config;
  /**
   * An arcjet of `kw` on `propellant` with `mgPerS` through it, on a tested thruster's own throat
   * and nozzle exit (mm) and cone half angle. The chamber pressure is whatever passes that flow.
   */
  const thruster = (propellant: 'aj-ammonia' | 'aj-hydrogen', kw: number, mgPerS: number, throat: number, exit: number, cone: number, regenCooled = false) => {
    const d = throat / 1000;
    const run = (pc: number) =>
      simulate({
        ...base, presetId: null, propellant, powerKW: kw, chamberPressureBar: pc, regenCooled,
        exhaust: 'cone', coneAngleDeg: cone, throatDia: d, exitDia: exit / 1000, chamberDia: 2.236 * d, chamberLen: 5 * d, wall: 0.01,
      }, space);
    let lo = 0.05;
    let hi = 40;
    for (let i = 0; i < 22; i++) {
      const mid = Math.sqrt(lo * hi);
      if (run(mid).massFlow < mgPerS * 1e-6) lo = mid;
      else hi = mid;
    }
    return run(Math.sqrt(lo * hi));
  };

  it('comes within 4% of the ESEX ammonia arcjet: 26 kW, 1.88 N, 800 s', () => {
    // L3Harris electric propulsion data sheet: 1,880 mN, 800 s, 26 kW, 27%; so 240 mg/s.
    // The nozzle is as an Air Force paper gives it for its 26 kW ammonia arcjet (2.54 mm throat,
    // 25.4 mm exit, 19 degrees). Not confirmed to be the flight thruster's.
    const r = thruster('aj-ammonia', 26, 239.6, 2.54, 25.4, 19);
    expect(Math.abs(r.ispVacuum - 800) / 800).toBeLessThan(0.04);
    expect(Math.abs(r.thrust - 1.88) / 1.88).toBeLessThan(0.04);
    expect(r.failure).toBeNull();
  });

  it('comes within 4% of a 30 kW hydrogen arcjet cooled as the model\'s is: Avco\'s R-1, 940 s', () => {
    // NASA TM-105340, Tables I and II: 3.81 mm constrictor, 12.2 mm exit (area ratio 10), 7 degrees,
    // 250 mg/s. Avco gave 1,000 s at 42%, with a correction for the test chamber's pressure;
    // NASA gives the measurement without it as 940 s at 36%.
    const r = thruster('aj-hydrogen', 30, 250, 3.81, 12.2, 7);
    expect(Math.abs(r.ispVacuum - 940) / 940).toBeLessThan(0.04);
    expect(r.failure).toBeNull();
  });

  it('reads Avco\'s endurance thruster 12% low as a plain arcjet, and 7% low with its regenerative cooling', () => {
    // The R-4 Mod 1 (4.44 mm constrictor, 11.5 mm exit, 7 degrees): 1,010 s at 41%, perhaps with
    // the same correction. It read within 1% while it was compared on a nozzle of area ratio 100,
    // where its own is 6.7.
    const plain = thruster('aj-hydrogen', 30, 250, 4.44, 11.5, 7).ispVacuum / 1010 - 1;
    expect(plain).toBeLessThan(-0.08);
    expect(plain).toBeGreaterThan(-0.15);
    const regen = thruster('aj-hydrogen', 30, 250, 4.44, 11.5, 7, true).ispVacuum / 1010 - 1;
    expect(regen).toBeLessThan(-0.03);
    expect(regen).toBeGreaterThan(-0.1);
  });

  // NASA built and tested a regeneratively cooled 30 kW hydrogen arcjet in 1993 (Haag, Table V):
  // a 4.75 mm throat, a 15-degree cone of area ratio 60. Power (kW), flow (mg/s), measured Isp (s).
  const regenerative: [number, number, number][] = [
    [17.63, 182, 927], [26.14, 256, 978], [30.12, 268, 1001], [32.49, 295, 998], [33.25, 321, 972],
    [29.24, 323, 927], [17.38, 324, 724], [19.92, 324, 777], [30.13, 333, 918], [30.17, 333, 925],
    [19.04, 334, 733], [26.19, 348, 854], [28.82, 348, 889], [33.25, 348, 940],
  ];
  const haag = (kw: number, flow: number, regenCooled: boolean) => thruster('aj-hydrogen', kw, flow, 4.75, 4.75 * Math.sqrt(60), 15, regenCooled).ispVacuum;

  it('comes within 2.5% of all fourteen points measured on a regeneratively cooled arcjet', () => {
    for (const [kw, flow, isp] of regenerative) {
      expect(Math.abs(haag(kw, flow, true) / isp - 1), `${kw} kW at ${flow} mg/s`).toBeLessThan(0.025);
    }
  }, 60_000);

  it('reads every one of them 4 to 9% low as a plain arcjet', () => {
    for (const [kw, flow, isp] of regenerative) {
      const m = haag(kw, flow, false) / isp - 1;
      expect(m, `${kw} kW at ${flow} mg/s`).toBeLessThan(-0.04);
      expect(m, `${kw} kW at ${flow} mg/s`).toBeGreaterThan(-0.09);
    }
  }, 60_000);
});

describe('regenerative cooling as a setting', () => {
  it('is off for every example and for an engine just started', () => {
    for (const id of ['merlin-1d', 'mr-502', 'mr-510', 'nstar']) expect(getPreset(id)!.config.regenCooled, id).toBe(false);
    expect(starterEngine().regenCooled).toBe(false);
    expect(arcjet().regenCooled).toBe(false);
  });

  it('is kept as true or false whatever it is handed', () => {
    expect(sanitize({ ...arcjet(), regenCooled: true }).regenCooled).toBe(true);
    expect(sanitize({ ...arcjet(), regenCooled: 'yes' as never }).regenCooled).toBe(false);
    expect(sanitize({ ...arcjet(), regenCooled: undefined as never }).regenCooled).toBe(false);
  });

  it('gives an arcjet back a share of the heat its nozzle soaked up, for a faster exhaust on the same power', () => {
    for (const propellant of ['aj-hydrogen', 'aj-ammonia', 'aj-hydrazine'] as const) {
      const cfg = arcjet({ propellant });
      const plain = simulate(cfg, space);
      const regen = simulate({ ...cfg, regenCooled: true }, space);
      expect(regen.ispVacuum / plain.ispVacuum, propellant).toBeGreaterThan(1.02);
      expect(regen.ispVacuum / plain.ispVacuum, propellant).toBeLessThan(1.12);
      expect(regen.tc, propellant).toBeGreaterThan(plain.tc);
    }
    expect(ENERGY_SOURCES.arcjet.regenRecovers).toBe(0.15);
  });

  it('does nothing to an engine with no arc', () => {
    expect(ENERGY_SOURCES.resistojet.regenRecovers).toBeUndefined();
    const heater = getPreset('mr-502')!.config;
    expect(simulate({ ...heater, regenCooled: true }, space).ispVacuum).toBe(simulate(heater, space).ispVacuum);
    const merlin = getPreset('merlin-1d')!.config;
    expect(simulate({ ...merlin, regenCooled: true }, space).thrust).toBe(simulate(merlin, space).thrust);
  });
});

describe('friction in a nozzle a millimetre across', () => {
  it('costs the small resistojet example several percent, and a big engine nothing', () => {
    const merlin = simulate(getPreset('merlin-1d')!.config, space);
    expect(merlin.throatReynolds).toBeGreaterThan(1e6);
    expect(merlin.nozzleEff).toBeCloseTo(0.9775, 3);
    const resisto = simulate(getPreset('mr-502')!.config, space);
    expect(resisto.throatReynolds).toBeGreaterThan(2000);
    expect(resisto.throatReynolds).toBeLessThan(20000);
    expect(resisto.nozzleEff).toBeGreaterThan(0.9);
    expect(resisto.nozzleEff).toBeLessThan(0.96);
    const arc = simulate(getPreset('mr-510')!.config, space);
    expect(arc.throatReynolds).toBeGreaterThan(300);
    expect(arc.throatReynolds).toBeLessThan(3000);
  });

  it('charges the arcjet its share was fitted to nothing more: that share holds its friction', () => {
    expect(ENERGY_SOURCES.resistojet.frictionFittedAt).toBeUndefined();
    const arc = simulate(getPreset('mr-510')!.config, space);
    const merlin = simulate(getPreset('merlin-1d')!.config, space);
    // The Reynolds number is for the cool layer of gas at the wall, not the arc's core.
    expect(Math.abs(arc.throatReynolds / ENERGY_SOURCES.arcjet.frictionFittedAt! - 1)).toBeLessThan(0.05);
    expect(Math.abs(arc.nozzleEff / merlin.nozzleEff - 1)).toBeLessThan(0.003);
  });

  it('charges an arcjet more when it is throttled down or built smaller, and a little less built bigger', () => {
    const cfg = getPreset('mr-510')!.config;
    const full = simulate(cfg, space);
    const low = simulate(cfg, { altitudeKm: 100, throttle: 0.5 });
    expect(low.throatReynolds).toBeLessThan(full.throatReynolds);
    expect(low.nozzleEff).toBeLessThan(full.nozzleEff - 0.01);
    const sized = (k: number) =>
      simulate({ ...cfg, presetId: null, powerKW: cfg.powerKW * k * k, throatDia: cfg.throatDia * k, exitDia: cfg.exitDia * k, chamberDia: cfg.chamberDia * k, chamberLen: cfg.chamberLen * k }, space);
    const half = sized(0.5);
    const triple = sized(3);
    expect(half.nozzleEff).toBeLessThan(full.nozzleEff - 0.01);
    expect(half.ispVacuum).toBeLessThan(full.ispVacuum);
    expect(triple.nozzleEff).toBeGreaterThan(full.nozzleEff + 0.01);
    // Never more than the friction the fitted share was holding: about 7%.
    expect(triple.nozzleEff).toBeLessThan(full.nozzleEff * 1.08);
  });

  it('costs more the less flow there is through the same nozzle', () => {
    const cfg = getPreset('mr-502')!.config;
    const full = simulate(cfg, space);
    const low = simulate(cfg, { altitudeKm: 100, throttle: 0.4 });
    expect(low.throatReynolds).toBeLessThan(full.throatReynolds);
    expect(low.nozzleEff).toBeLessThan(full.nozzleEff);
  });

  it('charges nothing with no nozzle to rub against', () => {
    const bare = simulate(withExhaust(getPreset('mr-502')!.config, 'none'), space);
    expect(bare.nozzleEff).toBeCloseTo(0.99, 6);
  });
});

describe('a hydrogen arcjet against NASA\'s measurements', () => {
  const base = getPreset('mr-510')!.config;
  /** A tested thruster: throat and nozzle exit (mm) and the cone's half angle, as its report gives them. */
  interface Thruster { throat: number; exit: number; cone: number }
  // NASA TM-105340, Tables VIII, XI and XII, and Haag's 1993 paper, Table I.
  const insert1: Thruster = { throat: 0.61, exit: 0.61 * Math.sqrt(240), cone: 20 };   // NASA's 1 to 4 kW thruster, nozzle insert 1
  const plasmadyne: Thruster = { throat: 0.89, exit: 6.3, cone: 20 };                  // the 1963 endurance thruster: area ratio 50
  const nozzleB: Thruster = { throat: 1.78, exit: 1.78 * Math.sqrt(270), cone: 20 };   // NASA's 30 kW thruster, nozzle B
  const giannini: Thruster = { throat: 4.75, exit: 24.6, cone: 15 };                   // Haag's radiation-cooled replica: area ratio 27

  /**
   * Vacuum Isp of that thruster on `kw` with `mgPerS` of hydrogen through it. The throat is the
   * thruster's own, so the chamber pressure is whatever passes that flow: under 1 bar for the
   * largest throat, over 4 for the smallest.
   */
  const ispOf = (t: Thruster, kw: number, mgPerS: number) => {
    const d = t.throat / 1000;
    const run = (pc: number) =>
      simulate({
        ...base, presetId: null, propellant: 'aj-hydrogen', powerKW: kw, chamberPressureBar: pc,
        exhaust: 'cone', coneAngleDeg: t.cone, throatDia: d, exitDia: t.exit / 1000, chamberDia: 2.236 * d, chamberLen: 5 * d, wall: 0.01,
      }, space);
    let lo = 0.05;
    let hi = 40;
    for (let i = 0; i < 22; i++) {
      const mid = Math.sqrt(lo * hi);
      if (run(mid).massFlow < mgPerS * 1e-6) lo = mid;
      else hi = mid;
    }
    return run(Math.sqrt(lo * hi)).ispVacuum;
  };

  // Power (kW), hydrogen flow (mg/s) and measured Isp (s), from the tables of NASA TM-104533
  // (1 to 4 kW), TM-105143 (5 to 40 kW), TM-105340 and Haag's 1993 tests of 30 kW thrusters.
  const measured: [Thruster, number, number, number][] = [
    [insert1, 1.09, 21.2, 662], [insert1, 1.01, 16.1, 719], [insert1, 1.99, 21.2, 878], [insert1, 1.13, 11.2, 864],
    [insert1, 2.0, 16.1, 973], [insert1, 3.14, 21.2, 1071], [insert1, 4.14, 21.2, 1213], [insert1, 3.5, 16.1, 1237],
    [plasmadyne, 2.0, 14.5, 935],
    [nozzleB, 13.68, 91.5, 1045], [nozzleB, 22.9, 91.5, 1303], [nozzleB, 31.14, 91.5, 1460],
    [giannini, 19.65, 324, 727], [giannini, 30.41, 268, 953], [giannini, 29.69, 168, 1084],
  ];

  it('comes within 4.5% of fifteen measured points, each on its own throat, nozzle and pressure', () => {
    const miss = measured.map(([t, kw, flow, isp]) => {
      const m = ispOf(t, kw, flow) / isp - 1;
      expect(Math.abs(m), `${kw} kW at ${flow} mg/s`).toBeLessThan(0.045);
      return m;
    });
    expect(Math.abs(miss.reduce((a, b) => a + b, 0) / miss.length)).toBeLessThan(0.02);
  }, 60_000);

  it('reads right the two that read 6 to 7% high while they were given a longer nozzle than they had', () => {
    // Plasmadyne's nozzle has an area ratio of 50 and Haag's replica 27. Both were compared at 100.
    expect(Math.abs(ispOf(plasmadyne, 2.0, 14.5) / 935 - 1)).toBeLessThan(0.04);
    expect(Math.abs(ispOf(giannini, 29.69, 168) / 1084 - 1)).toBeLessThan(0.04);
    // The nozzle they were wrongly given is worth several percent.
    const long: Thruster = { ...giannini, exit: giannini.throat * 10, cone: 20 };
    expect(ispOf(long, 29.69, 168) / ispOf(giannini, 29.69, 168)).toBeGreaterThan(1.03);
  });

  it('still reads one point 5 to 8% high: the smallest insert at its lowest flow, pushed hard', () => {
    // NASA's report notes the arc was unsteady at this flow. Its neighbours read right.
    const m = ispOf(insert1, 1.91, 11.2) / 1014 - 1;
    expect(m).toBeGreaterThan(0.03);
    expect(m).toBeLessThan(0.08);
  });

  it('takes hydrogen to pair up again in the nozzle more readily than other gases', () => {
    // The four run hardest (195 to 340 MJ for each kilogram) read 7 to 8% low at the usual figure.
    expect(PROPELLANTS['aj-hydrogen'].nozzleLag).toBe(0.2);
    expect(PROPELLANTS['aj-ammonia'].nozzleLag).toBeUndefined();
    expect(PROPELLANTS['rj-hydrogen'].nozzleLag).toBeUndefined();
  });

  it('leaves the other arcjet propellants their own share of the power', () => {
    expect(PROPELLANTS['aj-hydrogen'].heatingShare).toBe(0.48);
    expect(PROPELLANTS['aj-hydrazine'].heatingShare).toBeUndefined();
    expect(PROPELLANTS['aj-ammonia'].heatingShare).toBeUndefined();
    expect(PROPELLANTS['rj-hydrogen'].heatingShare).toBeUndefined();
  });
});

describe('picking another propellant for a heated-gas engine (final review)', () => {
  it('gives an engine that starts: the power is raised to what the new propellant needs to boil', () => {
    for (const energy of ['resistojet', 'arcjet'] as const) {
      const from = energy === 'arcjet' ? arcjet() : resistojet();
      for (const propellant of propellantsFor(energy)) {
        const next = withPropellant(from, propellant as PropellantId);
        const r = simulate(next, space);
        expect(r.failure, `${energy} ${propellant}`).toBeNull();
        expect(next.powerKW, `${energy} ${propellant}`).toBeGreaterThanOrEqual(from.powerKW);
        expect(next.throatDia).toBe(from.throatDia);
      }
    }
  });

  it('leaves the power alone where the engine already runs, or where no power in range would start it', () => {
    const a = arcjet();
    expect(withPropellant(a, 'aj-ammonia').powerKW).toBe(a.powerKW);
    // A throat a thousand times the area: no power on the slider boils that much water.
    const flood = resistojet({ throatDia: 0.03, chamberDia: 0.1, exitDia: 0.3 });
    expect(withPropellant(flood, 'rj-water').powerKW).toBe(flood.powerKW);
  });
});

describe('picking another propellant at a low chamber pressure (final review, other worlds)', () => {
  it('still raises the power to what the new propellant needs, though sea-level air would hold such an engine back', () => {
    // A resistojet on ammonia at 1.5 bar: sea-level air holds it back whatever its power.
    const low = resistojet({ propellant: 'rj-ammonia', chamberPressureBar: 1.5, powerKW: 0.18 });
    expect(simulate(low, { altitudeKm: 0, throttle: 1 }).failure).toBe('backpressure');
    // Unchanged, water would not boil on that power; the swap gives it what it needs.
    expect(simulate(sanitize({ ...low, propellant: 'rj-water' }), space).failure).toBe('underpowered');
    const water = withPropellant(low, 'rj-water');
    expect(water.powerKW).toBeGreaterThan(low.powerKW);
    expect(simulate(water, space).failure).toBeNull();
  });

  it('holds the MR-510 back at sea level once it is throttled right down, as the air would', () => {
    const mr = getPreset('mr-510')!.config;
    expect(simulate(mr, { altitudeKm: 0, throttle: 1 }).failure).toBeNull();
    expect(simulate(mr, { altitudeKm: 0, throttle: 0.4 }).failure).toBe('backpressure');
    expect(simulate(mr, { altitudeKm: 100, throttle: 0.4 }).failure).toBeNull();
  });
});

describe('the MR-502 resistojet example (sources check)', () => {
  const p = getPreset('mr-502')!;
  const r = simulate(p.config, space);

  it('gives its published 0.8 N at 303 s on 885 W, on a heating share from the measured range', () => {
    expect(p.config).toMatchObject({ energy: 'resistojet', propellant: 'rj-hydrazine', powerKW: 0.885 });
    expect(Math.abs(r.thrust - 0.8) / 0.8).toBeLessThan(0.02);
    expect(Math.abs(r.ispVacuum - 303) / 303).toBeLessThan(0.05);
    // TRW worked out 78 to 89% for its own heaters (NASA CR-174763).
    expect(ENERGY_SOURCES.resistojet.heatingShare).toBe(0.88);
  });

  it('runs inside its limits, with the heater the nearest of them', () => {
    expect(r.failure).toBeNull();
    expect(r.limits.heating).toBeGreaterThan(0.4);
    expect(r.limits.heating).toBeLessThan(0.9);
  });
});
