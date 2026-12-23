// Fission fragments followed one at a time through a magnet's field.
//
// A fission fragment rocket's exhaust is not a gas. Each fragment is a heavy, highly charged atom
// that flies in a straight line unless a magnetic field bends it, and in the engine's vacuum it
// meets nothing else but the fuel. So the honest way to work out where the fragments go is to
// follow a sample of them: start each where a fission happens, in the direction it happens to
// go, bend its path by the field at every step, and see whether it leaves by the bore, strikes a
// wall, or is still going round when the count stops.
//
// The fuel's drag on the fragments is NOT modelled here. In the dust engine that drag is most of
// the story (see docs/future-work.md), so the shares this gives are the magnet's part alone.

import { loopsField, loopsFlux, type Loop } from './loopField';

const C = 299792458;
/** One atomic mass unit as energy, MeV, and as mass, kg; the charge on a proton, C. */
const U_MEV = 931.494;
const U_KG = 1.66053907e-27;
const E_CHARGE = 1.602176634e-19;

/** One of the two pieces an atom splits into. */
export interface FragmentKind {
  id: 'light' | 'heavy';
  /** Mass, atomic mass units */
  massU: number;
  /** Energy of motion at birth, MeV */
  energyMeV: number;
  /** Charge as it flies, in proton charges: most of its electrons stay on */
  charge: number;
}

/**
 * The two fragments of a typical uranium fission. Masses and energies are the usual textbook
 * pair (about 95 and 139 units, 100 and 68 MeV), which share the momentum equally as they must.
 * The charges are the ones Chapline, Dickson and Schnitzler use (1988, OSTI 6868318): 22 for
 * the light fragment at 5% of light speed and 16 for the heavy one at 3%.
 */
export const FRAGMENT_KINDS: [FragmentKind, FragmentKind] = [
  { id: 'light', massU: 95, energyMeV: 100, charge: 22 },
  { id: 'heavy', massU: 139, energyMeV: 68, charge: 16 },
];

/** How fast a fragment starts out, m/s. Under 5% of light speed, so Newton's sums are within 0.2%. */
export function fragmentSpeed(kind: FragmentKind): number {
  return C * Math.sqrt((2 * kind.energyMeV) / (kind.massU * U_MEV));
}

/** A fragment's stiffness against a magnet, tesla metres: the field times the radius of the circle it turns. */
export function fragmentRigidity(kind: FragmentKind): number {
  return (kind.massU * U_KG * fragmentSpeed(kind)) / (kind.charge * E_CHARGE);
}

/**
 * The inside of the engine as the fragments meet it, all of it round one axis. x runs aft. The
 * chamber is a drum from x = 0 (its forward wall) to its length; its aft wall has a round bore
 * through it, of the given length; behind the bore is open space.
 */
export interface FragmentEngine {
  chamberRadiusM: number;
  chamberLengthM: number;
  boreRadiusM: number;
  boreLengthM: number;
  /** How far behind the bore's mouth a fragment is followed before it is counted as out */
  endM: number;
  /** The magnet's field at (x, r), tesla: along the axis and away from it */
  field: (x: number, r: number) => { bx: number; br: number };
  /** The field's flux function at (x, r), T m² (see loopField.ts): used only to check the paths */
  flux: (x: number, r: number) => number;
  /** Coils standing in the open behind the engine, which a fragment can fly into: where each is, its radius, and half its thickness, m */
  rings?: { x: number; r: number; thickM: number }[];
  /** Where the engine's parts are, for a picture of it: the moderator block, and each coil that is switched on */
  layout?: { block: { fromM: number; toM: number; radiusM: number }; coils: { part: 'side' | 'mirror' | 'nozzle'; x: number; r: number }[] };
}

/** An engine whose field is that of loops of current. */
export function loopsEngine(loops: Loop[], shape: Omit<FragmentEngine, 'field' | 'flux'>): FragmentEngine {
  return { ...shape, field: (x, r) => loopsField(loops, x, r), flux: (x, r) => loopsFlux(loops, x, r) };
}

export type Vec3 = [number, number, number];
export type FragmentWall = 'forward' | 'side' | 'aft' | 'bore' | 'nozzle';

export interface FragmentPath {
  fate: 'out' | 'wall' | 'circling';
  /** Which wall, when it struck one */
  wall?: FragmentWall;
  /** How far it leans from the axis as it leaves, degrees (when out) */
  angleDeg: number;
  /** Where it ended: along the axis and away from it, m */
  x: number;
  r: number;
  steps: number;
  /** The most its speed strayed from its starting speed, as a share. A field cannot change a speed. */
  speedDrift: number;
  /**
   * The most its spin about the axis strayed, as a share of its momentum times the chamber's
   * radius. In a field that is the same all the way round, that spin (with the field's own part
   * counted in) cannot change, and the method does not keep it by construction: so this is the
   * real check on each path.
   */
  spinDrift: number;
  /** x, y, z of each recorded point, m (only when asked for) */
  path?: number[];
}

export interface FollowOptions {
  /** How far a fragment is followed before it is counted as still circling, m. */
  maxPathM?: number;
  /** The most a fragment turns in one step, radians. */
  stepRad?: number;
  /** The furthest it moves in one step, m. */
  stepM?: number;
  record?: boolean;
}

/** Three hundred metres is about a hundred crossings of the study's engine: thirty millionths of a second. */
export const MAX_PATH_M = 300;

/**
 * Follows one fragment from `start` (x, y, z in metres) in direction `dir` until it leaves,
 * strikes a wall, or has gone `maxPathM`. The step is Boris's (1970), the standard one for a
 * charged particle in a magnetic field: it turns the velocity without changing its length.
 */
export function followFragment(engine: FragmentEngine, kind: FragmentKind, start: Vec3, dir: Vec3, opt: FollowOptions = {}): FragmentPath {
  const maxPath = opt.maxPathM ?? MAX_PATH_M;
  const stepRad = opt.stepRad ?? 0.05;
  const stepM = opt.stepM ?? 0.025;
  const speed = fragmentSpeed(kind);
  const mass = kind.massU * U_KG;
  const qm = (kind.charge * E_CHARGE) / mass;
  const norm = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  let [x, y, z] = start;
  let vx = (dir[0] / norm) * speed;
  let vy = (dir[1] / norm) * speed;
  let vz = (dir[2] / norm) * speed;

  const exitX = engine.chamberLengthM + engine.boreLengthM;
  const path: number[] | undefined = opt.record ? [x, y, z] : undefined;
  // Spin about the axis, per unit mass: r times the speed round the axis, plus the field's part.
  const spinOf = (ax: number, ay: number, az: number, wy: number, wz: number) => ay * wz - az * wy + qm * engine.flux(ax, Math.hypot(ay, az));
  // Its starting value is read at the first step, midway through the turn like every later reading.
  let spin0: number | null = null;
  const spinScale = speed * engine.chamberRadiusM;
  let speedDrift = 0;
  let spinDrift = 0;
  let gone = 0;
  let steps = 0;
  const done = (fate: FragmentPath['fate'], wall?: FragmentWall): FragmentPath => ({
    fate, wall, x, r: Math.hypot(y, z), steps, speedDrift, spinDrift, path,
    angleDeg: (Math.atan2(Math.hypot(vy, vz), vx) * 180) / Math.PI,
  });

  // The field's strength where the fragment last was, which sets the next step's length.
  const first = engine.field(x, Math.hypot(y, z));
  let b = Math.hypot(first.bx, first.br);

  while (gone < maxPath) {
    const dt = Math.min(b > 0 ? stepRad / (qm * b) : Infinity, stepM / speed);
    const wasInChamber = x <= engine.chamberLengthM;

    // Each step stands on its own: half the move, the whole turn in the field found there, the
    // other half of the move. That stays accurate when the step's length changes from one step
    // to the next, as it does wherever the field's strength changes. (The commoner leapfrog,
    // with the turn and the move half a step apart, loses an order of accuracy when it does,
    // and showed it here as a steady creep in the spin.)
    x += 0.5 * vx * dt; y += 0.5 * vy * dt; z += 0.5 * vz * dt;
    const r = Math.hypot(y, z);
    const { bx, br } = engine.field(x, r);
    const by = r > 0 ? (br * y) / r : 0;
    const bz = r > 0 ? (br * z) / r : 0;
    b = Math.hypot(bx, br);

    // Boris: a half turn's vector t, then the turn itself.
    const h = 0.5 * qm * dt;
    const tx = h * bx, ty = h * by, tz = h * bz;
    const px = vx + (vy * tz - vz * ty);
    const py = vy + (vz * tx - vx * tz);
    const pz = vz + (vx * ty - vy * tx);
    const s = 2 / (1 + tx * tx + ty * ty + tz * tz);
    const nx = vx + s * (py * tz - pz * ty);
    const ny = vy + s * (pz * tx - px * tz);
    const nz = vz + s * (px * ty - py * tx);

    // The spin is read where the field was read, with the velocity midway through the turn.
    const spin = spinOf(x, y, z, 0.5 * (vy + ny), 0.5 * (vz + nz));
    if (spin0 === null) spin0 = spin;
    spinDrift = Math.max(spinDrift, Math.abs(spin - spin0) / spinScale);
    vx = nx; vy = ny; vz = nz;
    speedDrift = Math.max(speedDrift, Math.abs(Math.hypot(vx, vy, vz) / speed - 1));

    x += 0.5 * vx * dt; y += 0.5 * vy * dt; z += 0.5 * vz * dt;
    gone += speed * dt;
    steps++;
    if (path) path.push(x, y, z);

    const rr = Math.hypot(y, z);
    if (x < 0) return done('wall', 'forward');
    if (x <= engine.chamberLengthM) {
      if (rr > engine.chamberRadiusM) return done('wall', 'side');
    } else if (x <= exitX) {
      if (rr > engine.boreRadiusM) return done('wall', wasInChamber ? 'aft' : 'bore');
    } else {
      if (engine.rings) for (const ring of engine.rings) if (Math.hypot(x - ring.x, rr - ring.r) < ring.thickM) return done('wall', 'nozzle');
      if (Math.hypot(x - exitX, rr) >= engine.endM) return done('out');
    }
  }
  return done('circling');
}

/** A small repeatable source of random numbers (mulberry32), so a count can be run again and give the same answer. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface FragmentStart { kind: FragmentKind; start: Vec3; dir: Vec3 }

/**
 * `fissions` fissions spread evenly through the chamber (the fuel taken as filling it evenly:
 * an assumption), each throwing a light and a heavy fragment back to back in a direction picked
 * evenly from all directions.
 */
export function sampleFissions(engine: FragmentEngine, fissions: number, seed: number): FragmentStart[] {
  const rand = rng(seed);
  const out: FragmentStart[] = [];
  for (let i = 0; i < fissions; i++) {
    const x = rand() * engine.chamberLengthM;
    const r = engine.chamberRadiusM * Math.sqrt(rand());
    const cos = 2 * rand() - 1;
    const sin = Math.sqrt(1 - cos * cos);
    const turn = 2 * Math.PI * rand();
    const dir: Vec3 = [cos, sin * Math.cos(turn), sin * Math.sin(turn)];
    const norm = Math.hypot(dir[0], dir[1], dir[2]);
    dir[0] /= norm; dir[1] /= norm; dir[2] /= norm;
    // Round the axis every place is the same, so the fission is put in the plane z = 0.
    const start: Vec3 = [x, r, 0];
    out.push({ kind: FRAGMENT_KINDS[0], start, dir });
    out.push({ kind: FRAGMENT_KINDS[1], start: [x, r, 0], dir: [-dir[0], -dir[1], -dir[2]] });
  }
  return out;
}

export interface FragmentCount {
  fragments: number;
  out: number;
  wall: Record<FragmentWall, number>;
  circling: number;
  /** The share of the fragments that leave by the bore */
  shareOut: number;
  /** The share of all the fragments' energy that leaves with them */
  energyShareOut: number;
  /** The push along the axis from those that leave, as a share of the push if every fragment left straight aft */
  pushShare: number;
  /** The average lean from the axis of those that leave, degrees */
  meanAngleDeg: number;
  /** The lean within which 90% of the leaving fragments' push is found, degrees */
  angle90Deg: number;
  worstSpeedDrift: number;
  worstSpinDrift: number;
}

/** Follows the fragments of `fissions` fissions and counts where they end. */
export function fragmentCount(engine: FragmentEngine, fissions: number, seed: number, opt: FollowOptions = {}): FragmentCount {
  const starts = sampleFissions(engine, fissions, seed);
  const wall: Record<FragmentWall, number> = { forward: 0, side: 0, aft: 0, bore: 0, nozzle: 0 };
  let out = 0, circling = 0;
  let energy = 0, energyOut = 0, momentum = 0, push = 0, angleSum = 0;
  let worstSpeedDrift = 0, worstSpinDrift = 0;
  const leaving: { angle: number; push: number }[] = [];
  for (const f of starts) {
    const p = followFragment(engine, f.kind, f.start, f.dir, opt);
    const mom = f.kind.massU * fragmentSpeed(f.kind);
    energy += f.kind.energyMeV;
    momentum += mom;
    worstSpeedDrift = Math.max(worstSpeedDrift, p.speedDrift);
    worstSpinDrift = Math.max(worstSpinDrift, p.spinDrift);
    if (p.fate === 'out') {
      out++;
      energyOut += f.kind.energyMeV;
      const along = mom * Math.cos((p.angleDeg * Math.PI) / 180);
      push += along;
      angleSum += p.angleDeg;
      leaving.push({ angle: p.angleDeg, push: along });
    } else if (p.fate === 'wall') wall[p.wall!]++;
    else circling++;
  }
  leaving.sort((a, b) => a.angle - b.angle);
  let run = 0;
  let angle90Deg = 0;
  for (const l of leaving) {
    run += l.push;
    angle90Deg = l.angle;
    if (run >= 0.9 * push) break;
  }
  return {
    fragments: starts.length, out, wall, circling,
    shareOut: out / starts.length,
    energyShareOut: energy > 0 ? energyOut / energy : 0,
    pushShare: momentum > 0 ? push / momentum : 0,
    meanAngleDeg: out > 0 ? angleSum / out : 0,
    angle90Deg,
    worstSpeedDrift, worstSpinDrift,
  };
}

export interface StudyMagnets {
  /** The field at the middle of the dust from the coil round the engine alone, tesla. The study: "about 1 Tesla". */
  fieldT?: number;
  /** What the mirror magnet adds at the middle of the forward wall, tesla. An assumption. */
  mirrorT?: number;
  /** The field the nozzle's coils give on the axis at the first of them, tesla. An assumption. */
  nozzleT?: number;
  /** The engine's size beside the study's 5.7 m: every length is multiplied by it, and the fields kept. */
  scale?: number;
}

/** Scales a set of loops' currents so that together they give `tesla` on the axis at `x`. */
function scaledTo(loops: Loop[], x: number, tesla: number): Loop[] {
  const unit = loopsField(loops.map((l) => ({ ...l, currentA: 1 })), x, 0).bx;
  return tesla === 0 || !(unit > 0) ? [] : loops.map((l) => ({ ...l, currentA: tesla / unit }));
}

/**
 * The dust engine of Werka's study (NASA NIAC, 2012), as far as the study describes it.
 *
 * FROM THE STUDY: an engine 5.7 m across and under 3 m tall; a figure marked 5.4 m and 0.8 m,
 * read here as the drum the dust sits in; a bore 2 m across in the base; a nozzle nearly 30 feet
 * tall, drawn as a trumpet of coils opening out to rather more than the engine's width; three
 * magnets, namely a mirror magnet at the forward end, a collimating coil round the engine's
 * side, and beam-straightening coils down the nozzle; and "about 1 Tesla".
 *
 * ASSUMED, because the study's own layout is in an appendix that is not in either public copy:
 * where each coil's turns sit, their radii and thickness, how the 1 tesla is shared between them,
 * that the nozzle opens out in a straight line to 7 m across, and that the 2.8 m of height is the
 * 0.8 m drum with a metre of moderator at each end.
 */
export function studyFragmentEngine(magnets: StudyMagnets = {}): FragmentEngine {
  const { fieldT = 1, mirrorT = 1, nozzleT = 1, scale: k = 1 } = magnets;
  const chamberLengthM = 0.8 * k;
  const boreLengthM = 1 * k;
  const exitX = chamberLengthM + boreLengthM;
  // Round the engine's side, over its whole height: eight turns, to stand for a winding.
  const side = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ x: (-1 + (i * 2.8) / 7) * k, r: 2.85 * k, currentA: 1 }));
  // At the forward end, half the drum's radius.
  const mirror = [{ x: -1 * k, r: 1.4 * k, currentA: 1 }];
  // Down the nozzle, opening out from just outside the bore to 3.5 m in radius at its end.
  const nozzle = [1, 3.5, 6, 8.5].map((d) => ({ x: exitX + d * k, r: (1.3 + (2.2 * d) / 8.7) * k, currentA: 1 }));
  const sideOn = scaledTo(side, chamberLengthM / 2, fieldT);
  const mirrorOn = scaledTo(mirror, 0, mirrorT);
  const nozzleOn = scaledTo(nozzle, exitX + 1 * k, nozzleT);
  const loops = [...sideOn, ...mirrorOn, ...nozzleOn];
  const rings = nozzle.map((l) => ({ x: l.x, r: l.r, thickM: 0.1 * k }));
  const part = (name: 'side' | 'mirror' | 'nozzle', on: Loop[]) => on.map((l) => ({ part: name, x: l.x, r: l.r }));
  const layout = {
    block: { fromM: -1 * k, toM: 1.8 * k, radiusM: 2.85 * k },
    coils: [...part('side', sideOn), ...part('mirror', mirrorOn), ...part('nozzle', nozzleOn)],
  };
  const shape = { chamberRadiusM: 2.7 * k, chamberLengthM, boreRadiusM: 1 * k, boreLengthM, endM: 10 * k, rings, layout };
  if (loops.length === 0) return { ...shape, field: () => ({ bx: 0, br: 0 }), flux: () => 0 };
  return loopsEngine(loops, shape);
}
