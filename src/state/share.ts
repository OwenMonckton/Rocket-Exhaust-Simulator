import { FUEL_IDS, OXIDISER_IDS } from '../physics/chem/ingredients';
import { RANGES, sanitize, sanitizeFlight } from '../physics/engine';
import { isEnergyId, isExhaustId } from '../physics/parts';
import { getPreset } from '../physics/presets';
import { PROPELLANTS, isPropellantId } from '../physics/propellants';
import type { EngineConfig, FlightState, PropellantId } from '../physics/types';

export interface AppState {
  config: EngineConfig;
  flight: FlightState;
}

const VERSION = 'v10';

/** The plug a link made before plugs existed is given. */
const DEFAULT_PLUG = RANGES.plugShare.fallback;

/** The power and voltage a link made before electric engines existed is given. */
const DEFAULT_ELECTRIC = [RANGES.powerKW.fallback, RANGES.voltage.fallback];

/** How many entries a link of each version that names its exhaust freely carries. */
const LENGTHS: Record<string, number> = { v4: 22, v5: 23, v6: 25, v7: 26, v8: 27, v9: 32, v10: 33 };

/** The versions whose last entry names the world. */
const NAMES_WORLD = new Set(['v7', 'v8', 'v9', 'v10']);

/** What the propellant names in links made before engines had separate parts are called now. */
const OLD_PROPELLANTS: Record<string, PropellantId> = { nuclear: 'ntr-hydrogen' };

function toBase64Url(s: string): string {
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
}

/** Pack the whole setup into a short string for the URL hash. */
export function encodeState(s: AppState): string {
  const c = s.config;
  const packed = [
    c.presetId,
    c.energy,
    c.exhaust,
    c.propellant,
    c.fuel,
    c.oxidiser,
    c.chamberDia,
    c.chamberLen,
    c.throatDia,
    c.exitDia,
    c.nozzleLenPct,
    c.wall,
    c.chamberPressureBar,
    c.mixtureRatio,
    c.scale,
    s.flight.altitudeKm,
    s.flight.throttle,
    c.chambers,
    c.extFixedDia,
    c.extDeploy,
    c.coneAngleDeg,
    c.innerExitDia,
    c.plugShare,
    c.powerKW,
    c.voltage,
    c.regenCooled ? 1 : 0,
    c.pulseYieldKt,
    c.pulseMassKg,
    c.pulseStandoffM,
    c.pulseRate,
    c.absorberTravelM,
    c.coilCurrentMA,
    // The world it is on comes last, by name, so that it is the one entry after the numbers.
    s.flight.world ?? 'earth',
  ];
  return `${VERSION}.${toBase64Url(JSON.stringify(packed))}`;
}

const allNumbers = (a: unknown[]): a is number[] => a.every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * The parts and numbers of a link, whichever version wrote it. The numbers are always in the
 * current order: nine of the engine, altitude, throttle, chambers, extension size and travel, cone
 * angle, dual bell kink, plug, power, voltage and regenerative cooling (1 or 0).
 */
function unpack(
  version: string,
  a: unknown[],
): { parts: Pick<EngineConfig, 'energy' | 'exhaust' | 'propellant'>; fuel: unknown; oxidiser: unknown; n: number[] } | null {
  // v4 adds the cone angle and the dual bell's kink at the end, v5 the plug of an
  // expansion-deflection nozzle after them, v6 an electric engine's power and voltage, and v8
  // an arcjet's regenerative cooling. An
  // exhaust any of them does not know opens as a bell rather than refusing the link.
  if (version in LENGTHS) {
    if (a.length !== LENGTHS[version]) return null;
    // v7 adds the world at the very end; it is read where the link is opened, not here.
    const [, energy, exhaust, propellant, fuel, oxidiser, ...n] = NAMES_WORLD.has(version) ? a.slice(0, -1) : a;
    if (!isEnergyId(energy) || typeof exhaust !== 'string' || !isPropellantId(propellant) || !allNumbers(n)) return null;
    // v9 adds a pulse engine's five settings after that; older links carry none, and get the usual.
    const numbers = version === 'v8' || version === 'v9' || version === 'v10' ? n
      : version === 'v6' || version === 'v7' ? [...n, 0]
      : version === 'v5' ? [...n, ...DEFAULT_ELECTRIC, 0] : [...n, DEFAULT_PLUG, ...DEFAULT_ELECTRIC, 0];
    return { parts: { energy, exhaust: isExhaustId(exhaust) ? exhaust : 'bell', propellant }, fuel, oxidiser, n: numbers };
  }
  // v3 adds the fuel and oxidiser after the propellant. An unknown one is not a reason to refuse
  // the link: sanitize gives it the first in its list.
  if (version === 'v3') {
    if (a.length !== 20) return null;
    const [, energy, exhaust, propellant, fuel, oxidiser, ...n] = a;
    if (!isEnergyId(energy) || !isExhaustId(exhaust) || !isPropellantId(propellant) || !allNumbers(n)) return null;
    return { parts: { energy, exhaust, propellant }, fuel, oxidiser, n: [...n, 15, 0, DEFAULT_PLUG, ...DEFAULT_ELECTRIC] };
  }
  if (version === 'v2') {
    if (a.length !== 18) return null;
    const [, energy, exhaust, propellant, ...n] = a;
    if (!isEnergyId(energy) || !isExhaustId(exhaust) || !isPropellantId(propellant) || !allNumbers(n)) return null;
    return { parts: { energy, exhaust, propellant }, fuel: FUEL_IDS[0], oxidiser: OXIDISER_IDS[0], n: [...n, 15, 0, DEFAULT_PLUG, ...DEFAULT_ELECTRIC] };
  }
  if (version !== 'v1') return null;
  // Links from before engines had separate parts: the propellant said what kind of engine it
  // was, and a flag at the end marked an aerospike. They come in four lengths: 13 entries (one
  // chamber, one-piece nozzle), 14 (chamber count added), 16 (nozzle extension added) and 17
  // (aerospikes added).
  if (![13, 14, 16, 17].includes(a.length)) return null;
  const [, old, ...n] = a;
  const propellant = typeof old === 'string' ? (OLD_PROPELLANTS[old] ?? old) : old;
  if (!isPropellantId(propellant) || !allNumbers(n)) return null;
  const exhaust = n[14] === 1 ? 'aerospike' : 'bell';
  return {
    parts: { energy: PROPELLANTS[propellant].energy, exhaust, propellant },
    fuel: FUEL_IDS[0],
    oxidiser: OXIDISER_IDS[0],
    n: [...n.slice(0, 11), n.length > 11 ? n[11] : 1, n.length > 13 ? n[12] : 0, n.length > 13 ? n[13] : 1, 15, 0, DEFAULT_PLUG, ...DEFAULT_ELECTRIC],
  };
}

/** Unpack a URL hash. Returns null for anything malformed; the result is always in range. */
export function decodeState(hash: string): AppState | null {
  try {
    const text = String(hash ?? '').replace(/^#/, '');
    const dot = text.indexOf('.');
    if (dot < 0) return null;
    const a: unknown = JSON.parse(fromBase64Url(text.slice(dot + 1)));
    if (!Array.isArray(a)) return null;
    const link = unpack(text.slice(0, dot), a);
    if (!link) return null;
    const presetId = a[0];
    const n = link.n;
    const config = sanitize({
      presetId: typeof presetId === 'string' && getPreset(presetId) ? presetId : null,
      ...link.parts,
      // Older links carry none: sanitize gives a tabled propellant its own pair.
      fuel: link.fuel as string,
      oxidiser: link.oxidiser as string,
      chamberDia: n[0],
      chamberLen: n[1],
      throatDia: n[2],
      exitDia: n[3],
      nozzleLenPct: n[4],
      wall: n[5],
      chamberPressureBar: n[6],
      mixtureRatio: n[7],
      scale: n[8],
      chambers: n[11],
      extFixedDia: n[12],
      extDeploy: n[13],
      // Older links carry neither: 15 degrees, and sanitize sets a dual bell's kink.
      coneAngleDeg: n[14],
      innerExitDia: n[15],
      // Links from before the plug existed carry the default.
      plugShare: n[16],
      // Links from before electric engines carry the usual power and voltage.
      powerKW: n[17],
      voltage: n[18],
      // Links from before arcjets could be regeneratively cooled carry none.
      regenCooled: n[19] === 1,
      // Links from before pulse engines carry none of these: sanitize gives the usual.
      pulseYieldKt: n[20],
      pulseMassKg: n[21],
      pulseStandoffM: n[22],
      pulseRate: n[23],
      absorberTravelM: n[24],
      // v10 adds a magnetic pulse engine's coil current; older links get the usual.
      coilCurrentMA: n[25],
    });
    // Only a v7 link names a world. One it names that this build does not know opens on Earth.
    const world = NAMES_WORLD.has(text.slice(0, dot)) ? (a[a.length - 1] as FlightState['world']) : undefined;
    return { config, flight: sanitizeFlight({ altitudeKm: n[9], throttle: n[10], world }) };
  } catch {
    return null;
  }
}
