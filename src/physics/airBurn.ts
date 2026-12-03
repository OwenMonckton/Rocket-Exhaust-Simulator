// Whether an exhaust burns in the air it is fired into, and how hard. On Earth the air is the
// oxidiser and unburnt fuel flares in it. On Titan the air is the fuel: it carries methane, and an
// exhaust with oxygen or fluorine to spare burns in that. In the carbon dioxide of Venus and Mars
// next to nothing does.
//
// It is worked out, not looked up: the exhaust and the air are mixed in several proportions and
// taken to chemical equilibrium at a flame's temperature, and the heat that mixing them frees, over
// what each frees left alone, is the burning. Burning outside the nozzle does not push on the
// engine, so none of this changes the thrust.
import { equilibrate, type Mixture } from './chem/equilibrium';
import { R_UNIVERSAL, SPECIES, hRT, type Species } from './chem/thermo';
import { solvePair } from './chem/pair';
import { isBodiless } from './parts';
import { PROPELLANTS } from './propellants';
import { WORLDS, worldOf } from './worlds';
import type { EngineConfig, FlightState, SimResult, WorldId } from './types';

export interface AirBurn {
  /** Heat freed by the best mixture of exhaust and air, J per kg of that mixture */
  heat: number;
  /** 0 to 1: how strongly the flare is drawn */
  strength: number;
  /** True where the burning leaves carbon behind as soot */
  sooty: boolean;
}

type Share = { name: string; share: number };

/** The temperature the mixing is judged at, K: hot enough to be burning, cool enough that what burns stays burnt. */
const FLAME_K = 1500;
/** Moles of air mixed into each mole of exhaust, tried in turn. */
const PROPORTIONS = [0.25, 0.5, 1, 2, 4, 8];
/** Heat below this, J/kg, is no flame: the small give and take between any two hot gases. */
const NO_FLAME = 1.5e5;
/** Heat at which the flare is drawn at full strength, J/kg: about kerosene exhaust run rich, in Earth's air. */
const FULL_FLAME = 1.5e6;

const BY_NAME = new Map<string, Species>(SPECIES.map((s) => [s.name, s]));

/** The gases of a list, as kmol with their species. Liquids, solids and names the data does not have are left out. */
function gases(list: readonly Share[]): { s: Species; n: number }[] {
  const out: { s: Species; n: number }[] = [];
  for (const { name, share } of list) {
    const s = BY_NAME.get(name);
    if (s && s.phase === 0 && share > 0) out.push({ s, n: share });
  }
  return out;
}

/** One kilogram of a blend of gases, unreacted at the flame temperature: its atoms and its heat content. */
function blend(parts: { s: Species; n: number }[]): Mixture | null {
  const mass = parts.reduce((sum, p) => sum + p.n * p.s.molarMass, 0);
  if (!(mass > 0)) return null;
  const b0: Record<string, number> = {};
  let h0 = 0;
  for (const { s, n } of parts) {
    for (const [el, a] of Object.entries(s.elements)) b0[el] = (b0[el] ?? 0) + (a * n) / mass;
    h0 += (n * hRT(s, FLAME_K) * R_UNIVERSAL * FLAME_K) / mass;
  }
  return { b0, h0 };
}

/** The heat a blend frees in coming to equilibrium at the flame temperature, J/kg, and whether soot is left. */
function freed(parts: { s: Species; n: number }[]): { heat: number; sooty: boolean } | null {
  const mix = blend(parts);
  if (!mix) return null;
  const eq = equilibrate(mix, { kind: 'tp', t: FLAME_K, pBar: 1 });
  if (!eq.ok) return null;
  const sooty = eq.species.some((s, i) => s.phase !== 0 && eq.moles[i] > 0 && Object.keys(s.elements).every((e) => e === 'C'));
  return { heat: mix.h0 - eq.h, sooty };
}

const mass = (parts: { s: Species; n: number }[]) => parts.reduce((sum, p) => sum + p.n * p.s.molarMass, 0);

const NONE: AirBurn = { heat: 0, strength: 0, sooty: false };
const cache = new Map<string, AirBurn>();

/** How an exhaust of this make-up burns in the air of `world`. Nothing, for an exhaust with no make-up. */
export function airBurn(exhaust: readonly Share[], world: WorldId): AirBurn {
  const key = `${world}|${exhaust.map((e) => `${e.name}:${e.share.toFixed(4)}`).join(',')}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const result = work(exhaust, world);
  if (cache.size > 400) cache.clear();
  cache.set(key, result);
  return result;
}

function work(exhaust: readonly Share[], world: WorldId): AirBurn {
  const ex = gases(exhaust);
  const air = gases(WORLDS[world].air);
  const exAlone = freed(ex);
  const airAlone = freed(air);
  if (!exAlone || !airAlone) return NONE;
  const exMoles = ex.reduce((sum, p) => sum + p.n, 0);
  const airMoles = air.reduce((sum, p) => sum + p.n, 0);
  let best = NONE;
  for (const x of PROPORTIONS) {
    const k = (x * exMoles) / airMoles;
    const added = air.map((p) => ({ s: p.s, n: p.n * k }));
    const both = freed([...ex, ...added]);
    if (!both) continue;
    const mEx = mass(ex);
    const mAir = mass(added);
    // What each would have freed left to itself is not burning.
    const heat = both.heat - (exAlone.heat * mEx + airAlone.heat * mAir) / (mEx + mAir);
    if (heat > best.heat) best = { heat, sooty: both.sooty, strength: 0 };
  }
  if (!(best.heat > NO_FLAME)) return NONE;
  return { ...best, strength: Math.min(1, (best.heat - NO_FLAME) / (FULL_FLAME - NO_FLAME)) };
}

/**
 * How this engine's exhaust burns in the air it is firing into. Null on Earth, where the flare is
 * drawn as it always was, and for a thruster with no hot gas. An engine on a tabled propellant
 * lists no make-up, so its own fuel and oxidiser are solved for one.
 */
export function burnInAir(cfg: EngineConfig, r: SimResult, flight: FlightState): AirBurn | null {
  const world = worldOf(flight);
  if (world.id === 'earth' || isBodiless(cfg.energy)) return null;
  let exhaust = r.exhaust;
  const pair = PROPELLANTS[cfg.propellant]?.pair;
  if (exhaust.length === 0 && pair && r.pc > 0) {
    const solved = solvePair(pair.fuel, pair.oxidiser, cfg.mixtureRatio, r.pc / 1e5, r.expansionRatio);
    if (solved.ok) exhaust = solved.exhaust;
  }
  return airBurn(exhaust, world.id);
}

/** What is left over in an exhaust that could burn in air that is itself a fuel, or in carbon dioxide. */
function leftover(exhaust: readonly Share[]): string {
  const share = (...names: string[]) => exhaust.reduce((sum, e) => sum + (names.includes(e.name) ? e.share : 0), 0);
  const halogen = share('F', 'F2', 'CL', 'CL2', 'CLF', 'CLF3');
  const oxygen = share('O2', 'O');
  if (halogen > oxygen) return share('F', 'F2', 'CLF', 'CLF3') >= share('CL', 'CL2') ? 'leftover fluorine' : 'leftover chlorine';
  return oxygen > 0 ? 'leftover oxygen' : 'exhaust';
}

/**
 * One line on whether the exhaust burns in this world's air. Empty on Earth, in a vacuum, and for
 * an engine with no hot gas or no make-up to judge by.
 */
export function burnNote(cfg: EngineConfig, r: SimResult, flight: FlightState): string {
  const burn = burnInAir(cfg, r, flight);
  if (!burn || !(r.pa > 0) || r.failure) return '';
  const world = worldOf(flight);
  let exhaust = r.exhaust;
  const pair = PROPELLANTS[cfg.propellant]?.pair;
  if (exhaust.length === 0 && pair && r.pc > 0) {
    const solved = solvePair(pair.fuel, pair.oxidiser, cfg.mixtureRatio, r.pc / 1e5, r.expansionRatio);
    exhaust = solved.ok ? solved.exhaust : [];
  }
  if (exhaust.length === 0) return '';
  const whose = `${world.name}\u2019s air`;
  if (!(burn.strength > 0)) return `Nothing in the exhaust burns in ${whose}.`;
  const methane = world.air.some((a) => a.name === 'CH4');
  if (methane) return `The exhaust\u2019s ${leftover(exhaust)} burns in the methane of ${whose}${burn.sooty ? ', leaving soot' : ''}.`;
  return `The exhaust\u2019s ${leftover(exhaust)} burns even in the carbon dioxide of ${whose}.`;
}
