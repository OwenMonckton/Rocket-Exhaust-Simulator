import { describe, expect, it } from 'vitest';
import { cStar, exitVelocity, machFromAreaRatio, pressureRatio } from '../nozzle';
import { mixtureOf } from './ingredients';
import { frozenFlow, rocket } from './rocket';
import { R_UNIVERSAL, REACTANTS } from './thermo';
import { mixtureFrom } from './equilibrium';
import {
  DROPLET_LOSS, NOZZLE_LAG, chemCacheSize, clearChemCache, fitGas, pairRange, solveFluid, solveHeated, solvePair, type SolvedGas,
} from './pair';

const G0 = 9.80665;
const relErr = (got: number, want: number) => Math.abs(got - want) / Math.abs(want);

/** c* and vacuum Isp (m/s) of the fitted gas, worked as `simulate` does with every efficiency at 1. */
function simulator(gas: SolvedGas, eps: number) {
  const g = gas.gamma;
  const R = 8314.46 / gas.molarMass;
  const cs = cStar(g, R, gas.tc);
  const mach = machFromAreaRatio(eps, g);
  // Vacuum thrust over mass flow: ve + pe·ae/ṁ, with ṁ = pc·at/c*.
  const isp = exitVelocity(mach, g, R, gas.tc) + eps * pressureRatio(mach, g) * cs;
  return { cStar: cs, ispVac: isp };
}

describe('a real nozzle, between the two extremes', () => {
  // Equilibrium flow lets every reaction keep up with the falling temperature, and frozen flow
  // lets none. A real nozzle is somewhere between, so the figures are taken half way.
  const cases = [['rp1', 'lox', 2.36, 70, 16], ['h2', 'lox', 6, 70, 16], ['udmh', 'n2o4', 2.6, 100, 40]] as const;

  it('takes the efficiency and the exit pressure half way from equilibrium to frozen', () => {
    expect(NOZZLE_LAG).toBe(0.5);
    for (const [fuel, ox, of, pc, eps] of cases) {
      const mix = mixtureOf(fuel, ox, of);
      const r = rocket(mix, { kind: 'hp', h: mix.h0, pBar: pc }, eps);
      const f = frozenFlow(r.chamber, eps);
      const gas = solvePair(fuel, ox, of, pc, eps);
      expect(relErr(gas.ispVac, 0.5 * (r.ispVac + f.ispVac)), `${fuel} Isp`).toBeLessThan(1e-9);
      expect(relErr(gas.pExitBar, 0.5 * (r.pExitBar + f.pExitBar)), `${fuel} exit pressure`).toBeLessThan(1e-9);
      // 2 to 3% below what a perfect nozzle would give.
      expect(gas.ispVac / r.ispVac).toBeGreaterThan(0.96);
      expect(gas.ispVac / r.ispVac).toBeLessThan(0.99);
    }
  });

  it('fits the simple gas to the exit pressure, so that a jet leaves the wall where it should', () => {
    for (const [fuel, ox, of, pc, eps] of cases) {
      const gas = solvePair(fuel, ox, of, pc, eps);
      const mach = machFromAreaRatio(eps, gas.gamma);
      expect(relErr(pc * pressureRatio(mach, gas.gamma), gas.pExitBar), `${fuel} exit pressure`).toBeLessThan(0.001);
      // One gas cannot carry the pressure and the efficiency both, but it comes within about a percent.
      expect(Math.abs(gas.ispScale - 1), `${fuel} scale`).toBeLessThan(0.015);
      expect(relErr(simulator(gas, eps).ispVac * gas.ispScale, gas.ispVac), `${fuel} Isp`).toBeLessThan(1e-6);
    }
  });

  it('changes nothing for a gas with nothing to react', () => {
    const gas = solveFluid('He', 2000, 20, 30);
    const mix = mixtureFrom([{ reactant: REACTANTS.He, massFraction: 1 }]);
    const r = rocket(mix, { kind: 'tp', t: 2000, pBar: 20 }, 30);
    expect(relErr(gas.ispVac, r.ispVac)).toBeLessThan(0.001);
    expect(relErr(gas.gamma, 5 / 3)).toBeLessThan(0.005);
  });
});

describe('solvePair: the fitted gas', () => {
  it('reproduces the solver through the simulator\'s maths', () => {
    for (const [fuel, ox, of, pc, eps] of [['h2', 'lox', 5.88, 32.75, 280], ['mmh', 'n2o4', 2.0, 17.237, 50]] as const) {
      const gas = solvePair(fuel, ox, of, pc, eps);
      expect(gas.ok).toBe(true);
      const sim = simulator(gas, eps);
      expect(relErr(sim.cStar, gas.cStar), `${fuel} c*`).toBeLessThan(0.005);
      // The gas is fitted to the exit pressure; the scale carries what is left of the Isp.
      expect(relErr(sim.ispVac * gas.ispScale, gas.ispVac), `${fuel} Isp`).toBeLessThan(1e-6);
      expect(Math.abs(gas.ispScale - 1), `${fuel} scale`).toBeLessThan(0.025);
    }
  });

  it('finds a simple gas again from its own exit pressure', () => {
    const g = 1.2;
    const R = 8314.46 / 22;
    for (const eps of [5, 40, 280]) {
      const mach = machFromAreaRatio(eps, g);
      const fit = fitGas(3400, cStar(g, R, 3400), pressureRatio(mach, g), eps);
      expect(Math.abs(fit.gamma - g), `gamma at ${eps}`).toBeLessThan(1e-6);
      expect(Math.abs(fit.molarMass - 22), `molar mass at ${eps}`).toBeLessThan(1e-3);
    }
  });

  it('takes the droplet loss off the vacuum Isp', () => {
    const of = pairRange('al-slurry', 'lox').ofDefault;
    clearChemCache(); // a cold solve, to compare with a cold rocket
    const gas = solvePair('al-slurry', 'lox', of, 70, 40);
    expect(gas.ok).toBe(true);
    expect(gas.condensedShare).toBeGreaterThan(0.1);
    const mix = mixtureOf('al-slurry', 'lox', of);
    const r = rocket(mix, { kind: 'hp', h: mix.h0, pBar: 70 }, 40);
    expect(gas.condensedShare).toBe(r.exit.condensedMassFraction);
    expect(DROPLET_LOSS).toBe(0.105);
    const real = 0.5 * (r.ispVac + frozenFlow(r.chamber, 40).ispVac);
    expect(relErr(gas.ispVac, real * (1 - 0.105 * gas.condensedShare))).toBeLessThan(1e-9);
  });

  it('reads out the exhaust make-up', () => {
    const { exhaust } = solvePair('h2', 'lox', 6, 70, 40);
    expect(exhaust[0].name).toBe('H2O');
    expect(exhaust[0].share).toBeGreaterThan(0.6);
    expect(exhaust.length).toBeLessThanOrEqual(6);
    for (let k = 1; k < exhaust.length; k++) expect(exhaust[k].share).toBeLessThanOrEqual(exhaust[k - 1].share);
    for (const e of exhaust) expect(e.share).toBeGreaterThanOrEqual(0.005);
  });

  it('fits small nozzles too', () => {
    for (const eps of [1.1025, 2]) {
      const gas = solvePair('rp1', 'lox', 2.5, 70, eps);
      expect(gas.ok, `ok at ${eps}`).toBe(true);
      expect(gas.gamma, `gamma at ${eps}`).toBeGreaterThan(1.05);
      expect(gas.gamma, `gamma at ${eps}`).toBeLessThan(1.4);
      expect(relErr(simulator(gas, eps).cStar, gas.cStar), `c* at ${eps}`).toBeLessThan(0.005);
    }
  });

  it('ends at the throat at area ratio 1, with the solver\'s own throat-plane Isp', () => {
    // The throat as a full nozzle's solve finds it: speed from the drop in heat content, and the
    // pressure term per unit mass flow.
    const mix = mixtureOf('rp1', 'lox', 2.5);
    const r = rocket(mix, { kind: 'hp', h: mix.h0, pBar: 70 }, 40);
    expect(r.ok).toBe(true);
    const u = Math.sqrt(2 * (r.chamber.h - r.throat.h));
    const throatIsp = u + (r.throat.n * R_UNIVERSAL * r.throat.t) / u;
    const gas = solvePair('rp1', 'lox', 2.5, 70, 1);
    expect(gas.ok).toBe(true);
    expect(relErr(gas.cStar, r.cStar)).toBeLessThan(1e-3);
    // Through the simulator's maths, thrust scale and all.
    expect(relErr(simulator(gas, 1).ispVac * gas.ispScale, throatIsp)).toBeLessThan(0.01);
    const fluid = solveFluid('He', 2360, 30, 1);
    expect(fluid.ok).toBe(true);
    expect(fluid.ispVac).toBeLessThan(solveFluid('He', 2360, 30, 100).ispVac);
  });

  it('settles peroxide alone in a vacuum nozzle at a round 70 bar, as at 69', () => {
    // A cold first guess at the exit once settled on vapour below 200 K, where the true state is
    // warm with liquid water, and the solve gave up.
    clearChemCache();
    const at69 = solvePair('htp90-mono', 'none', 0, 69, 100);
    clearChemCache();
    const at70 = solvePair('htp90-mono', 'none', 0, 70, 100);
    expect(at69.ok && at70.ok).toBe(true);
    expect(relErr(at70.ispVac, at69.ispVac)).toBeLessThan(0.002);
  });

  it('runs a monopropellant alone', () => {
    expect(pairRange('n2h4', 'none')).toEqual({ ofMin: 0, ofMax: 0, ofDefault: 0, ofPeak: 0 });
    const gas = solvePair('n2h4', 'none', 0, 20, 50);
    expect(gas.ok).toBe(true);
    expect(gas.tc).toBeGreaterThan(800);
    expect(gas.tc).toBeLessThan(1500);
  });

  it('says when it has no answer, with no NaN figures', () => {
    const bad = [
      solvePair('h2', 'lox', 6, NaN, 40), solvePair('h2', 'lox', NaN, 70, 40), solvePair('h2', 'lox', -1, 70, 40),
      solvePair('h2', 'lox', 6, -70, 40), solvePair('h2', 'lox', 6, 70, Infinity), solvePair('h2', 'lox', 6, 70, -3),
    ];
    for (const gas of bad) {
      expect(gas.ok).toBe(false);
      for (const v of [gas.tc, gas.gamma, gas.molarMass, gas.cStar, gas.ispVac, gas.condensedShare]) {
        expect(Number.isNaN(v)).toBe(false);
      }
    }
  });
});

describe('pairRange', () => {
  it('finds hydrogen and oxygen\'s mixtures', () => {
    const r = pairRange('h2', 'lox');
    expect(r.ofDefault).toBeGreaterThan(3.5);
    expect(r.ofDefault).toBeLessThan(5.5);
    expect(r.ofDefault).toBe(Math.round(r.ofDefault * 100) / 100);
    expect(r.ofPeak).toBeGreaterThan(7);
    expect(r.ofPeak).toBeLessThan(9);
    expect(r.ofMin).toBeLessThan(1);
    expect(r.ofMax).toBeGreaterThan(20);
    for (const of of [r.ofMin, r.ofMax]) {
      const gas = solvePair('h2', 'lox', of, 70, 40);
      expect(gas.ok && gas.tc < 800, `cold at ${of}`).toBe(true);
    }
  });

  it('holds kerosene at the fuel-rich end, where it never goes cold', () => {
    const r = pairRange('rp1', 'lox');
    expect(Math.abs(r.ofMin - r.ofDefault / 50)).toBeLessThan(0.01);
    const gas = solvePair('rp1', 'lox', r.ofMax, 70, 40);
    expect(gas.ok && gas.tc < 800).toBe(true);
  });
});

describe('pairRange: the ends of the slider', () => {
  it('keeps the hottest mixture on the slider and offers no ratio the solver rounds away', () => {
    for (const [f, o] of [['n2o-mono', 'lox'], ['htp90-mono', 'lox'], ['ch3no2', 'lox'], ['n2o-mono', 'o3'],
      ['htp90-mono', 'n2o'], ['c2n2', 'htp90'], ['c2n2', 'nf3'], ['c2n2', 'clf3']]) {
      const r = pairRange(f, o);
      expect(r.ofMin, `${f}/${o} ofMin`).toBeGreaterThanOrEqual(0.01);
      expect(r.ofPeak, `${f}/${o} ofPeak`).toBeGreaterThanOrEqual(r.ofMin);
      expect(r.ofPeak, `${f}/${o} ofPeak`).toBeLessThanOrEqual(r.ofMax);
      expect(r.ofDefault, `${f}/${o} ofDefault`).toBeGreaterThanOrEqual(r.ofMin);
      expect(r.ofDefault, `${f}/${o} ofDefault`).toBeLessThanOrEqual(r.ofMax);
      // A best mixture at the top of the scan is not the middle of a slider reaching 50 times past it.
      if (r.ofDefault >= 100) expect(r.ofMax, `${f}/${o} ofMax`).toBeLessThanOrEqual(100);
    }
  });

  it('ends on mixtures that settle from a cold start', () => {
    // Metal-heavy pairs once ended where only a solve walked in from a neighbouring mixture settled.
    for (const [f, o] of [['be', 'htp90'], ['al-slurry', 'lox'], ['al-slurry', 'clf3'], ['be', 'htp98'], ['li', 'lox']]) {
      clearChemCache();
      const r = pairRange(f, o);
      for (const of of [r.ofMin, 1.2 * r.ofMin, r.ofMax]) {
        clearChemCache();
        expect(solvePair(f, o, of, 70, 40).ok, `${f}/${o} at ${of}`).toBe(true);
      }
    }
  }, 60_000);
});

describe('pairRange: oxidisers that give off heat breaking down', () => {
  it('holds peroxide at fifty times the best mixture, where it still runs hot', () => {
    // Nitrous oxide, peroxide and MON-25 are hot at equilibrium on their own, so the oxidiser-rich
    // end never cools to a flame-out: the range stops at the hold, deliberately.
    const r = pairRange('rp1', 'htp90');
    expect(Math.abs(r.ofMax - 50 * r.ofDefault)).toBeLessThan(0.01);
    const gas = solvePair('rp1', 'htp90', r.ofMax, 70, 40);
    expect(gas.ok).toBe(true);
    expect(gas.tc).toBeGreaterThanOrEqual(800);
  });
});

describe('cold exits', () => {
  it('gives an answer for a hydrogen-rich pair in a big nozzle', () => {
    expect(solvePair('h2', 'lox', 1.0, 70, 40).ok).toBe(true);
    expect(solvePair('h2', 'lox', 0.5, 70, 40).ok).toBe(true); // exit near 110 K, frozen below 200 K
  });

  it('fits helium heated in a reactor as the perfect gas it is', () => {
    const gas = solveFluid('He', 2360, 30, 100);
    expect(gas.ok).toBe(true);
    expect(Math.abs(gas.gamma - 1.667)).toBeLessThan(0.01);
  });
});

describe('condensed products below their data', () => {
  // Every lithium and beryllium solid starts at 300 K in NASA's file, as most gases do; between the
  // 200 K floor and 300 K the coldest phase is extrapolated, as those gases are, and kept.
  it('keeps the oxide in an oxidiser-rich beryllium exhaust cooled below 300 K', () => {
    clearChemCache();
    const small = solvePair('be', 'lox', 28.1, 70, 198);
    const big = solvePair('be', 'lox', 28.1, 70, 300);
    expect(small.ok && big.ok).toBe(true);
    expect(big.ispVac).toBeGreaterThanOrEqual(small.ispVac);
    expect(big.condensedShare).toBeGreaterThan(0.05);
  });

  it('keeps the fluoride in an oxidiser-rich lithium exhaust cooled below 300 K', () => {
    clearChemCache();
    const small = solvePair('li', 'lf2', 124, 70, 3);
    const big = solvePair('li', 'lf2', 124, 70, 5);
    expect(small.ok && big.ok).toBe(true);
    expect(big.ispVac).toBeGreaterThanOrEqual(small.ispVac);
  });

  it('settles oxidiser-rich borane exhausts where boric oxide, its acids and ice are all kept', () => {
    // Below 300 K boric oxide, metaboric acid, boric acid and ice are all held, and any three of
    // them are made of the same two building blocks (B2O3 and H2O): together they made the matrix
    // singular and the solve run away.
    for (const [fuel, oxidiser, of, tc] of [
      ['b5h9', 'lox', 58.63, 992], ['b2h6', 'n2o4', 71.51, 1040], ['b5h9', 'n2o4', 65.66, 1058],
    ] as const) {
      clearChemCache();
      const gas = solvePair(fuel, oxidiser, of, 70, 40);
      expect(gas.ok, `${fuel}/${oxidiser}`).toBe(true);
      expect(Math.abs(gas.tc / tc - 1), `${fuel}/${oxidiser}`).toBeLessThan(0.01);
    }
  });
});

describe('solveFluid', () => {
  it('expands a fluid heated to a set temperature', () => {
    const gas = solveFluid('NH3(L)', 2800, 55, 100);
    expect(gas.ok).toBe(true);
    expect(gas.tc).toBe(2800);
    expect(gas.ispVac / G0).toBeGreaterThan(380);
    expect(gas.ispVac / G0).toBeLessThan(480);
  });

  it('settles a water reactor whose exhaust condenses in a big nozzle', () => {
    clearChemCache();
    const gas = solveFluid('H2O(L)', 1500, 30, 300);
    expect(gas.ok).toBe(true);
    expect(gas.condensedShare).toBeGreaterThan(0);
  });

  it('settles water over the whole core-temperature slider in vacuum nozzles', () => {
    // The NERVA example's pressure. Each point is solved cold, as after a reload or a shared link.
    const failed: string[] = [];
    for (const eps of [100, 144, 200, 289]) {
      let prev: SolvedGas | undefined;
      for (let t = 1500; t <= 2890; t += 10) {
        clearChemCache();
        const gas = solveFluid('H2O(L)', t, 38.6, eps);
        if (!gas.ok) { failed.push(`${t} K at ${eps}`); prev = undefined; continue; }
        if (prev) expect(relErr(gas.ispVac, prev.ispVac), `Isp step to ${t} K at ${eps}`).toBeLessThan(0.01);
        prev = gas;
      }
    }
    expect(failed).toEqual([]);
  }, 60_000);
});

describe('the cache', () => {
  it('is fast enough to follow a pressure slider', () => {
    clearChemCache();
    // Processor time this test's own process spends, not time on the clock: the whole suite runs
    // at once, on a shared machine when it deploys, and the clock then says more about the
    // other tests than about the solver.
    const node = (globalThis as unknown as {
      process: { env: Record<string, string | undefined>; cpuUsage(): { user: number; system: number } };
    }).process;
    const cpuMs = () => { const u = node.cpuUsage(); return (u.user + u.system) / 1000; };
    // A shared build machine, slower than the one a person drags a slider on, gets three times
    // as long: it took 852 ms once, on 3 December 2026, and held up a deploy.
    const slack = node.env.CI ? 3 : 1;
    const t0 = cpuMs();
    solvePair('b5h9', 'of2', 3, 100, 40);
    const first = cpuMs() - t0;
    for (let i = 1; i < 200; i++) solvePair('b5h9', 'of2', 3, 100 - (40 * i) / 199, 40);
    const total = cpuMs() - t0;
    expect(first, 'first call, ms').toBeLessThan(200 * slack);
    // 4 ms a call: a quarter of a frame at 60 a second. The 200 take about 170 ms.
    expect(total, '200 calls, ms').toBeLessThan(800 * slack);
  });

  it('finds a pair\'s mixtures quickly enough for a click', () => {
    // Timed by the processor time this test's own process spends, not by the clock on the wall:
    // the other test files run alongside in processes of their own, and when they are busy the
    // clock runs on while the solver waits its turn. The best of three cold runs, and a shared
    // build machine, slower than the one a person clicks on, gets three times as long.
    const node = (globalThis as {
      process?: { env: Record<string, string | undefined>; cpuUsage?: () => { user: number; system: number } };
    }).process;
    const spentMs = () => {
      const cpu = node?.cpuUsage?.();
      return cpu ? (cpu.user + cpu.system) / 1000 : performance.now();
    };
    let best = Infinity;
    for (let run = 0; run < 3; run++) {
      clearChemCache();
      const t0 = spentMs();
      pairRange('al-slurry', 'lox');
      best = Math.min(best, spentMs() - t0);
    }
    expect(best, 'cold pairRange, ms of processor time').toBeLessThan(node?.env.CI ? 1800 : 600);
  });

  it('gives the same answer after a jump in mixture as from a cold start', () => {
    clearChemCache();
    solvePair('al-slurry', 'lox', 100, 70, 40);
    const jumped = solvePair('al-slurry', 'lox', 2.18, 70, 40);
    clearChemCache();
    const cold = solvePair('al-slurry', 'lox', 2.18, 70, 40);
    expect(jumped.ok && cold.ok).toBe(true);
    for (const k of ['tc', 'cStar', 'ispVac'] as const) expect(relErr(jumped[k], cold[k]), k).toBeLessThan(0.001);
  });

  it('keeps at most 2,000 results', () => {
    clearChemCache();
    for (let i = 0; i < 2100; i++) solvePair('h2', 'lox', 2 + i * 0.01, 70, 40);
    expect(chemCacheSize()).toBe(2000);
  }, 30_000);
});

describe('solveHeated: a fluid given a set energy per kilogram', () => {
  const MJ = 1e6;

  it('lets hydrazine break down by itself with no heat added', () => {
    const gas = solveHeated('N2H4(L)', 0, 4, 100);
    expect(gas.ok).toBe(true);
    expect(gas.tc).toBeGreaterThan(800);
    expect(gas.tc).toBeLessThan(1500);
  });

  it('agrees with heating the same fluid to the temperature it reaches', () => {
    // Find the energy that takes ammonia to 2,000 K, then compare with the gas solved at 2,000 K.
    let lo = 1 * MJ;
    let hi = 40 * MJ;
    for (let i = 0; i < 40; i++) {
      const mid = 0.5 * (lo + hi);
      const g = solveHeated('NH3(L)', mid, 4, 100);
      if (g.ok && g.tc > 2000) hi = mid;
      else lo = mid;
    }
    const heated = solveHeated('NH3(L)', hi, 4, 100);
    const held = solveFluid('NH3(L)', 2000, 4, 100);
    expect(heated.ok && held.ok).toBe(true);
    expect(Math.abs(heated.tc - 2000)).toBeLessThan(5);
    expect(relErr(heated.cStar, held.cStar)).toBeLessThan(0.005);
    expect(relErr(heated.ispVac, held.ispVac)).toBeLessThan(0.005);
  });

  it('gets hotter with every step of energy', () => {
    let last = 0;
    for (let q = 6; q <= 60; q += 6) {
      const g = solveHeated('H2(L)', q * MJ, 4, 100);
      expect(g.ok, `${q} MJ/kg`).toBe(true);
      expect(g.tc, `${q} MJ/kg`).toBeGreaterThan(last);
      last = g.tc;
    }
  });

  it('gives no hot gas from water that has not been given enough to boil it', () => {
    const g = solveHeated('H2O(L)', 0.5 * MJ, 4, 100);
    expect(!g.ok || g.tc < 450).toBe(true);
  });

  it('can be told how far the nozzle gas falls behind its chemistry, where a gas is known to keep up better', () => {
    // Hydrogen heated hard enough to tear a good share of it into atoms.
    const usual = solveHeated('H2(L)', 100 * MJ, 4, 100);
    const same = solveHeated('H2(L)', 100 * MJ, 4, 100, NOZZLE_LAG);
    const keepsUp = solveHeated('H2(L)', 100 * MJ, 4, 100, 0.2);
    const equilibrium = solveHeated('H2(L)', 100 * MJ, 4, 100, 0);
    expect(same.ispVac).toBe(usual.ispVac);
    expect(keepsUp.ispVac).toBeGreaterThan(usual.ispVac * 1.02);
    expect(equilibrium.ispVac).toBeGreaterThan(keepsUp.ispVac);
    // The chamber is the same gas whatever the nozzle does with it.
    expect(keepsUp.tc).toBeCloseTo(usual.tc, 3);
    expect(keepsUp.cStar).toBeCloseTo(usual.cStar, 3);
  });

  it('settles nothing for an energy that is not a number or is negative', () => {
    for (const q of [NaN, Infinity, -1]) expect(solveHeated('NH3(L)', q, 4, 100).ok).toBe(false);
    expect(solveHeated('H2(L)', 100 * MJ, 4, 100, NaN).ok).toBe(false);
    expect(solveHeated('H2(L)', 100 * MJ, 4, 100, 1.5).ok).toBe(false);
    expect(solveHeated('NH3(L)', 5 * MJ, 0, 100).ok).toBe(false);
    expect(solveHeated('NH3(L)', 5 * MJ, 4, 0.5).ok).toBe(false);
  });
});
