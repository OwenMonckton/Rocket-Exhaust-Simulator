// Friction in a very small nozzle. The gas that touches a nozzle's wall is slowed by it, and in a
// nozzle a millimetre across there is little gas that is not near the wall. What decides how much
// is lost is the throat Reynolds number: how the flow's momentum compares with the gas's
// stickiness. A big engine's is in the millions and the loss is a fraction of a percent, already
// inside the usual nozzle efficiency; a resistojet's or an arcjet's is in the hundreds or
// thousands, and the loss is 5 to 25%.

/** A gas's viscosity as a power of temperature: `mu` Pa s at `t0` K, rising as T to the `n`. */
interface Runny { molarMass: number; mu: number; t0: number; n: number }

/**
 * The gases a heated-gas engine's exhaust is mostly made of. Handbook figures, good to about 10%
 * over the temperatures a nozzle sees. Hydrogen and nitrogen agree with the calibration figures
 * in NASA CR-174763 (8.84e-6 Pa s at 294 K and 1.761e-5 at 295 K).
 */
const RUNNY: Record<string, Runny> = {
  H2: { molarMass: 2.016, mu: 8.9e-6, t0: 300, n: 0.68 },
  He: { molarMass: 4.003, mu: 1.99e-5, t0: 300, n: 0.66 },
  N2: { molarMass: 28.013, mu: 1.78e-5, t0: 300, n: 0.67 },
  CO: { molarMass: 28.01, mu: 1.78e-5, t0: 300, n: 0.67 },
  O2: { molarMass: 31.999, mu: 2.07e-5, t0: 300, n: 0.69 },
  H2O: { molarMass: 18.015, mu: 3.8e-5, t0: 1000, n: 0.86 },
  CO2: { molarMass: 44.01, mu: 4.1e-5, t0: 1000, n: 0.72 },
  NH3: { molarMass: 17.031, mu: 1.0e-5, t0: 300, n: 1.0 },
  CH4: { molarMass: 16.043, mu: 1.1e-5, t0: 300, n: 0.8 },
};

/** The rule of thumb is not carried past this: nothing here knows how a plasma flows. */
const RULE_T_MAX = 6000;

/**
 * The viscosity (Pa s) of a gas at `tK`, from its make-up (`exhaust`: mole shares by species name,
 * which need not add up to 1). Species it has figures for are mixed by Herning and Zipperer's rule
 * (each weighted by its share times the square root of its molar mass). With none it knows, the
 * Rocketdyne rule of thumb from the gas's mean `molarMass` (Huzel and Huang): right to about 10%
 * for a flame's gas, but 40% low for hydrogen and worse for helium, which is why those are listed.
 */
export function gasViscosity(exhaust: { name: string; share: number }[], molarMass: number, tK: number): number {
  let top = 0;
  let bottom = 0;
  for (const { name, share } of exhaust) {
    const g = RUNNY[name];
    if (!g || !(share > 0)) continue;
    const w = share * Math.sqrt(g.molarMass);
    top += w * g.mu * (tK / g.t0) ** g.n;
    bottom += w;
  }
  if (bottom > 0) return top / bottom;
  return 1.184e-7 * Math.sqrt(molarMass) * Math.min(tK, RULE_T_MAX) ** 0.6;
}

/**
 * The throat Reynolds number as the nozzle test reports define it: four times the flow (kg/s)
 * through one throat, over pi, the throat's diameter (m) and the gas's viscosity there (Pa s).
 */
export function throatReynolds(massFlow: number, throatDia: number, viscosity: number): number {
  return (4 * massFlow) / (Math.PI * throatDia * viscosity);
}

/** What a bell of usual length already loses to everything but its shape (engine.ts). */
const USUAL_LOSS = 0.0225;
const FRICTION_K = 3.3;
/** The Reynolds number above which the usual nozzle efficiency is taken to cover friction. Every engine that burns is above it. */
export const FRICTION_COVERED_RE = 1e6;
/** No nozzle is charged more than this for friction: below Reynolds 50 or so the fit says nothing. */
const FRICTION_MOST = 0.4;

/** The share of the ideal Isp that friction takes on top of the usual loss, at throat Reynolds number `re`. */
function extraLoss(re: number): number {
  if (Number.isNaN(re)) return 0;
  if (!(re > 0)) return FRICTION_MOST;
  return Math.min(FRICTION_MOST, Math.max(0, FRICTION_K * (1 / Math.sqrt(re) - 1 / Math.sqrt(FRICTION_COVERED_RE))));
}

/**
 * The share of its ideal Isp (for its own area ratio and shape) a nozzle keeps at throat Reynolds
 * number `re`: the usual loss, and 3.3 over the square root of `re` on top. Fitted here to NASA's
 * measurements of cold hydrogen through 20-degree cones of area ratio 25 to 200, at Reynolds
 * numbers from 200 to 8,000 (Whalen, TM-100130; Grisnik, Smith and Saltz, TM-89858): right on
 * average over the nineteen points read, typically within three points and at worst eight (the
 * nozzles themselves differ by that much at the lowest Reynolds numbers). The one published formula (Spisz, Brinich and Jack, NASA TN
 * D-3056, 1965) has the same square root but charges about twice as much, and its own data sit
 * well below the later ones. Nitrogen loses a little less than hydrogen at the bottom of that
 * range; no account is taken of it.
 */
export function frictionKeeps(re: number): number {
  return 1 - USUAL_LOSS - extraLoss(re);
}

/**
 * The share of its thrust a nozzle keeps once friction is charged on top of the usual nozzle
 * efficiency: 1 for any nozzle the usual efficiency covers, falling smoothly below that.
 */
export function nozzleFriction(re: number): number {
  return frictionKeeps(re) / (1 - USUAL_LOSS);
}
