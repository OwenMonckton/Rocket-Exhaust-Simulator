// One Orion charge's blast laid out on the gas solver's grid: the units it is measured in, how far
// the grid reaches, the cells it starts from, and the push on the plate from what the solver reads.
// Everything here is plain arithmetic, so it can be checked in node without a GPU.
import { FIREBALL_HEAT_J_KG, type BlastStart } from '../physics/blast';
import { CONE_HALF } from '../physics/pulse';
import { SIM_NX, SIM_NY } from './fluidSim';

/** What one solver unit is worth. Length is the plate's radius, speed the debris speed, mass the charge's. */
export interface BlastUnits { lengthM: number; speed: number; massKg: number; density: number; pressure: number; timeS: number; impulseNs: number }

export function blastUnits(start: BlastStart): BlastUnits {
  const lengthM = start.plateRadiusM;
  const speed = start.debrisSpeed;
  const massKg = start.chargeMassKg;
  const density = massKg / lengthM ** 3;
  return { lengthM, speed, massKg, density, pressure: density * speed ** 2, timeS: lengthM / speed, impulseNs: massKg * speed };
}

/** The grid's extent in plate radii. x = 0 is the plate's face; the charge is at x = standoff; `upstream` radii lie behind the face. */
export interface BlastGrid { span: number; upstream: number; cell: number; plateCells: number; plateThickness: number; standoff: number }

/**
 * The share of the grid's length that lies behind the plate's face. Tying it to the span, rather
 * than to the view, means the cells only move when the span itself steps.
 */
const UPSTREAM_SHARE = 1 / 8;

/** The smallest length of 4 x 2^(n/8) radii that is at least `needed`: steps about 9% apart, as `gridLength` takes. */
function stepped(needed: number): number {
  return 4 * 2 ** (Math.ceil(8 * Math.log2(needed / 4) - 1e-9) / 8);
}

/** `across` and `up`: how far the view reaches from the plate's face to the right edge, and from the centreline to the top, in plate radii. */
export function blastGrid(across: number, up: number, standoff: number): BlastGrid {
  const ahead = Math.max(across, standoff + Math.max(1, 0.25 * standoff));
  const needed = Math.max(
    ahead / (1 - UPSTREAM_SHARE),
    // At least one radius behind the face.
    1 / UPSTREAM_SHARE,
    // Tall enough for the view and for the plate with half a radius of open grid beyond its rim.
    (Math.max(up, 1.5) * SIM_NX) / SIM_NY,
  );
  const span = stepped(needed);
  const cell = span / SIM_NX;
  return {
    span,
    upstream: UPSTREAM_SHARE * span,
    cell,
    // From the span, with room for rounding: floor(1 / cell) is right on the spans of a whole number of cells per radius only by the luck of rounding.
    plateCells: Math.floor(SIM_NX / span + 1e-9),
    // The solver's rule for a wall gas must not leak through.
    plateThickness: Math.max(3 * cell, 0.05),
    standoff,
  };
}

export interface BlastCells { state: Float32Array; scalar: Float32Array; ambient: { density: number; pressure: number }; maxSpeed: number }

/**
 * The fastest any part of the slug may start, in debris speeds. An assumption, the build plan's: the
 * debris speed is a mean, and a spread half as fast again keeps the solver's time step sensible.
 */
const SLUG_TOP_SPEED = 1.5;
/**
 * Speed of sound in the still, thin gas that stands in for a vacuum, in debris speeds. An assumption,
 * the build plan's: cold enough to be still beside debris more than thirty times faster.
 */
const VACUUM_SOUND = 0.03;
/**
 * The vacuum stand-in is at most this share of the debris' mass in the cone from the charge to the
 * plate. An assumption, the design's: under a hundredth, so it barely slows the debris.
 */
const VACUUM_SHARE = 0.01;
/**
 * The thinnest the vacuum stand-in may be, in units of the charge's mass over a cube one plate
 * radius on a side. An assumption, the build plan's: the solver cannot hold an empty cell, and
 * thinner gas than this, beside a slug some ten thousand times denser, gains nothing.
 */
const VACUUM_FLOOR = 1e-5;
/**
 * Fewest cells across the radius of the ball the slug and the rest start in. An assumption, the
 * build plan's: enough cells for the slug's cone to be a shape on the grid and not a speck.
 */
const SLUG_MIN_CELLS = 6;
/**
 * Radius of that ball as a share of the standoff, when that is larger. An assumption, the build
 * plan's: the charge's material starts well clear of the plate, a twelfth of the way there.
 */
const SLUG_STANDOFF_SHARE = 0.08;

/** Radius of the ball round the charge that the slug and the rest of the charge start in, in plate radii. */
export function slugReach(grid: BlastGrid): number {
  return Math.max(SLUG_MIN_CELLS * grid.cell, SLUG_STANDOFF_SHARE * grid.standoff);
}

/** The starting cells of one blast, in solver units (see `BlastUnits`). */
export function blastCells(start: BlastStart, units: BlastUnits, grid: BlastGrid): BlastCells {
  const { cell, upstream, standoff, plateCells, plateThickness } = grid;
  const gamma = start.gamma;
  const plateRadius = plateCells * cell;
  const debrisMass = start.debrisMassKg / units.massKg;
  const restMass = start.restMassKg / units.massKg;
  const debrisMomentum = start.debrisMomentumNs / units.impulseNs;
  const kinetic = start.kineticJ / (units.massKg * units.speed ** 2);

  const hasAir = start.airDensity > 0;
  let density: number, pressure: number;
  if (hasAir) {
    density = start.airDensity / units.density;
    pressure = start.airPressure / units.pressure;
  } else {
    // Thin enough that all of it between the charge and the plate weighs under a hundredth of the
    // debris, and cold enough to be still.
    const cone = (Math.PI * standoff) / 3;
    density = Math.max(VACUUM_FLOOR, (VACUUM_SHARE * debrisMass) / cone);
    pressure = (density * VACUUM_SOUND ** 2) / gamma;
  }
  const ambientEnergy = pressure / (gamma - 1);
  const reach = slugReach(grid);
  const tanCone = Math.tan(CONE_HALF);

  const xAt = (i: number) => (i + 0.5) * cell - upstream;
  const rAt = (j: number) => (j + 0.5) * cell;
  const ring = (j: number) => 2 * Math.PI * rAt(j) * cell * cell;
  const solid = (x: number, j: number) => j < plateCells && x >= -plateThickness && x < 0;
  // The straight line from the charge to a cell behind the face crosses the face's plane at this
  // radius; inside the plate's rim it went through steel.
  const shadowed = (x: number, r: number) => x < 0 && (r * standoff) / (standoff - x) < plateRadius;

  // The X-rays heat the air evenly, kilogram for kilogram, out to the fireball's radius, but never
  // in a ball smaller than the charge's own: a fireball only a few cells across would be all edge.
  // Where the whole ball fits in the grid, the heat per volume is set from the ball's volume as the
  // grid measures it, so the grid holds exactly the X-rays' heat less what the plate shadows or
  // fills; the shadow is not made up elsewhere. Where the ball runs past the grid's edge, the heat
  // per volume is the plain rule and what falls outside is simply not in the grid. The two agree
  // where they meet, since a ball that big is the fireball itself.
  const fireball = Math.max(start.fireballRadiusM / units.lengthM, reach);
  let heat = 0;
  if (hasAir) {
    heat = (start.airDensity * FIREBALL_HEAT_J_KG) / units.pressure;
    const fits = standoff - fireball >= -upstream && standoff + fireball <= grid.span - upstream && fireball <= SIM_NY * cell;
    if (fits) {
      let ballVolume = 0;
      for (let j = 0; j < SIM_NY && rAt(j) <= fireball; j++)
        for (let i = 0; i < SIM_NX; i++) if (Math.hypot(xAt(i) - standoff, rAt(j)) <= fireball) ballVolume += ring(j);
      if (ballVolume > 0) heat = start.xrayHeatJ / (units.massKg * units.speed ** 2) / ballVolume;
    }
  }

  // The slug and the rest are laid out first as shapes, then given their exact mass, momentum and
  // energy from sums over the very cells they landed on. The ball is only a few cells across on a
  // coarse grid, so the sums of the smooth shapes miss the totals by several per cent; measured and
  // rescaled, the grid starts with what the charge carries, whatever the cell size.
  let slugVolume = 0, slugSpread = 0, slugFar = 0, restVolume = 0;
  for (let j = 0; j < SIM_NY; j++) {
    const r = rAt(j);
    if (r > reach) break;
    for (let i = 0; i < SIM_NX; i++) {
      const x = xAt(i), dx = x - standoff, d = Math.hypot(dx, r);
      if (d > reach || solid(x, j)) continue;
      restVolume += ring(j);
      // Inside the cone about the line from the charge to the plate.
      if (dx < 0 && r <= -dx * tanCone) {
        slugVolume += ring(j);
        slugSpread += (d / reach) * ring(j);
        slugFar = Math.max(slugFar, d / reach);
      }
    }
  }
  // Every part of the slug flies straight away from the charge at a speed in proportion to how far
  // out it starts, as debris from a point does once it is free. The top speed is set by the debris'
  // momentum; a smooth cone gives 4/3 of the mean speed, under the cap. On a coarse grid, or where
  // the plate cuts into the ball, the cells can ask for more than the cap: then the fastest cell
  // goes at the cap and the speeds are made more even, part in proportion to the distance and part
  // the same everywhere, just enough that the slug still carries the debris' momentum exactly. Its
  // mean speed is the debris speed, under the cap, so there is always room; were there ever not,
  // momentum would win and every part would go at the mean, over the cap, as maxSpeed would say.
  const slugDensity = slugVolume > 0 ? debrisMass / slugVolume : 0;
  const proportional = slugVolume > 0 ? debrisMomentum / (slugDensity * slugSpread) : 0;
  // `even` is the share of each cell's speed that is the same everywhere; 0 leaves the cells exactly
  // as they were before the cap was made to keep the momentum (the stock engines' recorded
  // measurements were taken on those cells).
  let topSpeed = proportional, even = 0;
  if (proportional * slugFar > SLUG_TOP_SPEED) {
    // momentum = density x cap x ((1 - even) x spread / far + even x volume), for the share that is even.
    const mean = debrisMomentum / (slugDensity * slugVolume);
    const shaped = slugSpread / slugFar;
    even = slugVolume > shaped ? Math.min(1, ((mean / SLUG_TOP_SPEED) * slugVolume - shaped) / (slugVolume - shaped)) : 1;
    topSpeed = even < 1 ? SLUG_TOP_SPEED : mean;
  }
  const restDensity = restVolume > 0 ? restMass / restVolume : 0;

  const state = new Float32Array(SIM_NX * SIM_NY * 4);
  const scalar = new Float32Array(SIM_NX * SIM_NY);
  // The motion each cell of the ball holds, to find what is left over for the rest's heat.
  let ballMotion = 0;
  for (let j = 0; j < SIM_NY; j++) {
    const r = rAt(j);
    for (let i = 0; i < SIM_NX; i++) {
      const n = j * SIM_NX + i;
      const x = xAt(i), dx = x - standoff, d = Math.hypot(dx, r);
      let rho = density, mu = 0, mv = 0, e = ambientEnergy, own = 0;
      if (!solid(x, j)) {
        if (heat > 0 && d <= fireball && !shadowed(x, r)) e += heat;
        if (d <= reach) {
          own = restDensity;
          if (dx < 0 && r <= -dx * tanCone) {
            own += slugDensity;
            const speed = even > 0 ? topSpeed * ((1 - even) * (d / reach / slugFar) + even) : topSpeed * (d / reach);
            mu = (slugDensity * speed * dx) / d;
            mv = (slugDensity * speed * r) / d;
          }
          rho += own;
          const motion = (0.5 * (mu * mu + mv * mv)) / rho;
          e += motion;
          ballMotion += motion * ring(j);
        }
      }
      state[n * 4] = rho;
      state[n * 4 + 1] = mu;
      state[n * 4 + 2] = mv;
      state[n * 4 + 3] = e;
      scalar[n] = own;
    }
  }

  // The rest of the charge carries the motion the yield gives less what the slug holds, the slug's
  // spread of speeds included. It starts as heat spread evenly through its ball, which the gas turns
  // into the rest flying apart evenly within the first few steps; started still, it adds nothing to
  // the momentum along the axis.
  const restHeat = restVolume > 0 ? Math.max(0, kinetic - ballMotion) / restVolume : 0;
  let maxSpeed = 0;
  for (let j = 0; j < SIM_NY; j++) {
    const r = rAt(j);
    for (let i = 0; i < SIM_NX; i++) {
      const n = j * SIM_NX + i;
      const x = xAt(i);
      if (restHeat > 0 && !solid(x, j) && Math.hypot(x - standoff, r) <= reach) state[n * 4 + 3] += restHeat;
      const rho = state[n * 4], mu = state[n * 4 + 1], mv = state[n * 4 + 2];
      const motion = (0.5 * (mu * mu + mv * mv)) / rho;
      const p = (gamma - 1) * (state[n * 4 + 3] - motion);
      maxSpeed = Math.max(maxSpeed, Math.hypot(mu, mv) / rho + Math.sqrt((gamma * p) / rho));
    }
  }

  return { state, scalar, ambient: { density, pressure }, maxSpeed };
}

/** The push on the plate, N s, from the running totals of pressure in the rows beside its face and its back. */
export function platePush(face: Float32Array, back: Float32Array, grid: BlastGrid, units: BlastUnits): number {
  const { cell, plateCells } = grid;
  if (plateCells <= 0) return 0;
  let push = 0;
  for (let j = 0; j < plateCells; j++) push += (face[j] - back[j]) * 2 * Math.PI * (j + 0.5) * cell * cell;
  // The rows reach out to plateCells x cell, a little short of the rim: scaled to the whole plate.
  return (push / (plateCells * cell) ** 2) * units.impulseNs;
}

/**
 * Fewest cells across the plate's radius for a push to be worth showing. Measured, the push the
 * solver gives scatters with how fine the grid is: from 24 cells it settles to about +-4% of where
 * finer grids put it, and below that it is far worse. The table is in docs/future-work.md under
 * "Simulating the Orion blast".
 */
export const MIN_PLATE_CELLS = 24;
