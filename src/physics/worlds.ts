// The worlds an engine can be fired on: the four in the solar system with a solid surface and air
// thick enough to change what an engine does. Everywhere else is a vacuum, and an engine behaves
// the same in every vacuum.
import { VACUUM_ALTITUDE_M, ambientPressure } from './atmosphere';
import type { RGB, WorldId } from './types';

export interface World {
  id: WorldId;
  name: string;
  /** One line on what its air is like, shown with the picker */
  tip: string;
  /** What altitude zero is called */
  surfaceName: string;
  /** The top of the altitude range, km */
  maxAltitudeKm: number;
  /** The top of the air, km: the outside pressure is nothing at and above this */
  vacuumKm: number;
  /** Gas constant of its air, J/(kg K): how thin it is for its pressure and temperature */
  airR: number;
  /** Gravity at its surface, m/s2: what a thrust could hold up there */
  gravity: number;
  /** True where the air has oxygen for unburnt fuel to flare in */
  hasOxygen: boolean;
  /**
   * What the air is made of, as shares by volume under the chemistry's own names. What an exhaust
   * may burn in. Argon is left out (the chemistry does not have it) and counted as nitrogen.
   */
  air: { name: string; share: number }[];
  /** Outside pressure, Pa, at an altitude in metres */
  pressure(altitudeM: number): number;
  /** Temperature of the air, K, at an altitude in metres */
  temperature(altitudeM: number): number;
  /** Heights marked on the altitude slider and the picture's scale */
  marks: { at: number; label: string }[];
  /** The height at which the test log notes the air thinning, km */
  thinningKm: number;
  /**
   * The sky: its colour overhead and at the horizon from the surface, the heights (km) over which
   * each fades to the black of space, and over which the stars come out.
   */
  sky: { top: RGB; horizon: RGB; topFadeKm: [number, number]; horizonFadeKm: [number, number]; starsKm: [number, number] };
  /** Colour of the ground under the stand */
  ground: string;
}

/**
 * Pressure and temperature from a table of rows [altitude km, pressure Pa, temperature K], lowest
 * first. Pressure is read off between rows by ratio (it falls by a steady share per kilometre),
 * so it never steps; temperature by difference. At and above `vacuumKm` the pressure is nothing.
 */
export function fromProfile(rows: [km: number, pa: number, k: number][], vacuumKm: number): Pick<World, 'pressure' | 'temperature'> {
  const at = (altitudeM: number) => {
    const km = Number.isFinite(altitudeM) ? Math.max(0, altitudeM / 1000) : 0;
    let i = 1;
    while (i < rows.length - 1 && km > rows[i][0]) i++;
    const [a, b] = [rows[i - 1], rows[i]];
    return { km, a, b, f: Math.min(1, Math.max(0, (km - a[0]) / (b[0] - a[0]))) };
  };
  return {
    pressure(altitudeM) {
      const { km, a, b, f } = at(altitudeM);
      if (km >= vacuumKm) return 0;
      return a[1] * Math.pow(b[1] / a[1], f);
    },
    temperature(altitudeM) {
      const { a, b, f } = at(altitudeM);
      return a[2] + (b[2] - a[2]) * f;
    },
  };
}

const ATM = 101325;

// Venus. The table of height, temperature and pressure in Blumenthal, Kay, Palen and Smith,
// Understanding Our Universe (W. W. Norton, 2012), p. 167, as reproduced row for row in Wikipedia's
// "Atmosphere of Venus": pressure in Earth atmospheres, temperature in degrees Celsius. Checked
// against two other sources: about one atmosphere at 50 km (Britannica), and 0.22 bar and 268 K
// at 60 km (New Mexico State University's planetary datasets). The last row is not from the
// table, which stops at 100 km with 2.7 Pa still to go: it carries the pressure on up at the
// scale height the 100 km row implies (3.6 km), to bring it under a pascal before the air ends.
const ZERO_C = 273.15;
const VENUS = fromProfile(
  [
    [0, 92.1 * ATM, 462 + ZERO_C],
    [5, 66.65 * ATM, 424 + ZERO_C],
    [10, 47.39 * ATM, 385 + ZERO_C],
    [15, 33.04 * ATM, 348 + ZERO_C],
    [20, 22.52 * ATM, 306 + ZERO_C],
    [25, 14.93 * ATM, 264 + ZERO_C],
    [30, 9.851 * ATM, 222 + ZERO_C],
    [35, 5.917 * ATM, 180 + ZERO_C],
    [40, 3.501 * ATM, 143 + ZERO_C],
    [45, 1.979 * ATM, 110 + ZERO_C],
    [50, 1.066 * ATM, 75 + ZERO_C],
    [55, 0.5314 * ATM, 27 + ZERO_C],
    [60, 0.2357 * ATM, -10 + ZERO_C],
    [65, 0.09765 * ATM, -30 + ZERO_C],
    [70, 0.0369 * ATM, -43 + ZERO_C],
    [80, 0.00476 * ATM, -76 + ZERO_C],
    [90, 0.0003736 * ATM, -104 + ZERO_C],
    [100, 0.0000266 * ATM, -112 + ZERO_C],
    [110, 0.17, -112 + ZERO_C],
  ],
  110,
);

// Mars. NASA Glenn Research Center's Mars atmosphere model (grc.nasa.gov, "Mars Atmosphere Model,
// Metric Units"), a curve fit to Mars Global Surveyor data: p = 0.699 exp(-0.00009 h) kPa, and
// T = -31 - 0.000998 h C below 7 km, -23.4 - 0.00222 h C above. The fit's temperature runs on
// down without limit; it is held at 130 K, about the coldest the real upper air gets.
const MARS = fromProfile(
  [0, 7, 10, 20, 30, 40, 50, 60, 70, 80].map((km) => {
    const h = km * 1000;
    const celsius = h < 7000 ? -31 - 0.000998 * h : -23.4 - 0.00222 * h;
    return [km, 699 * Math.exp(-0.00009 * h), Math.max(130, celsius + 273.1)];
  }),
  80,
);

// Titan. Three points are measured, by the Huygens probe's HASI instrument (Fulchignoni et al.,
// Nature, 2005): 1467 hPa and 93.65 K at the surface, about 115 hPa and 70.4 K at the 44 km
// tropopause, and about 0.3 hPa and 187 K at the 250 km stratopause. The rows between and above
// are worked out, not measured: pressure carried upward from the surface by the weight of the air
// (nitrogen with a little methane, 27.8 kg/kmol; gravity 1.352 m/s2 at the surface, falling with
// height), through temperatures drawn to join those points. They land within 1% of the tropopause
// figure and 4% of the stratopause one.
const TITAN = fromProfile(
  [
    [0, 146700, 93.65], [10, 88060, 83], [20, 50180, 76], [30, 27560, 72], [44, 11620, 70.4],
    [60, 4521, 77], [80, 1881, 122], [100, 997.8, 145], [125, 499.5, 155], [150, 264.2, 165],
    [200, 82.57, 176], [250, 28.78, 187], [300, 10.52, 179.5], [350, 3.814, 172], [400, 1.378, 166.3],
    [450, 0.4976, 160.7],
  ],
  450,
);

export const WORLDS: Record<WorldId, World> = {
  earth: {
    id: 'earth',
    gravity: 9.80665,
    name: 'Earth',
    tip: 'One bar of nitrogen and oxygen at sea level, gone by about 86 km. The only air here that unburnt fuel can flare in.',
    surfaceName: 'Sea level',
    maxAltitudeKm: 100,
    vacuumKm: VACUUM_ALTITUDE_M / 1000,
    airR: 287.05,
    hasOxygen: true,
    air: [{ name: 'N2', share: 0.79 }, { name: 'O2', share: 0.21 }],
    // The US Standard Atmosphere 1976, as the simulator has always had it.
    pressure: ambientPressure,
    // The gas simulation has always held Earth's air at this one temperature, at every height.
    temperature: () => 250,
    marks: [
      { at: 0, label: 'Sea level' },
      { at: 10, label: '10 km' },
      { at: 40, label: '40 km' },
      { at: 86, label: 'Vacuum' },
    ],
    thinningKm: 10,
    sky: { top: [0.16, 0.38, 0.74], horizon: [0.56, 0.74, 0.93], topFadeKm: [0, 45], horizonFadeKm: [4, 60], starsKm: [25, 70] },
    ground: '#1a201d',
  },
  venus: {
    id: 'venus',
    gravity: 8.87,
    name: 'Venus',
    tip: 'Over ninety bar of hot carbon dioxide at the surface. The air presses back so hard that most engines cannot get their exhaust out until they are tens of kilometres up.',
    surfaceName: 'Surface',
    maxAltitudeKm: 120,
    vacuumKm: 110,
    airR: 188.9,
    hasOxygen: false,
    // 96.5% carbon dioxide, the rest nitrogen.
    air: [{ name: 'CO2', share: 0.965 }, { name: 'N2', share: 0.035 }],
    ...VENUS,
    marks: [
      { at: 0, label: 'Surface' },
      { at: 30, label: '30 km' },
      { at: 60, label: '60 km' },
      { at: 110, label: 'Vacuum' },
    ],
    thinningKm: 50,
    sky: { top: [0.6, 0.45, 0.19], horizon: [0.82, 0.66, 0.33], topFadeKm: [45, 95], horizonFadeKm: [55, 105], starsKm: [70, 105] },
    ground: '#2a211a',
  },
  mars: {
    id: 'mars',
    gravity: 3.71,
    name: 'Mars',
    tip: 'Seven thousandths of a bar of carbon dioxide: nearly a vacuum from the ground up, so a nozzle sized for Earth’s sea level is far too small.',
    surfaceName: 'Surface',
    maxAltitudeKm: 100,
    vacuumKm: 80,
    airR: 188.9,
    hasOxygen: false,
    // 95% carbon dioxide; the rest is nitrogen and argon in about equal parts.
    air: [{ name: 'CO2', share: 0.95 }, { name: 'N2', share: 0.05 }],
    ...MARS,
    marks: [
      { at: 0, label: 'Surface' },
      { at: 10, label: '10 km' },
      { at: 40, label: '40 km' },
      { at: 80, label: 'Vacuum' },
    ],
    thinningKm: 10,
    sky: { top: [0.5, 0.39, 0.29], horizon: [0.8, 0.63, 0.46], topFadeKm: [0, 35], horizonFadeKm: [3, 50], starsKm: [15, 50] },
    ground: '#3d221a',
  },
  titan: {
    id: 'titan',
    gravity: 1.352,
    name: 'Titan',
    tip: 'Saturn’s largest moon: one and a half bar of cold nitrogen that thins out very slowly in the weak gravity. There is still air to notice 300 km up.',
    surfaceName: 'Surface',
    maxAltitudeKm: 500,
    vacuumKm: 450,
    airR: 299.1,
    hasOxygen: false,
    // About 5% methane near the surface, as the Huygens probe measured; less higher up, which is not followed.
    air: [{ name: 'N2', share: 0.95 }, { name: 'CH4', share: 0.05 }],
    ...TITAN,
    marks: [
      { at: 0, label: 'Surface' },
      { at: 50, label: '50 km' },
      { at: 200, label: '200 km' },
      { at: 450, label: 'Vacuum' },
    ],
    thinningKm: 50,
    sky: { top: [0.34, 0.21, 0.08], horizon: [0.6, 0.38, 0.14], topFadeKm: [90, 360], horizonFadeKm: [120, 430], starsKm: [220, 430] },
    ground: '#2b1c10',
  },
};

export const WORLD_IDS = Object.keys(WORLDS) as WorldId[];

export function isWorldId(v: unknown): v is WorldId {
  return typeof v === 'string' && Object.hasOwn(WORLDS, v);
}

/** The world a flight state is on: Earth unless it names another it knows. */
export function worldOf(flight: { world?: WorldId }): World {
  return isWorldId(flight.world) ? WORLDS[flight.world] : WORLDS.earth;
}
