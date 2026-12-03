// A fuel and oxidiser's calculated exhaust, fitted to the one-gamma, one-molar-mass gas the rest of
// the simulator uses, with a cache so a slider can be dragged without re-solving.
import { cStar as cStarOf, exitVelocity, machFromAreaRatio, pressureRatio } from '../nozzle';
import { equilibrate, mixtureFrom, type EqState, type Mixture, type Problem } from './equilibrium';
import { mixtureOf, NO_OXIDISER, reactantOf } from './ingredients';
import { frozenFlow, rocket, type RocketResult } from './rocket';

/**
 * Share of Isp lost per unit condensed mass fraction of the exhaust, from liquid and solid droplets
 * lagging the gas: about 1% of Isp per 5% aluminium, 4% at 20%. Source: US 8,051,640 B2 (citing AFRPL).
 */
export const DROPLET_LOSS = 0.105;

export interface SolvedGas {
  ok: boolean;
  tc: number; gamma: number; molarMass: number;   // the fitted simple gas
  cStar: number; ispVac: number;                  // solver's own, m/s; ispVac is a real nozzle's (NOZZLE_LAG), droplet loss applied
  pExitBar: number;                               // a real nozzle's exit pressure (NOZZLE_LAG)
  /**
   * The solver's vacuum Isp over the fitted gas's: what the simulator scales its thrust by so that
   * it shows the solver's Isp, droplet loss included. Within about a percent of 1 where the fit
   * pins gamma down; further off for small nozzles and heavy droplet loads.
   */
  ispScale: number;
  condensedShare: number;                         // mass fraction at the exit
  exhaust: { name: string; share: number }[];     // exit mole fractions over all species, largest first, at most 6, each ≥ 0.005
  /**
   * Everything at the exit down to one part in ten thousand, largest first: what the plume's look
   * is worked out from, so that it does not step when a species leaves the short list above.
   */
  makeup: { name: string; share: number }[];
}
export interface MixRange { ofMin: number; ofMax: number; ofDefault: number; ofPeak: number }

const R_SIM = 8314.46;        // the universal gas constant as src/physics/propellants.ts has it
const G_LO = 1.01;
const G_HI = 1.67;
const G_FALLBACK_LO = 1.05;
const FIT_EPS_MIN = 3;        // below this area ratio Isp/c* barely depends on gamma (facts.md, "The fit")
const CACHE_LIMIT = 2000;
const EXHAUST_MAX = 6;
const EXHAUST_MIN_SHARE = 0.005;
const MAKEUP_MIN_SHARE = 1e-4;
const RANGE_PC = 70;          // bar
const RANGE_EPS = 40;
const FLAME_OUT_T = 700;      // K, where pairRange puts the ends of a pair's mixtures
const HOLD = 50;              // ofMin and ofMax stay within ofDefault / HOLD and ofDefault × HOLD

const NOT_SETTLED: SolvedGas = {
  ok: false, tc: 0, gamma: 0, molarMass: 0, cStar: 0, ispVac: 0, pExitBar: 0, ispScale: 1, condensedShare: 0, exhaust: [], makeup: [],
};

/** Vacuum Isp over c* for a simple gas of ratio of specific heats `g` at area ratio `eps`. */
function ispOverCStar(g: number, eps: number): number {
  const mach = machFromAreaRatio(eps, g);
  // With R = 1 and Tc = 1: ve/c* and pe/pc depend on gamma alone.
  return exitVelocity(mach, g, 1, 1) / cStarOf(g, 1, 1) + eps * pressureRatio(mach, g);
}

/** Exit pressure over chamber pressure for a simple gas of ratio of specific heats `g` at area ratio `eps`. */
function exitPressureRatio(g: number, eps: number): number {
  return pressureRatio(machFromAreaRatio(eps, g), g);
}

/**
 * The simple gas that gives `cStar` (m/s) at chamber temperature `tc`, and leaves a nozzle of area
 * ratio `eps` at `peOverPc` of the chamber's pressure, in the simulator's maths. Gamma is found by
 * bisection over 1.01–1.67 so that the exit pressure matches, clamped to that span; then the molar
 * mass from c* at `tc`. The exit pressure is what decides whether a jet stays on the nozzle's wall
 * and how it meets the air, so it is the thing the one gas has to get right; the little of the
 * solver's Isp it then cannot carry (about a percent) is handed on as SolvedGas.ispScale. Where
 * the pressure does not pin gamma down (area ratios below 3, or a ratio outside the span),
 * `fallbackGamma` (the solver's throat gamma) is used if given, clamped to 1.05–1.67.
 */
export function fitGas(tc: number, cStar: number, peOverPc: number, eps: number, fallbackGamma?: number): { gamma: number; molarMass: number } {
  const atLo = exitPressureRatio(G_LO, eps);
  const atHi = exitPressureRatio(G_HI, eps);
  let gamma: number;
  if (fallbackGamma !== undefined && (eps < FIT_EPS_MIN || !(peOverPc <= atLo && peOverPc >= atHi))) {
    gamma = Math.min(G_HI, Math.max(G_FALLBACK_LO, fallbackGamma));
  } else if (peOverPc >= atLo) {
    gamma = G_LO;
  } else if (peOverPc <= atHi) {
    gamma = G_HI;
  } else {
    // The ratio falls as gamma rises.
    let lo = G_LO;
    let hi = G_HI;
    for (let i = 0; i < 50; i++) {
      const mid = 0.5 * (lo + hi);
      if (exitPressureRatio(mid, eps) > peOverPc) lo = mid;
      else hi = mid;
    }
    gamma = 0.5 * (lo + hi);
  }
  // cStar(g, R, tc) grows as sqrt(R).
  const R = (cStar / cStarOf(gamma, 1, tc)) ** 2;
  return { gamma, molarMass: R_SIM / R };
}

/**
 * How far a real nozzle's gas falls behind its own chemistry: the share of the way from
 * equilibrium flow (every reaction keeps up as the gas cools, and gives its heat back) to frozen
 * flow (none does). Real engines lie between the two. Where depends on the engine: a big one at
 * high pressure is near equilibrium, a small one at low pressure near frozen. That needs reaction
 * rates this solver does not have, so the middle is taken for every engine, but for a gas whose
 * measurements say otherwise (solveHeated's `lag`).
 */
export const NOZZLE_LAG = 0.5;

/** The vacuum Isp (m/s, before any droplet loss) and exit pressure (bar) of a real nozzle, from a settled solve. */
function realNozzle(r: RocketResult, eps: number, lag = NOZZLE_LAG): { ispVac: number; pExitBar: number } {
  const frozen = frozenFlow(r.chamber, eps);
  // A frozen expansion that cannot be followed (colder than any fit can be carried) leaves equilibrium's figures.
  if (!frozen.ok || !(frozen.ispVac <= r.ispVac)) return { ispVac: r.ispVac, pExitBar: r.pExitBar };
  return {
    ispVac: r.ispVac - lag * (r.ispVac - frozen.ispVac),
    pExitBar: r.pExitBar - lag * (r.pExitBar - frozen.pExitBar),
  };
}

// ---- The cache ----

const results = new Map<string, SolvedGas>();   // oldest first
/** Where a settled result was solved: the mixture figure (O/F, or a fluid's temperature), pressure and area ratio. */
interface At { x: number; p: number; e: number }
const lastOk = new Map<string, { r: RocketResult; at: At }>(); // the last settled result per pair or fluid, to start from
// A warm start is used only from near the point asked for: the mixture figure within 10% (or 0.05
// absolute, for O/F near zero), pressure and area ratio within a factor of 1.5. From further away the
// solve starts cold, so a result never depends on where the user came from.
const NEAR_X = 0.1;
const NEAR_X_ABS = 0.05;
const NEAR_FACTOR = 1.5;
const near = (a: At, b: At) => Math.abs(a.x - b.x) <= Math.max(NEAR_X * Math.abs(b.x), NEAR_X_ABS)
  && Math.max(a.p / b.p, b.p / a.p) <= NEAR_FACTOR && Math.max(a.e / b.e, b.e / a.e) <= NEAR_FACTOR;
const ranges = new Map<string, MixRange>();

export function clearChemCache(): void {
  results.clear();
  lastOk.clear();
  ranges.clear();
}

export function chemCacheSize(): number {
  return results.size;
}

const sig3 = (x: number) => Number(x.toPrecision(3));
const round2 = (x: number) => Math.round(x * 100) / 100;
const usable = (x: number) => Number.isFinite(x) && x >= 0;

/** The rocket result as the simulator's gas, or NOT_SETTLED. */
function toGas(r: RocketResult, eps: number, lag = NOZZLE_LAG): SolvedGas {
  if (!r.ok) return NOT_SETTLED;
  const ex = r.exit;
  const condensedShare = ex.condensedMassFraction;
  const real = realNozzle(r, eps, lag);
  const ispVac = real.ispVac * (1 - DROPLET_LOSS * condensedShare);
  const tc = r.chamber.t;
  const { gamma, molarMass } = fitGas(tc, r.cStar, real.pExitBar / r.chamber.pBar, eps, r.throat.gammaS);
  // Whatever the fit could not carry (gamma fell back or was clamped), as one factor on thrust.
  const ispScale = ispVac / (ispOverCStar(gamma, eps) * r.cStar);
  if (![tc, gamma, molarMass, r.cStar, ispVac, real.pExitBar, ispScale].every(Number.isFinite)) return NOT_SETTLED;
  let total = 0;
  for (let j = 0; j < ex.moles.length; j++) total += ex.moles[j];
  const makeup = ex.species
    .map((s, j) => ({ name: s.name, share: ex.moles[j] / total }))
    .filter((e) => e.share >= MAKEUP_MIN_SHARE)
    .sort((x, y) => y.share - x.share);
  const exhaust = makeup.filter((e) => e.share >= EXHAUST_MIN_SHARE).slice(0, EXHAUST_MAX);
  return { ok: true, tc, gamma, molarMass, cStar: r.cStar, ispVac, pExitBar: real.pExitBar, ispScale, condensedShare, exhaust, makeup };
}

/** A cached solve: `chain` names the pair or fluid whose last settled result is the warm start. */
function cached(key: string, chain: string, at: At, mix: () => Mixture, chamber: (mix: Mixture) => Problem, eps: number, lag = NOZZLE_LAG): SolvedGas {
  const hit = results.get(key);
  if (hit) return hit;
  const m = mix();
  const problem = chamber(m);
  const last = lastOk.get(chain);
  const from = last && near(last.at, at) ? last.r : undefined;
  let r = rocket(m, problem, eps, from);
  if (!r.ok && from) r = rocket(m, problem, eps); // a warm start far from the answer can fail where a cold one does not
  if (r.ok) lastOk.set(chain, { r, at });
  const gas = toGas(r, eps, lag);
  results.set(key, gas);
  while (results.size > CACHE_LIMIT) results.delete(results.keys().next().value!);
  return gas;
}

/**
 * The fitted gas of `fuel` burning with `oxidiser` at oxidiser-to-fuel mass ratio `of` (ignored with
 * NO_OXIDISER), chamber pressure `pcBar` and area ratio `eps`. Solved at `of` rounded to 0.01 and
 * `pcBar`, `eps` to 3 significant figures, and cached.
 */
export function solvePair(fuel: string, oxidiser: string, of: number, pcBar: number, eps: number): SolvedGas {
  if (!usable(of) || !usable(pcBar) || pcBar === 0 || !Number.isFinite(eps) || !(eps >= 1)) return NOT_SETTLED;
  const o = oxidiser === NO_OXIDISER ? 0 : round2(of);
  const p = sig3(pcBar);
  const e = sig3(eps);
  const chain = `pair|${fuel}|${oxidiser}`;
  return cached(`${chain}|${o}|${p}|${e}`, chain, { x: o, p, e }, () => mixtureOf(fuel, oxidiser, o),
    (m) => ({ kind: 'hp', h: m.h0, pBar: p }), e);
}

/**
 * The fitted gas of thermo reactant `reactant` alone, heated to `tK` (rounded to 1 K) at `pcBar` and
 * expanded to area ratio `eps`, as in a nuclear or electrically heated engine. Cached as solvePair is.
 */
export function solveFluid(reactant: string, tK: number, pcBar: number, eps: number): SolvedGas {
  if (!usable(tK) || tK === 0 || !usable(pcBar) || pcBar === 0 || !Number.isFinite(eps) || !(eps >= 1)) return NOT_SETTLED;
  const t = Math.round(tK);
  const p = sig3(pcBar);
  const e = sig3(eps);
  const chain = `fluid|${reactant}`;
  return cached(`${chain}|${t}|${p}|${e}`, chain, { x: t, p, e }, () => mixtureFrom([{ reactant: reactantOf(reactant), massFraction: 1 }]),
    () => ({ kind: 'tp', t, pBar: p }), e);
}

/**
 * The fitted gas of thermo reactant `reactant` alone, as it is stored (a liquid in its tank), given
 * `addedJPerKg` of heat at `pcBar` and expanded to area ratio `eps`: an electrically heated engine,
 * where the power and the flow set the heat and the temperature follows. The energy is rounded to
 * 4 significant figures. Cached as solvePair is. Too little heat to make a gas does not settle,
 * or settles cold. `lag` (0 to 1) is how far the nozzle's gas falls behind its chemistry, for a
 * gas measured to differ from NOZZLE_LAG.
 */
export function solveHeated(reactant: string, addedJPerKg: number, pcBar: number, eps: number, lag = NOZZLE_LAG): SolvedGas {
  if (!usable(addedJPerKg) || !usable(pcBar) || pcBar === 0 || !Number.isFinite(eps) || !(eps >= 1)) return NOT_SETTLED;
  if (!(lag >= 0 && lag <= 1)) return NOT_SETTLED;
  const q = Number(addedJPerKg.toPrecision(4));
  const p = sig3(pcBar);
  const e = sig3(eps);
  const chain = `heated|${reactant}`;
  return cached(`${chain}|${q}|${p}|${e}|${lag}`, chain, { x: q, p, e }, () => mixtureFrom([{ reactant: reactantOf(reactant), massFraction: 1 }]),
    (m) => ({ kind: 'hp', h: m.h0 + q, pBar: p }), e, lag);
}

// ---- A pair's mixtures ----

const GRID_LO = 0.05;
const GRID_HI = 100;
const GRID_POINTS = 49;
const ISP_SCAN_SHARE = 0.5;   // vacuum Isp is scanned only where the chamber is at least this share of its hottest
const REFINE_TOL = 0.004;     // golden-section stops when the bracket is this wide in O/F
const EDGE_TOL = 0.01;        // the 700 K ends are found to about 1% in O/F
const EDGE_WALK = 20;         // steps in toward ofDefault from an end whose nozzle does not settle
const EDGE_WALK_SHARE = 0.1;  // each a tenth of the way, in log O/F
const OF_FINEST = 0.01;       // solvePair rounds O/F to this

/**
 * The span of mixtures for a pair, at 70 bar and area ratio 40: `ofPeak` gives the hottest chamber,
 * `ofDefault` (to 0.01) the highest vacuum Isp, and `ofMin`, `ofMax` are where the chamber cools to
 * 700 K either side (to about 1%), held within ofDefault/50 and ofDefault × 50. A solve that does not
 * settle counts as colder than 700 K. All zeros with NO_OXIDISER. Cached per pair.
 *
 * Chamber temperatures come from the chamber solve alone; only Isp needs the nozzle, and the nozzle
 * is slow where the chamber is cold (an exit far below 200 K is walked down to it).
 */
export function pairRange(fuel: string, oxidiser: string): MixRange {
  if (oxidiser === NO_OXIDISER) return { ofMin: 0, ofMax: 0, ofDefault: 0, ofPeak: 0 };
  const key = `${fuel}|${oxidiser}`;
  const hit = ranges.get(key);
  if (hit) return hit;
  const flame = (of: number) => { const mix = mixtureOf(fuel, oxidiser, of); return { mix, chamber: { kind: 'hp', h: mix.h0, pBar: RANGE_PC } as Problem }; };

  // Each solve starts from a nearby settled one, and cold if that fails. Only from nearby: a start
  // far away can carry in a condensed species that holds the solve on a false answer (solid
  // gibbsite from an oxygen-rich 312 K state once gave 2009 K where the flame is at 3955 K).
  let warmCh: EqState | undefined;
  const tcAt = (of: number) => {
    const { mix, chamber } = flame(of);
    let st = equilibrate(mix, chamber, undefined, warmCh);
    if (!st.ok && warmCh) st = equilibrate(mix, chamber);
    if (!st.ok) return -Infinity;
    warmCh = st;
    return st.t;
  };
  let warm: RocketResult | undefined;
  const ispAt = (of: number) => {
    const { mix, chamber } = flame(of);
    let r = rocket(mix, chamber, RANGE_EPS, warm);
    if (!r.ok && warm) r = rocket(mix, chamber, RANGE_EPS);
    if (!r.ok) return -Infinity;
    warm = r;
    return realNozzle(r, RANGE_EPS).ispVac * (1 - DROPLET_LOSS * r.exit.condensedMassFraction);
  };

  // Coarse scan, log-spaced: chamber temperature everywhere, Isp where the chamber is hot.
  const grid = Array.from({ length: GRID_POINTS }, (_, k) => GRID_LO * (GRID_HI / GRID_LO) ** (k / (GRID_POINTS - 1)));
  const chambers: (EqState | undefined)[] = [];
  const rockets: (RocketResult | undefined)[] = [];
  const tcs = grid.map((of) => { const t = tcAt(of); chambers.push(Number.isFinite(t) ? warmCh : undefined); return t; });
  const argmax = (v: number[]) => v.reduce((best, x, k) => (x > v[best] ? k : best), 0);
  const kTc = argmax(tcs);
  const hot = ISP_SCAN_SHARE * tcs[kTc];
  const isps = grid.map((of, k) => {
    if (!(tcs[k] >= hot)) { rockets.push(undefined); return -Infinity; }
    const isp = ispAt(of);
    rockets.push(Number.isFinite(isp) ? warm : undefined);
    return isp;
  });
  const kIsp = argmax(isps);
  if (!Number.isFinite(isps[kIsp]) || !Number.isFinite(tcs[kTc])) {
    const none = { ofMin: 0, ofMax: 0, ofDefault: 0, ofPeak: 0 };
    ranges.set(key, none);
    return none;
  }

  /** Golden-section search for the maximum of f between the grid neighbours of point k. */
  const refine = (k: number, f: (of: number) => number) => {
    let a = grid[Math.max(0, k - 1)];
    let b = grid[Math.min(GRID_POINTS - 1, k + 1)];
    const phi = (Math.sqrt(5) - 1) / 2;
    let c = b - phi * (b - a);
    let d = a + phi * (b - a);
    let fc = f(c);
    let fd = f(d);
    while (b - a > REFINE_TOL) {
      if (fc >= fd) { b = d; d = c; fd = fc; c = b - phi * (b - a); fc = f(c); }
      else { a = c; c = d; fc = fd; d = a + phi * (b - a); fd = f(d); }
    }
    return 0.5 * (a + b);
  };
  warm = rockets[kIsp];
  const ofDefault = round2(refine(kIsp, ispAt));
  warmCh = chambers[kTc];
  const ofPeak = refine(kTc, tcAt);
  // The ends are judged from a cold start, as a solve after a reload or a shared link is: a start
  // walked in from a neighbouring mixture can settle where a solve from scratch does not.
  const coldTc = (of: number) => { warmCh = undefined; return tcAt(of); };
  /** Whether the whole engine settles from a cold start at `of` as solvePair will solve it (to 0.01). */
  const runs = (of: number) => {
    const { mix, chamber } = flame(Math.max(OF_FINEST, round2(of)));
    return rocket(mix, chamber, RANGE_EPS).ok;
  };
  const tcDefault = coldTc(ofDefault);

  /**
   * Where the chamber cools to 700 K between ofDefault and the hold `limit`, or the hold. Where the
   * far side of that boundary does not settle at all (rather than settling cold), the end is the
   * last mixture that did, so the slider never ends on "no answer"; and an end where the nozzle
   * does not settle from a cold start is moved in toward ofDefault until it does.
   */
  const edge = (limit: number) => {
    let end = limit;
    if (!(coldTc(limit) >= FLAME_OUT_T) && tcDefault >= FLAME_OUT_T) {
      let lo = Math.log(ofDefault); // hot side
      let hi = Math.log(limit);     // cold or unsettled side
      let hiSettled = Number.isFinite(coldTc(limit));
      while (Math.abs(hi - lo) > EDGE_TOL) {
        const mid = 0.5 * (lo + hi);
        const t = coldTc(Math.exp(mid));
        if (t >= FLAME_OUT_T) lo = mid;
        else { hi = mid; hiSettled = Number.isFinite(t); }
      }
      end = Math.exp(hiSettled ? hi : lo);
    }
    for (let step = 0; step < EDGE_WALK && !runs(end); step++) end = end ** (1 - EDGE_WALK_SHARE) * ofDefault ** EDGE_WALK_SHARE;
    return end;
  };
  // A best mixture at the top of the scan is held there, not 50 times past it; the bottom end is
  // held at 0.01, the finest mixture the solver tells apart.
  const ofMin = Math.max(OF_FINEST, edge(ofDefault / HOLD));
  const ofMax = kIsp === GRID_POINTS - 1 ? Math.min(GRID_HI, edge(ofDefault * HOLD)) : edge(ofDefault * HOLD);
  const range = { ofMin, ofMax, ofDefault, ofPeak: Math.min(ofMax, Math.max(ofMin, ofPeak)) };
  ranges.set(key, range);
  return range;
}
