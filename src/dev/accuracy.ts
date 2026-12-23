// A measuring tool for the gas solvers. Not part of the app: nothing imports it.
//
// It runs the real solvers on the GPU, reads the gas state back, and compares it with what
// one-dimensional nozzle theory predicts and with what should be conserved. That theory uses
// the same idealised gas the solvers do, so agreement shows the equations are being solved
// correctly, not that they describe a real engine.
//
// To use it, start the dev server, open the page's console and run:
//
//   const acc = await import('/src/dev/accuracy.ts');
//   console.table(acc.engineTable());
//   console.table(acc.joinTable());
//   console.table(acc.exhaustTable());   // each energy source with each new exhaust type, lit from cold
//   console.table(acc.lightUp(acc.built('reactor', 'none')));   // frame by frame as it lights
//   acc.fingerprints();                  // the plume grid's whole state for four fixed cases, to show a change left them alone
//   acc.engineFingerprint('f-1');        // the same for the engine's grid (pass 0, true to join it to the plume grid)
//   acc.edCase(0, 0.7);                  // an expansion-deflection nozzle lit from cold: its wake and its thrust
//   console.table(acc.edProbe(0, 0.7));  // the flow across its bell at a few stations
//
// The blast of a nuclear pulse charge, in its own solver. These run a frame at a time, so wait for them:
//
//   console.table(await acc.blastSedov());                 // no plate, sea-level air: the blast wave against the point-blast law
//   console.table(await acc.blastVacuum('orion-10m'));     // in a vacuum: arrival, what is conserved, the push
//   console.table(await acc.blastBudget('orion-10m', 1000)); // steps to arrive and to finish, and the push on the way
//   console.table(await acc.blastPushCurve('orion-10m', 1000)); // the push every half arrival time, out to six
//   console.table(await acc.blastEnds());                // every pulse slider at both ends on every world
//   acc.blastCost(64);                                     // milliseconds a frame for 64 steps
//
// One pulse of a magnetic pulse engine, plasma and field together, in its own solver:
//
//   await acc.plasmaField(2000);                           // the hoops' field with no plasma, against the loop formula
//   await acc.plasmaBall({ kind: 'sor', sweeps: 16 });     // a hot ball in a uniform field against the textbook stopping radius
//   await acc.plasmaFlux('mini-mag-orion');                // flux kept at the hoops and in the plasma
//   await acc.plasmaEnergy('mini-mag-orion');              // gas energy plus field energy through a pulse
//   await acc.plasmaPush('mini-mag-orion');                // the push on the hoops and the ship beside the formula's
//   await acc.plasmaVista();                               // VISTA's share of debris energy turned, beside its paper's 32%
//   console.table(await acc.plasmaEnds());                 // every stock engine, and every slider at both ends on three
//   acc.plasmaCost(64, { kind: 'sor', sweeps: 16 });       // milliseconds a frame
//   console.table(await acc.plasmaReach([1, 2, 3]));       // the push check on grids of wider reach, same cell (plasmaSize.ts)
//   console.table(await acc.plasmaReach([2, 3], 'mini-mag-orion', undefined, 3 / 8));   // the same with 3/8 of the grid forward of the ship
//   console.table(await acc.plasmaReach([3, 4], 'vista', undefined, 3 / 8));            // VISTA's share of energy turned on a bigger grid, beside its paper's 32%
//
// Anywhere it takes an engine, it takes an example engine's id or a whole configuration (see `built`).
// Anywhere it takes an altitude in km, it takes a place on another world too: { km: 0, world: 'titan' }.
//
// docs/future-work.md records what it measured.

import { blastStart, type BlastStart } from '../physics/blast';
import { simulate } from '../physics/engine';
import { ED_CAP_RADII, EXHAUSTS, jetLeftWall, ringWallRadius } from '../physics/exhausts';
import { machFromAreaRatio, pressureRatio } from '../physics/nozzle';
import { getPreset } from '../physics/presets';
import { BEAM_PROPELLANTS, isBeamPropellant } from '../physics/electric';
import { beamGas, plasmaExit, type BeamGas } from '../physics/beamGas';
import { beamGasSimInputs, coneHalfAngleDeg, profileCoreSigma, profileSigma, profileThrustSigma, radiusHolding } from '../render/beamGasInputs';
import { altitudeRange, rangesFor, sanitize } from '../physics/engine';
import { BLAST_SHARE, KT_J } from '../physics/pulse';
import { starterEngine, withEnergy, withExhaust } from '../physics/reshape';
import type { EnergyId, EngineConfig, ExhaustId, FlightState, SimResult, WorldId } from '../physics/types';
import { WORLD_IDS } from '../physics/worlds';
import { blastCells, blastGrid, blastUnits, platePush, type BlastCells, type BlastGrid, type BlastUnits } from '../render/blastInputs';
import { createBlastSim, type BlastSim } from '../render/blastSim';
import { ENGINE_NX, ENGINE_NY, createEngineSim, type EngineSim, type EngineSimInputs } from '../render/engineSim';
import { SIM_NX, SIM_NY, createFluidSim, type FluidSim, type SimInputs, type SimWall } from '../render/fluidSim';
import { PLASMA_NX, PLASMA_NY, PLASMA_REACH, setPlasmaReach } from '../render/plasmaSize';
import { stepGas } from '../render/gasSim';
import { GRAIN_END, engineProfile, grainBore, radiusAt } from '../render/geometry';
import { gridLength } from '../render/plume';
import { ED_ENTRY_MACH, airFor, edSimInputs, engineRestPressure, fixedExitFlow, simInputs, spikeSimInputs, wholeNozzleFlow } from '../render/plumeParams';
import { plasmaStart, type PlasmaStart } from '../physics/pulsePlasma';
import { ALFVEN_CAP, BALL_MIN_CELLS, BALL_NOZZLE_SHARE, VACUUM_SHARE, VACUUM_SOUND, plasmaCells, plasmaGrid, plasmaUnits, type PlasmaCells, type PlasmaGrid, type PlasmaUnits } from '../render/plasmaInputs';
import { filledShare, nozzleLine, squeezeOf } from '../render/fieldPush';
import { WALL_SHRINK_MIN, wallPush } from '../render/fieldWall';
import { WALL_RUN_TIME, wallPulse as wallPulseOf, type WallPulse } from '../render/wallInputs';
import { pressureEquation, residualOf, sweep } from '../render/pressureSolve';
import { PLASMA_CFL, PLASMA_FIELD_SOLVE, createPlasmaSim, plasmaShare, type PlasmaSetup, type PlasmaSim, type PushReading } from '../render/plasmaSim';
import { blastArrival } from '../render/pulseView';

interface Context {
  gl: WebGL2RenderingContext;
  engine: EngineSim;
  plume: FluidSim;
  blast: BlastSim;
  fbo: WebGLFramebuffer;
}
let shared: Context | null = null;

function context(): Context {
  if (shared) return shared;
  const gl = document.createElement('canvas').getContext('webgl2', { antialias: false, alpha: false });
  if (!gl) throw new Error('WebGL2 is not available');
  // The solvers expect a full-screen triangle at vertex attribute 0.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const plume = createFluidSim(gl);
  const engine = createEngineSim(gl);
  const blast = createBlastSim(gl);
  if (!plume || !engine || !blast) throw new Error('This browser cannot run the gas simulation');
  return (shared = { gl, engine, plume, blast, fbo: gl.createFramebuffer()! });
}

/**
 * Wait for the graphics card every few frames. The app gives it a frame at a time; run flat out,
 * hundreds of frames of work pile up before anything is read back, and on a slow card the
 * browser takes that for a hung card and resets it (every cell then reads as zero).
 */
function pace(frame: number) {
  if (frame % 5 === 4) context().gl.finish();
}

/** The context for a new run: a fresh one if the graphics card was reset during the last. */
function begin(): Context {
  if (shared?.gl.isContextLost()) shared = null;
  return context();
}

/** A solver's gas state, four numbers a cell: density, momentum (x, r), energy. */
function read(texture: WebGLTexture, width: number, height: number): Float32Array {
  const { gl, fbo } = context();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  const out = new Float32Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, out);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return out;
}

/** An example engine's id, or a whole configuration with a name to report it by. */
type EngineSpec = string | { name: string; cfg: EngineConfig };

/** The engine the app opens on, given an energy source and an exhaust the way the menus give them. */
export function built(energy: EnergyId, exhaust: ExhaustId, change: Partial<EngineConfig> = {}): { name: string; cfg: EngineConfig } {
  const cfg = withExhaust(withEnergy({ ...starterEngine(), ...change }, energy), exhaust);
  return { name: `${energy} ${exhaust}`, cfg };
}

/** An altitude on Earth, km, or a height on another world. */
type Where = number | { km: number; world?: WorldId };

function flightAt(where: Where): FlightState {
  return typeof where === 'number' ? { altitudeKm: where, throttle: 1 } : { altitudeKm: where.km, throttle: 1, world: where.world };
}

function placeName(where: Where): string {
  return typeof where === 'number' ? `${where} km` : `${where.km} km on ${where.world ?? 'earth'}`;
}

interface Case {
  name: string;
  cfg: EngineConfig;
  flight: FlightState;
  result: SimResult;
  inputs: EngineSimInputs;
  g: number;
  /** Design exit Mach number, and the temperature and pressure there over the chamber's */
  exitMach: number;
  exitTemp: number;
  exitPressure: number;
}

/** An engine at an altitude, set up for the engine grid the way the app sets it up. */
function makeCase(spec: EngineSpec, altitudeKm: Where): Case {
  let name: string;
  let cfg: EngineConfig;
  if (typeof spec === 'string') {
    const preset = getPreset(spec);
    if (!preset) throw new Error(`No preset called ${spec}`);
    name = spec;
    cfg = preset.config;
  } else {
    ({ name, cfg } = spec);
  }
  const flight = flightAt(altitudeKm);
  const result = simulate(cfg, flight);
  const profile = engineProfile(cfg);
  const g = result.gamma;
  // A solid motor's gas runs down the bore of a freshly cast grain and comes off its surface, as
  // in the app (runtime.ts).
  const solid = cfg.energy === 'solid';
  const at = (i: number) => (i / ENGINE_NX) * profile.exitX;
  const radii = new Float32Array(ENGINE_NX + 1);
  for (let i = 0; i <= ENGINE_NX; i++) {
    radii[i] = solid ? Math.min(radiusAt(profile, at(i)), grainBore(cfg, at(i))) : radiusAt(profile, at(i));
  }
  let burnTo = 0;
  if (solid) {
    for (let i = 0; at(i) < cfg.chamberLen * GRAIN_END; i++) {
      if (grainBore(cfg, at(i + 0.5)) < 0.999 * (cfg.chamberDia / 2)) burnTo = i + 1;
    }
  }
  const exitMach = machFromAreaRatio(result.expansionRatio, g);
  const exitTemp = 1 / (1 + ((g - 1) / 2) * exitMach * exitMach);
  const exitPressure = Math.pow(exitTemp, g / (g - 1));
  return {
    name,
    cfg,
    flight,
    result,
    g,
    exitMach,
    exitTemp,
    exitPressure,
    inputs: {
      gamma: g,
      fire: 1,
      length: profile.exitX,
      radii,
      restPressure: engineRestPressure(exitPressure, result.pa, result.pc),
      restTemp: Math.min(0.1, 0.2 * exitTemp),
      exitPressure,
      burn: solid ? { from: 0, to: burnTo } : undefined,
    },
  };
}

/** What crosses one column of the engine grid, in that grid's units (chamber state, metres). */
function engineColumn(c: Case, state: Float32Array, i: number) {
  const g = c.g;
  const R = 0.5 * (c.inputs.radii[i] + c.inputs.radii[i + 1]);
  let flow = 0;
  let thrustVac = 0;
  let pressure = 0;
  let mach = 0;
  let area = 0;
  let totalPressure = 0;
  let worstEnthalpy = 0;
  let worstEntropy = 0;
  let machAxis = 0;
  let machWall = 0;
  for (let j = 0; j < ENGINE_NY; j++) {
    const n = (j * ENGINE_NX + i) * 4;
    const rho = state[n];
    const u = state[n + 1] / rho;
    const v = state[n + 2] / rho;
    const p = (g - 1) * (state[n + 3] - 0.5 * rho * (u * u + v * v));
    // Each row is a ring; rows are evenly spaced from the centreline to the wall.
    const a = (2 * Math.PI * (j + 0.5) * R * R) / (ENGINE_NY * ENGINE_NY);
    const m = Math.hypot(u, v) / Math.sqrt((g * p) / rho);
    flow += rho * u * a;
    thrustVac += (rho * u * u + p) * a;
    pressure += p * a;
    mach += m * a;
    area += a;
    // Total enthalpy and entropy never change along a streamline of steady, shock-free flow.
    const enthalpy = (g / (g - 1)) * (p / rho) + 0.5 * (u * u + v * v);
    worstEnthalpy = Math.max(worstEnthalpy, Math.abs(enthalpy / (g / (g - 1)) - 1));
    const entropy = p / Math.pow(rho, g);
    worstEntropy = Math.max(worstEntropy, entropy - 1);
    totalPressure += Math.pow(entropy, -1 / (g - 1)) * rho * u * a;
    if (j === 0) machAxis = m;
    if (j === ENGINE_NY - 1) machWall = m;
  }
  return {
    flow,
    thrustVac,
    pressure: pressure / area,
    mach: mach / area,
    machAxis,
    machWall,
    totalPressure: totalPressure / flow,
    worstEnthalpy,
    worstEntropy,
  };
}

const pct = (v: number) => +(100 * v).toFixed(2);

/**
 * The engine grid on its own, run to a steady state and compared with one-dimensional theory.
 * Every figure is a percentage unless it says otherwise.
 */
export function engineAlone(spec: EngineSpec, altitudeKm: Where = 0, frames = 500) {
  const { engine } = begin();
  const c = makeCase(spec, altitudeKm);
  engine.reset();
  for (let n = 0; n < frames; n++) {
    engine.step(c.inputs);
    pace(n);
  }
  const state = read(engine.texture, ENGINE_NX, ENGINE_NY);

  const g = c.g;
  const columns = Array.from({ length: ENGINE_NX }, (_, i) => engineColumn(c, state, i));
  const exit = columns[ENGINE_NX - 1];
  // Along a solid motor's grain the flow grows as the bore gives off gas; it is measured past it.
  const flows = columns.slice(c.inputs.burn?.to ?? 0).map((k) => k.flow);
  const meanFlow = flows.reduce((a, b) => a + b, 0) / flows.length;
  // The narrowest point past a solid motor's grain, whose bore can be narrower still.
  let throat = c.inputs.burn?.to ?? 0;
  for (let i = throat + 1; i <= ENGINE_NX; i++) if (c.inputs.radii[i] < c.inputs.radii[throat]) throat = i;

  // One-dimensional theory, in the grid's units. With no nozzle the gas leaves at the throat.
  const exitArea = Math.PI * (c.result.flowExitDia / 2) ** 2;
  const throatArea = Math.PI * (c.cfg.throatDia / 2) ** 2;
  const idealFlow = throatArea * Math.sqrt(g) * Math.pow(2 / (g + 1), (g + 1) / (2 * (g - 1)));
  const exitSpeed = c.exitMach * Math.sqrt(g * c.exitTemp);
  const idealThrust = idealFlow * exitSpeed + c.exitPressure * exitArea;
  // What the readouts show, which come from the formula model.
  const formulaThrust = c.result.thrust / c.cfg.chambers / c.result.pc;
  const thrustHere = exit.thrustVac - (c.result.pa / c.result.pc) * exitArea;
  // A dual bell's kink: the share of the gas's total pressure lost across its sharp corner,
  // from two columns before it to four after, and from there to the exit (the corner sends a
  // shock down the outer bell).
  const kink = engineProfile(c.cfg).kink;
  let kinkLoss: number | string = '';
  let kinkToExit: number | string = '';
  if (kink) {
    const k = Math.round((kink.x / c.inputs.length) * ENGINE_NX);
    const before = columns[Math.max(0, k - 2)].totalPressure;
    const after = columns[Math.min(ENGINE_NX - 1, k + 4)].totalPressure;
    kinkLoss = pct(1 - after / before);
    kinkToExit = pct(1 - exit.totalPressure / before);
  }

  return {
    engine: `${c.name} at ${placeName(altitudeKm)}`,
    state: c.result.state,
    'flow vs ideal': pct(meanFlow / idealFlow),
    'flow varies along engine': pct((Math.max(...flows) - Math.min(...flows)) / meanFlow),
    'sonic point, columns past throat': columns.findIndex((k) => k.mach >= 1) - throat,
    'throat Mach': +columns[Math.min(throat, ENGINE_NX - 1)].mach.toFixed(3),
    'exit Mach vs theory': pct(exit.mach / c.exitMach),
    'exit Mach axis / wall': `${exit.machAxis.toFixed(2)} / ${exit.machWall.toFixed(2)}`,
    'exit pressure vs theory': pct(exit.pressure / c.exitPressure),
    'Isp vs ideal': pct(exit.thrustVac / idealThrust / (meanFlow / idealFlow)),
    // The engine's grid on its own knows nothing of a jet that has left the wall.
    'thrust vs readout': jetLeftWall(c.result.state) ? c.result.state : pct(thrustHere / formulaThrust),
    'worst total enthalpy error': pct(Math.max(...columns.map((k) => k.worstEnthalpy))),
    'worst entropy rise': pct(Math.max(...columns.map((k) => k.worstEntropy))),
    'total pressure kept at exit': pct(exit.totalPressure),
    'total pressure lost at kink': kinkLoss,
    'total pressure lost, kink to exit': kinkToExit,
  };
}

/** An engine set up for both grids joined, as the app sets them up. */
function joinedCase(spec: EngineSpec, altitudeKm: Where, across: number) {
  const c = makeCase(spec, altitudeKm);
  const profile = engineProfile(c.cfg);
  const flow = wholeNozzleFlow(c.result);
  const sim = simInputs(c.cfg, c.result, 1, { flow }, airFor(c.flight));
  // The curve of the bell just inside its lip, as the app fits it: with no nozzle, along the
  // chamber narrowing to the throat.
  const fitFrom = EXHAUSTS[c.cfg.exhaust].hasNozzle ? profile.throatX : 0;
  const back = Math.min(2 * flow.radiusM, profile.exitX - fitFrom);
  const u = back / flow.radiusM;
  if (u > 0.05) {
    const radiusBack = radiusAt(profile, profile.exitX - back) / flow.radiusM;
    sim.wallCurve = Math.min(0.2, Math.max(-0.5, (radiusBack - 1 + sim.divergence * u) / (u * u)));
  }
  const length = gridLength(across * 1.05);
  const upstream = Math.min(2, 0.15 * length);
  const cell = (length + upstream) / SIM_NX;
  const plumeStep = { inputs: sim, span: cell * SIM_NX, upstream, wall: null };
  // Where a jet that has left the wall leaves it, as the app tells the engine's grid. (The app
  // runs a very light exhaust's separated jet another way; see runtime.ts.)
  if (jetLeftWall(c.result.state)) {
    const jetRadius = c.result.effectiveExitDia / 2;
    for (let i = 0; i < ENGINE_NX; i++) {
      if ((i / ENGINE_NX) * profile.exitX > profile.throatX && c.inputs.radii[i] >= jetRadius) {
        c.inputs.separatesAt = i;
        break;
      }
    }
  }
  const engineStep = { inputs: c.inputs, link: { mach: flow.mach, unitRadius: flow.radiusM, exitX: 0, exitRadius: 1 } };
  return { c, flow, sim, cell, upstream, plumeStep, engineStep };
}

/** One frame of both grids, `frame` frames after lighting up from cold over `ramp` frames (0: already running). */
function joinedFrame(j: ReturnType<typeof joinedCase>, frame: number, ramp: number) {
  const { engine, plume } = context();
  const fire = frame < ramp ? (frame + 1) / ramp : 1;
  if (fire < 1) {
    stepGas(plume, engine, { ...j.plumeStep, inputs: { ...j.sim, fire } }, { ...j.engineStep, inputs: { ...j.c.inputs, fire } });
  } else {
    stepGas(plume, engine, j.plumeStep, j.engineStep);
  }
  pace(frame);
}

/**
 * Cells of each grid holding nonsense: a solver that has gone unstable somewhere. In the engine's
 * grid that includes gas squeezed past ten times the chamber's density, which a solver running
 * away reaches first; but the cold gas left in an unlit engine can be squeezed that far for a while
 * as it lights (seen with no nozzle), so cells that are not numbers at all are counted apart.
 */
function wildCells(g: number) {
  const { engine, plume } = context();
  const state = read(engine.texture, ENGINE_NX, ENGINE_NY);
  let engineWild = 0;
  let notNumbers = 0;
  // The first and last columns of the engine's grid holding any.
  let from = -1;
  let to = -1;
  for (let n = 0; n < ENGINE_NX * ENGINE_NY; n++) {
    const rho = state[n * 4];
    if (!(rho > 0 && rho < 10) || !(Math.abs(state[n * 4 + 3]) < 100)) {
      engineWild++;
      if (!Number.isFinite(rho) || !Number.isFinite(state[n * 4 + 3])) notNumbers++;
      const i = n % ENGINE_NX;
      if (from < 0 || i < from) from = i;
      to = Math.max(to, i);
    }
  }
  // In the plume grid, a density or pressure that is not a sensible positive number.
  const U = read(plume.texture, SIM_NX, SIM_NY);
  let plumeWild = 0;
  for (let n = 0; n < SIM_NX * SIM_NY; n++) {
    const rho = U[n * 4];
    const ux = U[n * 4 + 1] / rho;
    const vr = U[n * 4 + 2] / rho;
    const p = (g - 1) * (U[n * 4 + 3] - 0.5 * rho * (ux * ux + vr * vr));
    if (!(rho > 0 && rho < 1e6) || !(p > 0 && p < 1e6)) plumeWild++;
  }
  return { engineWild, notNumbers, plumeWild, columns: engineWild ? `${from}-${to} of ${ENGINE_NX}` : '' };
}

/**
 * Both grids lit from cold, as in `joined`, with the cells gone wild counted every `every` frames,
 * and the Mach number on the centreline and at the wall where the gas leaves the engine's grid.
 */
export function lightUp(spec: EngineSpec, altitudeKm: Where = 0, frames = 600, ramp = 60, every = 25) {
  const { engine, plume } = begin();
  const j = joinedCase(spec, altitudeKm, 10);
  engine.reset();
  plume.reset();
  const rows: (string | number)[][] = [];
  for (let n = 0; n < frames; n++) {
    joinedFrame(j, n, ramp);
    if ((n + 1) % every === 0) {
      const { engineWild, notNumbers, plumeWild, columns } = wildCells(j.c.g);
      const exit = engineColumn(j.c, read(engine.texture, ENGINE_NX, ENGINE_NY), ENGINE_NX - 1);
      rows.push([n + 1, engineWild, notNumbers, plumeWild, columns, `${exit.machAxis.toFixed(2)} / ${exit.machWall.toFixed(2)}`]);
    }
  }
  return rows;
}

/**
 * Both grids joined, as the app runs them. Reports the exhaust and the thrust the plume grid
 * carries at a few distances from the nozzle exit (in exit radii), as percentages of what
 * leaves the engine grid. Steady flow conserves both, so every figure should be 100.
 * `across` is how many exit radii of plume the grid covers: fewer means finer cells. `ramp` is
 * how many frames the engine takes to light up from cold first, as it does in the app (60);
 * left at 0 it starts already running, from the one-dimensional solution.
 */
export function joined(spec: EngineSpec, altitudeKm: Where = 0, across = 10, settle = 350, samples = 4, ramp = 0) {
  const { engine, plume } = begin();
  const j = joinedCase(spec, altitudeKm, across);
  const { c, flow, sim, cell, upstream, plumeStep, engineStep } = j;

  engine.reset();
  plume.reset();
  // `ramp` frames of lighting up from cold, as the app does, then `settle` at full power.
  for (let n = 0; n < ramp + settle; n++) joinedFrame(j, n, ramp);

  const g = c.g;
  const stations = [0.1, 1, 2, 4];
  const exhaust = stations.map(() => 0);
  const thrust = stations.map(() => 0);
  // The plume never quite settles, so average a few moments.
  for (let k = 0; k < samples; k++) {
    for (let n = 0; n < 50; n++) {
      stepGas(plume, engine, plumeStep, engineStep);
      pace(n);
    }
    const exit = engineColumn(c, read(engine.texture, ENGINE_NX, ENGINE_NY), ENGINE_NX - 1);
    // The engine grid's figures, turned into the plume grid's units (exit state, exit radii).
    const density = c.exitPressure / c.exitTemp;
    const R2 = flow.radiusM ** 2;
    const engineFlow = (exit.flow / density) * Math.sqrt(density / c.exitPressure) / R2;
    const engineThrust = (exit.thrustVac - (c.result.pa / c.result.pc) * Math.PI * R2) / c.exitPressure / R2;

    const U = read(plume.texture, SIM_NX, SIM_NY);
    const S = read(plume.scalarTexture, SIM_NX, SIM_NY);
    stations.forEach((x, s) => {
      const i = Math.min(SIM_NX - 1, Math.floor((x + upstream) / cell));
      let m = 0;
      let f = 0;
      for (let j = 0; j < SIM_NY; j++) {
        const n = (j * SIM_NX + i) * 4;
        const rho = U[n];
        const ux = U[n + 1] / rho;
        const vr = U[n + 2] / rho;
        const p = (g - 1) * (U[n + 3] - 0.5 * rho * (ux * ux + vr * vr));
        const a = 2 * Math.PI * (j + 0.5) * cell * cell;
        m += S[n] * ux * a;
        f += (rho * ux * ux + p - sim.pAmb) * a;
      }
      exhaust[s] += m / engineFlow / samples;
      thrust[s] += f / engineThrust / samples;
    });
  }
  const row: Record<string, string | number> = {
    engine: `${c.name} at ${placeName(altitudeKm)}`,
    state: c.result.state,
    'cells across exit radius': +(1 / cell).toFixed(1),
  };
  stations.forEach((x, s) => (row[`exhaust at ${x}`] = pct(exhaust[s])));
  stations.forEach((x, s) => (row[`thrust at ${x}`] = pct(thrust[s])));
  const { engineWild, notNumbers, plumeWild } = wildCells(g);
  row['engine cells gone wild'] = engineWild;
  row['engine cells not numbers'] = notNumbers;
  row['plume cells gone wild'] = plumeWild;
  // A graphics card that took too long over a frame is reset, and everything read back after
  // that is zeros: every cell "gone wild". The next run starts on a fresh context.
  if (context().gl.isContextLost()) row['context lost'] = 'yes';
  return row;
}

const ENERGIES: EnergyId[] = ['combustion', 'solid', 'reactor', 'saltwater'];
const NEW_EXHAUSTS: ExhaustId[] = ['cone', 'dualBell', 'none'];

/**
 * Each energy source with each of the cone, the dual bell and no nozzle, on the engine the app
 * opens on, at sea level and in vacuum: the engine's grid on its own against one-dimensional
 * theory, then both grids joined and lit from cold over 60 frames, as in the app.
 */
export function exhaustTable(energies = ENERGIES, exhausts = NEW_EXHAUSTS) {
  const rows: Record<string, string | number>[] = [];
  for (const energy of energies) for (const exhaust of exhausts) for (const km of [0, 100]) {
    const spec = built(energy, exhaust);
    rows.push({ ...engineAlone(spec, km), ...joined(spec, km, 10, 350, 4, 60) });
  }
  return rows;
}

/** The engine grid against theory, for a spread of engines. */
export function engineTable() {
  return [
    engineAlone('merlin-1d', 0),
    engineAlone('raptor-2', 0),
    engineAlone('f-1', 0),
    engineAlone('rs-25', 100),
    engineAlone('merlin-vac', 100),
    engineAlone('rl10b-2', 100),
  ];
}

/** What the plume grid carries against what the engine grid delivers, at three zooms and a spread of engines. */
export function joinTable() {
  return [
    joined('merlin-1d', 0, 5),
    joined('merlin-1d', 0, 10),
    joined('merlin-1d', 0, 22),
    joined('raptor-2', 0, 10),
    joined('rs-25', 0, 14),
    joined('rs-25', 30, 10),
  ];
}

// ---- Fingerprints of the plume grid ----
//
// For showing that a change to the plume solver left the engines it was not meant for exactly as
// they were. Each case runs the plume grid alone, from cold, with inputs that depend on nothing but
// the engine, and sums every number in the grid. The same build on the same graphics card gives the
// same sums every time; a change that reaches a case moves them.

export type FingerprintCase = 'bell' | 'aerospike' | 'extensionSeated' | 'extensionHalf';

const FINGERPRINT_FRAMES = 240;
const FINGERPRINT_RAMP = 60;

/** What the plume grid is given for a case at full fire: inputs, any wall, and the grid's size. */
function fingerprintSetup(name: FingerprintCase, where: Where = 0): { inputs: SimInputs; wall: SimWall | null; length: number; upstream: number } {
  const size = (across: number) => {
    const length = gridLength(across * 1.05);
    return { length, upstream: Math.min(2, 0.15 * length) };
  };
  if (name === 'bell') {
    // Merlin 1D at sea level, the jet as it leaves the whole nozzle.
    const cfg = getPreset('merlin-1d')!.config;
    const r = simulate(cfg, flightAt(where));
    return { inputs: simInputs(cfg, r, 1, { flow: wholeNozzleFlow(r) }, airFor(flightAt(where))), wall: null, ...size(10) };
  }
  if (name === 'aerospike') {
    // The XRS-2200 at sea level: a ring of gas at the lip of a solid spike.
    const cfg = getPreset('xrs-2200')!.config;
    const r = simulate(cfg, flightAt(where));
    return { inputs: spikeSimInputs(cfg, r, 1, engineProfile(cfg).spike!, airFor(flightAt(where))), wall: null, ...size(10) };
  }
  // The RL10B-2 at 60 km, its extension seated or halfway along its travel: a solid curved wall
  // standing in the plume grid, as the app builds it (runtime.ts).
  const cfg = { ...getPreset('rl10b-2')!.config, extDeploy: name === 'extensionSeated' ? 1 : 0.5 };
  const r = simulate(cfg, { altitudeKm: 60, throttle: 1 });
  const ext = engineProfile(cfg).extension!;
  const flow = fixedExitFlow(cfg, r, true)!;
  const wall: SimWall = {
    x0: -ext.shift / flow.radiusM,
    r0: ext.seam.r / flow.radiusM,
    x1: (ext.length - ext.shift) / flow.radiusM,
    r1: cfg.exitDia / 2 / flow.radiusM,
    slope0: ext.seamSlope,
  };
  return { inputs: simInputs(cfg, r, 1, { flow, wallSlope: ext.seamSlope }), wall, ...size(10) };
}

/**
 * The plume grid's state after a case has run from cold: the sum of all its numbers and the sum
 * of their squares, to 17 figures, and how many cells hold something that is not a number.
 * The bell and the aerospike are at sea level unless `where` puts them somewhere else (which is
 * then no longer the fixed case).
 */
export function fingerprint(name: FingerprintCase, where: Where = 0): string {
  const { plume } = begin();
  const { inputs, wall, length, upstream } = fingerprintSetup(name, where);
  plume.reset();
  for (let frame = 0; frame < FINGERPRINT_FRAMES; frame++) {
    const fire = frame < FINGERPRINT_RAMP ? (frame + 1) / FINGERPRINT_RAMP : 1;
    plume.step({ ...inputs, fire }, length + upstream, wall, upstream);
    pace(frame);
  }
  let sum = 0;
  let squares = 0;
  let bad = 0;
  for (const texture of [plume.texture, plume.scalarTexture]) {
    const cells = read(texture, SIM_NX, SIM_NY);
    for (let i = 0; i < cells.length; i++) {
      const v = cells[i];
      if (!Number.isFinite(v)) {
        bad++;
        continue;
      }
      sum += v;
      squares += v * v;
    }
  }
  return `${sum.toPrecision(17)} ${squares.toPrecision(17)} bad=${bad}`;
}

/** Every case's fingerprint, run twice, with whether the two runs agreed. */
export function fingerprints() {
  const cases: FingerprintCase[] = ['bell', 'aerospike', 'extensionSeated', 'extensionHalf'];
  return cases.map((name) => {
    const first = fingerprint(name);
    const second = fingerprint(name);
    return { case: name, fingerprint: first, repeats: first === second };
  });
}

// ---- An expansion-deflection nozzle, simulated whole in the plume grid ----

/** The engine the app opens on with an expansion-deflection nozzle: area ratio 16, room for any plug. */
export function edEngine(plugShare = 0.7, change: Partial<EngineConfig> = {}): EngineConfig {
  const base = starterEngine();
  return sanitize({ ...base, exhaust: 'expansionDeflection', chamberDia: base.throatDia * 2.5, exitDia: base.throatDia * 4, plugShare, ...change });
}

/** The plume grid after an expansion-deflection nozzle has run from cold, with what is needed to read it. */
function edRun(cfg: EngineConfig, altitudeKm: Where, throttle: number, frames: number, ramp: number) {
  const { plume } = begin();
  const flight = { ...flightAt(altitudeKm), throttle };
  const r = simulate(cfg, flight);
  const profile = engineProfile(cfg);
  const ed = edSimInputs(cfg, r, 1, profile, airFor(flight));
  if (!ed) throw new Error('This nozzle is not simulated whole');
  const length = ed.grid.lengthRadii;
  const upstream = Math.min(2, 0.15 * length);
  const cell = (length + upstream) / SIM_NX;
  plume.reset();
  for (let frame = 0; frame < frames; frame++) {
    const fire = frame < ramp ? (frame + 1) / ramp : 1;
    plume.step({ ...ed.inputs, fire }, length + upstream, ed.wall, upstream);
    pace(frame);
  }
  const state = read(plume.texture, SIM_NX, SIM_NY);
  const scalar = read(plume.scalarTexture, SIM_NX, SIM_NY);
  const g = r.gamma;
  /** The gas in the cell at column i, row j. */
  const at = (i: number, j: number) => {
    const n = j * SIM_NX + i;
    const rho = state[n * 4];
    const u = state[n * 4 + 1] / rho;
    const v = state[n * 4 + 2] / rho;
    const p = (g - 1) * (state[n * 4 + 3] - 0.5 * rho * (u * u + v * v));
    // The exhaust amount is read back four numbers a cell like the rest, with only the first used.
    return { rho, u, v, p, mach: Math.sqrt((u * u + v * v) / ((g * p) / rho)), exhaust: scalar[n * 4] / rho };
  };
  /** Column of the cell at x ring radii from the ring's plane. */
  const column = (x: number) => Math.min(SIM_NX - 1, Math.max(0, Math.floor((x + upstream) / cell)));
  return { r, ed, cell, upstream, at, column, g };
}

/**
 * The flow across the bell at four stations along it, a few points from the centreline to the
 * wall: Mach number, pressure over the outside pressure, how much of the gas is exhaust, and
 * which way it is heading (degrees outward from the axis). For seeing what the nozzle is doing.
 */
export function edProbe(altitudeKm: Where = 0, plugShare = 0.7, exitThroats = 4, throttle = 1, frames = 420, ramp = 60) {
  const run = edRun(edEngine(plugShare, { exitDia: starterEngine().throatDia * exitThroats }), altitudeKm, throttle, frames, ramp);
  const { wall, grid, inputs } = run.ed;
  const shape = { slope: Math.min(wall.slope0 ?? 0, (1.8 * (wall.r1 - wall.r0)) / wall.x1), chord: (wall.r1 - wall.r0) / wall.x1 };
  const wallAt = (x: number) => wall.r0 + shape.slope * x + ((shape.chord - shape.slope) / wall.x1) * x * x;
  const rows: Record<string, string | number>[] = [];
  for (const share of [0.1, 0.3, 0.6, 1.0, 1.3]) {
    const x = share * grid.bellRadii;
    const edge = share <= 1 ? wallAt(x) : grid.mouthRadii * 1.2;
    const row: Record<string, string | number> = { 'x / bell': share, 'wall r': +edge.toFixed(2) };
    for (const f of [0.03, 0.2, 0.4, 0.6, 0.8, 0.95]) {
      const j = Math.min(SIM_NY - 1, Math.floor((f * edge) / run.cell));
      const c = run.at(run.column(x), j);
      const heading = Math.round((Math.atan2(c.v, c.u) * 180) / Math.PI);
      row[`r=${f}`] = `M${c.mach.toFixed(2)} p${(c.p / inputs.pAmb).toFixed(2)} e${c.exhaust.toFixed(2)} ${heading}°`;
    }
    rows.push(row);
  }
  return rows;
}

/**
 * An expansion-deflection nozzle lit from cold and left to settle, then read `samples` times
 * `every` frames apart and averaged: whether anything ran away, what is in the hollow behind the
 * plug and at what pressure, and the thrust across the mouth beside the formula's.
 *
 * The wake is read on the centreline two cells behind the cap's back. It is open when what is
 * there is mostly outside air, and closed when it is exhaust.
 *
 * Thrust is the momentum of everything crossing the plane of the mouth plus its pressure above
 * the outside's, over the mouth's area. The formula's figure carries losses this gas simulation
 * does not have (it has no friction and no heat loss), so a ratio a few percent above 1 is agreement.
 */
export function edCase(altitudeKm: Where = 0, plugShare = 0.7, change: Partial<EngineConfig> = {}, throttle = 1, settle = 300, samples = 4, every = 25, ramp = 60) {
  const cfg = edEngine(plugShare, change);
  const { plume } = begin();
  const flight = { ...flightAt(altitudeKm), throttle };
  const r = simulate(cfg, flight);
  const ed = edSimInputs(cfg, r, 1, engineProfile(cfg), airFor(flight));
  if (!ed) throw new Error('This nozzle is not simulated whole');
  const length = ed.grid.lengthRadii;
  const upstream = Math.min(2, 0.15 * length);
  const cell = (length + upstream) / SIM_NX;
  const g = r.gamma;
  const pAmb = ed.inputs.pAmb;
  plume.reset();
  let frame = 0;
  const run = (frames: number) => {
    for (let n = 0; n < frames; n++, frame++) {
      const fire = frame < ramp ? (frame + 1) / ramp : 1;
      plume.step({ ...ed.inputs, fire }, length + upstream, ed.wall, upstream);
      pace(frame);
    }
  };
  const column = (x: number) => Math.min(SIM_NX - 1, Math.max(0, Math.floor((x + upstream) / cell)));
  let wild = 0;
  let wakeP = 0;
  let wakeExhaust = 0;
  let thrust = 0;
  run(ramp + settle);
  for (let k = 0; k < samples; k++) {
    if (k > 0) run(every);
    const state = read(plume.texture, SIM_NX, SIM_NY);
    const scalar = read(plume.scalarTexture, SIM_NX, SIM_NY);
    const at = (i: number, j: number) => {
      const n = (j * SIM_NX + i) * 4;
      const rho = state[n];
      const u = state[n + 1] / rho;
      const v = state[n + 2] / rho;
      return { rho, u, p: (g - 1) * (state[n + 3] - 0.5 * rho * (u * u + v * v)), exhaust: scalar[n] / rho };
    };
    for (let n = 0; n < state.length; n++) if (!Number.isFinite(state[n]) || Math.abs(state[n]) > 1e6) wild++;
    // The hollow: the two cells nearest the centreline, two cells behind the cap's back.
    const iWake = column(ED_CAP_RADII) + 2;
    wakeP += (at(iWake, 0).p + at(iWake, 1).p) / 2 / samples;
    wakeExhaust += (at(iWake, 0).exhaust + at(iWake, 1).exhaust) / 2 / samples;
    // The mouth: every cell from the centreline to the lip, each a ring of area 2 pi r dr.
    const iMouth = column(ed.grid.bellRadii);
    let sum = 0;
    for (let j = 0; (j + 0.5) * cell < ed.grid.mouthRadii; j++) {
      const c = at(iMouth, j);
      sum += (c.rho * c.u * c.u + c.p - pAmb) * 2 * Math.PI * (j + 0.5) * cell * cell;
    }
    thrust += sum / samples;
  }
  // Out of the grid's units: pressures in units of the pressure the gas enters at, lengths in ring-wall radii.
  const rw = ringWallRadius(cfg);
  const entryPressure = r.pc * pressureRatio(ED_ENTRY_MACH, g);
  const newtons = thrust * entryPressure * rw * rw * cfg.chambers;
  return {
    at: placeName(altitudeKm),
    plug: cfg.plugShare,
    'chamber bar': +(r.pc / 1e5).toFixed(0),
    'wild cells': wild,
    'wake p / outside': +(wakeP / pAmb).toFixed(2),
    'wake p / chamber %': +((100 * wakeP * entryPressure) / r.pc).toFixed(2),
    'wake exhaust share': +wakeExhaust.toFixed(2),
    wake: wakeExhaust < 0.5 ? 'open' : 'closed',
    'formula state': r.state,
    'thrust sim / formula': r.thrust > 0 ? +(newtons / r.thrust).toFixed(3) : 0,
    'thrust sim kN': +(newtons / 1000).toFixed(0),
  };
}

// ---- The engine's grid, fingerprinted ----

/**
 * As `fingerprint`, for the engine's grid: on its own for `frames` frames from the
 * one-dimensional solution, or (`together`) joined to the plume grid and lit from cold, in which
 * case the plume grid's numbers are summed in too.
 */
export function engineFingerprint(spec: EngineSpec, altitudeKm: Where = 0, together = false, frames = 120): string {
  const { engine, plume } = begin();
  engine.reset();
  plume.reset();
  if (together) {
    const j = joinedCase(spec, altitudeKm, 10);
    for (let n = 0; n < frames; n++) joinedFrame(j, n, 60);
  } else {
    const c = makeCase(spec, altitudeKm);
    for (let n = 0; n < frames; n++) {
      engine.step(c.inputs);
      pace(n);
    }
  }
  let sum = 0;
  let squares = 0;
  let bad = 0;
  const grids = [read(engine.texture, ENGINE_NX, ENGINE_NY)];
  if (together) grids.push(read(plume.texture, SIM_NX, SIM_NY), read(plume.scalarTexture, SIM_NX, SIM_NY));
  for (const cells of grids) {
    for (let i = 0; i < cells.length; i++) {
      const v = cells[i];
      if (!Number.isFinite(v)) {
        bad++;
        continue;
      }
      sum += v;
      squares += v * v;
    }
  }
  return `${sum.toPrecision(17)} ${squares.toPrecision(17)} bad=${bad}`;
}

// ---- The blast of a nuclear pulse charge, in its own solver ----
//
// The proving step of the blast simulation (docs/superpowers/specs/2026-12-07-orion-blast-simulation-design.md).
// These tools run a blast a frame at a time and give the browser its turn between frames, as the app
// will: WebGL only says a reading has come back once the script has let go, so in one long loop the
// solver's time step would never follow the gas and the plate would never be read. So all but
// `blastCost` return promises. Lengths on the grid are plate radii, speeds the debris speed, masses
// the charge's mass; `BlastUnits` turns them into SI.

/** Steps of the blast program in a frame, as the app may give it. */
const BLAST_STEPS_A_FRAME = 64;
/** Steps in a frame while timing the debris' arrival in a vacuum: one, so the arrival is known to the step, not the frame. */
const ARRIVAL_STEPS_A_FRAME = 1;
/**
 * The running total of pressure at the centre of the face has risen once it is this many times what
 * the gas there at the start would give: a margin over the rounding in a single-precision sum of
 * thousands of steps.
 */
const ARRIVAL_RISE = 1.1;
/** The solver's floors on density and pressure: RHO_MIN and P_MIN in fluidSim.ts's GLSL_STATE. */
const SOLVER_RHO_MIN = 1e-6;
const SOLVER_P_MIN = 1e-8;
/** How long a blast is run for, in the formula's arrival times: the spec's starting figure for a blast to finish pushing. */
const FINISH_ARRIVALS = 3;
/**
 * Steps after which a blast is taken never to arrive. Generous: about four and a half periods of
 * the 10 m engine at 60 frames a second and 128 steps a frame, the most the app will give.
 */
const ARRIVAL_STEP_CAP = 30_000;
/** Turns of the browser to wait for a reading of the plate before giving up. */
const READING_WAIT = 60;
/** The constant of the point-blast (Sedov-Taylor) law for air, as pulseView.ts has it. */
const SEDOV_TAYLOR = 1.03;
/** How far the grid reaches round the charge every way, in standoffs, for a blast with no plate. */
const SEDOV_ROOM = 1.25;
/** Where a blast wave is set against the law: its radius, in standoffs. */
const SEDOV_RADII = [1 / 3, 1 / 2, 2 / 3, 5 / 6, 1];
/** Where the stock engines are taken to be in a vacuum: 1,000 km above the Earth. */
const IN_SPACE: Where = 1000;
/** Frames `blastCost` times. */
const COST_FRAMES = 120;

const sig = (v: number) => +v.toPrecision(4);
const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** One charge's blast, set up as the app sets it up. */
interface BlastCase { cfg: EngineConfig; result: SimResult; start: BlastStart; units: BlastUnits; grid: BlastGrid; cells: BlastCells }

function engineConfig(spec: EngineSpec): EngineConfig {
  if (typeof spec !== 'string') return spec.cfg;
  const preset = getPreset(spec);
  if (!preset) throw new Error(`No preset called ${spec}`);
  return preset.config;
}

/** A charge's blast at a place. The grid is the one the app uses for a view 8 radii across and 3 up, unless `layout` gives another. */
function blastCase(cfg: EngineConfig, where: Where, layout?: (standoff: number) => BlastGrid): BlastCase {
  const result = simulate(cfg, flightAt(where));
  if (!result.pulse) throw new Error('Not a nuclear pulse engine');
  const start = blastStart(cfg, result.pulse, result.pa);
  const units = blastUnits(start);
  const standoff = start.standoffM / start.plateRadiusM;
  const grid = layout ? layout(standoff) : blastGrid(8, 3, standoff);
  return { cfg, result, start, units, grid, cells: blastCells(start, units, grid) };
}

/** Whether the cell in column i, row j is the plate's, by the rule blastInputs.ts and blastSim.ts use. */
function plateHas(grid: BlastGrid, i: number, j: number): boolean {
  const x = (i + 0.5) * grid.cell - grid.upstream;
  return j < grid.plateCells && x >= -grid.plateThickness && x < 0;
}

/** The column just in front of the plate's face, whose running totals the solver reads back. */
function faceColumn(grid: BlastGrid): number {
  let i = 0;
  while (i < SIM_NX - 1 && (i + 0.5) * grid.cell - grid.upstream <= 0) i++;
  return i;
}

/** The gas in a cell of the blast's state, as the solver reads it, floors and all. */
function blastGas(state: Float32Array, gamma: number, i: number, j: number) {
  const n = (j * SIM_NX + i) * 4;
  const rho = Math.max(state[n], SOLVER_RHO_MIN);
  const u = state[n + 1] / rho;
  const v = state[n + 2] / rho;
  const p = Math.max((gamma - 1) * (state[n + 3] - 0.5 * rho * (u * u + v * v)), SOLVER_P_MIN);
  return { rho, u, v, p };
}

/** Mass and energy on the grid, solver units, the plate's cells (still gas the solver never changes) left out. */
function blastTotals(state: Float32Array, grid: BlastGrid): { mass: number; energy: number } {
  let mass = 0;
  let energy = 0;
  for (let j = 0; j < SIM_NY; j++) {
    const ring = 2 * Math.PI * (j + 0.5) * grid.cell ** 3;
    for (let i = 0; i < SIM_NX; i++) {
      if (plateHas(grid, i, j)) continue;
      mass += state[(j * SIM_NX + i) * 4] * ring;
      energy += state[(j * SIM_NX + i) * 4 + 3] * ring;
    }
  }
  return { mass, energy };
}

/**
 * The fastest gas on the grid, speed plus sound speed with the plate's cells left out, and whether
 * gas at the grid's open edges (the left, the right and the top) has reached twice the still gas's
 * pressure: the blast has begun to leave the grid.
 */
function blastSurvey(state: Float32Array, c: BlastCase): { fastest: number; atEdge: boolean } {
  const g = c.start.gamma;
  const stirred = 2 * Math.max(c.cells.ambient.pressure, SOLVER_P_MIN);
  let fastest = 0;
  let atEdge = false;
  for (let j = 0; j < SIM_NY; j++) {
    for (let i = 0; i < SIM_NX; i++) {
      if (plateHas(c.grid, i, j)) continue;
      const w = blastGas(state, g, i, j);
      const s = Math.hypot(w.u, w.v) + Math.sqrt((g * w.p) / w.rho);
      if (Number.isFinite(s)) fastest = Math.max(fastest, s);
      if ((i === 0 || i === SIM_NX - 1 || j === SIM_NY - 1) && w.p >= stirred) atEdge = true;
    }
  }
  return { fastest, atEdge };
}

/** Numbers in the blast's two textures that are not finite, counted as `fingerprint` counts them. */
function blastBadCells(sim: BlastSim): number {
  let bad = 0;
  for (const texture of [sim.texture, sim.scalarTexture]) {
    const cells = read(texture, SIM_NX, SIM_NY);
    for (let n = 0; n < cells.length; n++) if (!Number.isFinite(cells[n])) bad++;
  }
  return bad;
}

/**
 * A blast started on the blast solver and run a frame at a time, as the app will run it. Each frame
 * asks for the plate's running totals with the frame's number as its stamp; when a reading comes
 * back, the solver's time and steps at that stamp say when it was taken. The blast has arrived at
 * the first reading whose total at the centre of the face is above `ARRIVAL_RISE` times what the
 * gas there at the start would have given by then.
 */
function blastRunner(c: BlastCase) {
  const sim = begin().blast;
  const { grid, cells, start } = c;
  sim.start(cells, {
    gamma: start.gamma, span: grid.span, upstream: grid.upstream,
    plateThickness: grid.plateThickness, plateCells: grid.plateCells, maxSpeed: cells.maxSpeed,
  });
  const startPressure = blastGas(cells.state, start.gamma, faceColumn(grid), 0).p;
  const asked = new Map<number, { time: number; steps: number }>();
  let stamp = 0;
  let steps = 0;
  let arrival: { time: number; steps: number } | null = null;
  /** The push at each reading that has come back, N s, by its stamp's solver time, in order. */
  const pushes: { time: number; push: number }[] = [];
  let lastTaken = 0;
  const take = (reading: ReturnType<BlastSim['readPlate']>) => {
    if (!reading || reading.stamp === lastTaken) return;
    const at = asked.get(reading.stamp);
    if (!at) return;
    lastTaken = reading.stamp;
    pushes.push({ time: at.time, push: platePush(reading.face, reading.back, grid, c.units) });
    if (!arrival && reading.face[0] > ARRIVAL_RISE * startPressure * at.time) arrival = at;
  };
  return {
    sim,
    get steps() {
      return steps;
    },
    /** Solver time and steps at the reading that first showed the blast at the face, or null. */
    get arrival() {
      return arrival;
    },
    pushes,
    /** One frame: up to `stepsAFrame` steps toward solver time `until`, then the browser's turn. Returns the step used, 0 for none. */
    async frame(until: number, stepsAFrame: number): Promise<number> {
      const before = sim.time;
      sim.advance(until, stepsAFrame);
      steps += sim.lastSteps;
      asked.set(++stamp, { time: sim.time, steps });
      take(sim.readPlate(stamp, true));
      pace(stamp);
      await nextTurn();
      take(sim.readPlate(stamp, false));
      return sim.lastSteps > 0 ? (sim.time - before) / sim.lastSteps : 0;
    },
    /** The push on the plate so far, N s, from a reading asked for now: waits a few turns for it. */
    async pushNow(): Promise<number> {
      asked.set(++stamp, { time: sim.time, steps });
      for (let n = 0; n < READING_WAIT; n++) {
        const reading = sim.readPlate(stamp, true);
        take(reading);
        if (reading && reading.stamp === stamp) return platePush(reading.face, reading.back, grid, c.units);
        await nextTurn();
      }
      throw new Error('The plate was never read');
    },
  };
}
type BlastRunner = ReturnType<typeof blastRunner>;

/** Run a blast on until it arrives or `ARRIVAL_STEP_CAP` steps have gone, then make sure of the last reading. */
async function runToArrival(run: BlastRunner, stepsAFrame: number): Promise<void> {
  while (!run.arrival && run.steps < ARRIVAL_STEP_CAP) if (!(await run.frame(Infinity, stepsAFrame))) break;
  if (!run.arrival) await run.pushNow();
}

/**
 * No plate, still air: the blast wave's radius against 1.03 x (energy x time² / density)^(1/5),
 * energy BLAST_SHARE of the yield and density the air's. The charge is `yieldKt` on the stock 10 m
 * engine. The wave's radius is the farthest cell up the charge's column (at right angles to the
 * axis) whose pressure is twice the still air's; a row is taken at the first frame it reaches each
 * of a handful of radii, simulation and law at the same moment.
 */
export async function blastSedov(yieldKt = 1, where: Where = 0): Promise<{ radiusOverStandoff: number; simulatedM: number; lawM: number; offPct: number }[]> {
  const cfg = sanitize({ ...getPreset('orion-10m')!.config, pulseYieldKt: yieldKt });
  const c = blastCase(cfg, where, (s) => ({ ...blastGrid((1 + SEDOV_ROOM) * s, SEDOV_ROOM * s, s), plateCells: 0, plateThickness: 0 }));
  if (!(c.start.airDensity > 0)) throw new Error(`No air at ${placeName(where)}`);
  const { grid, units, start } = c;
  const standoff = grid.standoff;
  const column = Math.floor((standoff + grid.upstream) / grid.cell);
  const energy = BLAST_SHARE * cfg.pulseYieldKt * KT_J;
  const front = 2 * Math.max(c.cells.ambient.pressure, SOLVER_P_MIN);
  const run = blastRunner(c);
  const rows: { radiusOverStandoff: number; simulatedM: number; lawM: number; offPct: number }[] = [];
  while (rows.length < SEDOV_RADII.length && run.steps < ARRIVAL_STEP_CAP) {
    if (!(await run.frame(Infinity, BLAST_STEPS_A_FRAME))) break;
    const state = read(run.sim.texture, SIM_NX, SIM_NY);
    let reach = -1;
    for (let j = 0; j < SIM_NY; j++) if (blastGas(state, start.gamma, column, j).p >= front) reach = j;
    const radius = (reach + 0.5) * grid.cell;
    const t = run.sim.time * units.timeS;
    while (rows.length < SEDOV_RADII.length && radius >= SEDOV_RADII[rows.length] * standoff) {
      const simulatedM = radius * units.lengthM;
      const lawM = SEDOV_TAYLOR * ((energy * t * t) / start.airDensity) ** 0.2;
      rows.push({ radiusOverStandoff: +(radius / standoff).toFixed(3), simulatedM: sig(simulatedM), lawM: sig(lawM), offPct: pct(simulatedM / lawM - 1) });
    }
  }
  return rows;
}

/**
 * A stock engine in a vacuum: when the debris arrives, what is conserved, and the push against the
 * formula's. The arrival is timed on a run of its own, a step a frame; then the blast runs again
 * at the app's steps a frame to `FINISH_ARRIVALS` times the formula's arrival. Mass and energy drift
 * are the largest change from the starting cells seen at any frame before gas reaches the grid's
 * open edges; `heldUntilS` is the time of the last frame counted (0: none was). `halfPushS` is when
 * the push first reached half its value at the finish, to the frame of that run, from the readings
 * it asked for each frame. `worstCfl` is the largest (fastest gas on the grid after a frame) x (the
 * step that frame used) / cell: above 1, a step outran the gas.
 */
export async function blastVacuum(preset = 'orion-10m'): Promise<{
  arrivalS: number; formulaS: number; arrivalOffPct: number; halfPushS: number; halfPushOffPct: number;
  massDriftPct: number; energyDriftPct: number; heldUntilS: number;
  pushNs: number; formulaNs: number; pushOffPct: number; badCells: number; worstCfl: number;
}> {
  const cfg = engineConfig(preset);
  const c = blastCase(cfg, IN_SPACE);
  const formulaS = blastArrival(cfg, c.result);
  const timing = blastRunner(c);
  await runToArrival(timing, ARRIVAL_STEPS_A_FRAME);
  const arrivalS = timing.arrival ? timing.arrival.time * c.units.timeS : NaN;

  const run = blastRunner(c);
  const finish = (FINISH_ARRIVALS * formulaS) / c.units.timeS;
  const before = blastTotals(c.cells.state, c.grid);
  let massDrift = 0;
  let energyDrift = 0;
  let worstCfl = 0;
  let left = false;
  let heldUntil = 0;
  for (let dt: number; (dt = await run.frame(finish, BLAST_STEPS_A_FRAME)) > 0; ) {
    const state = read(run.sim.texture, SIM_NX, SIM_NY);
    const { fastest, atEdge } = blastSurvey(state, c);
    worstCfl = Math.max(worstCfl, (fastest * dt) / c.grid.cell);
    left ||= atEdge;
    if (left) continue;
    heldUntil = run.sim.time;
    const now = blastTotals(state, c.grid);
    const mass = now.mass / before.mass - 1;
    const energy = now.energy / before.energy - 1;
    if (Math.abs(mass) > Math.abs(massDrift)) massDrift = mass;
    if (Math.abs(energy) > Math.abs(energyDrift)) energyDrift = energy;
  }
  const pushNs = await run.pushNow();
  const formulaNs = c.result.pulse!.impulse;
  // The first reading, by its stamp's time, at which half the push at the finish had landed.
  const half = run.pushes.find((r) => r.push >= 0.5 * pushNs);
  const halfPushS = half ? half.time * c.units.timeS : NaN;
  return {
    arrivalS: sig(arrivalS), formulaS: sig(formulaS), arrivalOffPct: pct(arrivalS / formulaS - 1),
    halfPushS: sig(halfPushS), halfPushOffPct: pct(halfPushS / formulaS - 1),
    massDriftPct: sig(100 * massDrift), energyDriftPct: sig(100 * energyDrift), heldUntilS: sig(heldUntil * c.units.timeS),
    pushNs: sig(pushNs), formulaNs: sig(formulaNs), pushOffPct: pct(pushNs / formulaNs - 1),
    badCells: blastBadCells(run.sim), worstCfl: +worstCfl.toFixed(3),
  };
}

/**
 * Steps for a blast to arrive and to run its course (three times its arrival), and the push at
 * each. The course is counted in the formula's arrival times, as the app will count it; the arrival
 * is the gas's own, measured at the face to the frame. A blast that has not arrived within
 * `ARRIVAL_STEP_CAP` steps gives Infinity; one that has not run its course within them stops there.
 */
export async function blastBudget(spec: EngineSpec, where: Where = 1000): Promise<{
  stepsToArrive: number; stepsToFinish: number; pushAtArrivalNs: number; pushAtTwiceNs: number; pushAtFinishNs: number; badCells: number;
}> {
  const cfg = engineConfig(spec);
  const c = blastCase(cfg, where);
  const arrival = blastArrival(cfg, c.result) / c.units.timeS;
  const run = blastRunner(c);
  const pushes: number[] = [];
  for (const k of [1, 2, FINISH_ARRIVALS]) {
    while (run.steps < ARRIVAL_STEP_CAP && (await run.frame(k * arrival, BLAST_STEPS_A_FRAME)) > 0);
    pushes.push(await run.pushNow());
  }
  const stepsToFinish = run.steps;
  await runToArrival(run, BLAST_STEPS_A_FRAME);
  return {
    stepsToArrive: run.arrival?.steps ?? Infinity,
    stepsToFinish,
    pushAtArrivalNs: sig(pushes[0]),
    pushAtTwiceNs: sig(pushes[1]),
    pushAtFinishNs: sig(pushes[2]),
    badCells: blastBadCells(run.sim),
  };
}

/**
 * The push on the plate as a blast runs on: a row at every `every` of the formula's arrival times
 * up to `upTo`, each checkpoint reached as `blastBudget` reaches its own. Against the formula's push
 * and against the last row's, to read off how many arrival times a blast needs to finish pushing.
 * If `ARRIVAL_STEP_CAP` steps stop the run early, the rows reached.
 */
export async function blastPushCurve(spec: EngineSpec, where: Where = 1000, upTo = 6, every = 0.5): Promise<{ arrivals: number; pushNs: number; ofFormulaPct: number; ofLastPct: number }[]> {
  const cfg = engineConfig(spec);
  const c = blastCase(cfg, where);
  const arrival = blastArrival(cfg, c.result) / c.units.timeS;
  const formulaNs = c.result.pulse!.impulse;
  const run = blastRunner(c);
  const points: { arrivals: number; push: number }[] = [];
  for (let n = 1; n * every <= upTo + 1e-9; n++) {
    const k = n * every;
    // Reached once a frame cannot take another step without passing the checkpoint.
    let reached = false;
    while (!reached && run.steps < ARRIVAL_STEP_CAP) reached = (await run.frame(k * arrival, BLAST_STEPS_A_FRAME)) === 0;
    if (!reached) break;
    points.push({ arrivals: +k.toFixed(3), push: await run.pushNow() });
  }
  const last = points.length ? points[points.length - 1].push : NaN;
  return points.map((p) => ({ arrivals: p.arrivals, pushNs: sig(p.push), ofFormulaPct: pct(p.push / formulaNs), ofLastPct: pct(p.push / last) }));
}

/**
 * Every pulse slider at both ends (the engine's own ranges) on every world, at the surface and the
 * top, on the stock 10 m engine: steps to arrive, and anything not a number. A blast that has not
 * arrived within `ARRIVAL_STEP_CAP` steps reports the cap and says so in its case.
 */
export async function blastEnds(): Promise<{ case: string; stepsToArrive: number; badCells: number }[]> {
  const stock = getPreset('orion-10m')!.config;
  const R = rangesFor(stock.energy);
  const ends = (k: 'pulseYieldKt' | 'pulseMassKg' | 'pulseStandoffM' | 'exitDia') => [R[k].min, R[k].max];
  const rows: { case: string; stepsToArrive: number; badCells: number }[] = [];
  for (const world of WORLD_IDS) {
    for (const km of [0, altitudeRange(world).max]) {
      for (const pulseYieldKt of ends('pulseYieldKt'))
        for (const pulseMassKg of ends('pulseMassKg'))
          for (const pulseStandoffM of ends('pulseStandoffM'))
            for (const exitDia of ends('exitDia')) {
              const cfg = sanitize({ ...stock, pulseYieldKt, pulseMassKg, pulseStandoffM, exitDia });
              const run = blastRunner(blastCase(cfg, { km, world }));
              await runToArrival(run, BLAST_STEPS_A_FRAME);
              const name = `${world} ${km} km, ${pulseYieldKt} kt ${pulseMassKg} kg ${pulseStandoffM} m standoff ${exitDia} m plate`;
              rows.push({
                case: run.arrival ? name : `${name} (never arrived)`,
                stepsToArrive: run.arrival?.steps ?? ARRIVAL_STEP_CAP,
                badCells: blastBadCells(run.sim),
              });
            }
    }
  }
  return rows;
}

/** Milliseconds a frame for `steps` steps of the blast program, timed over 120 frames with `gl.finish()`, on a stock 10 m blast in a vacuum. */
export function blastCost(steps: number): number {
  const { gl } = begin();
  const run = blastRunner(blastCase(engineConfig('orion-10m'), IN_SPACE));
  // One frame untimed, so nothing the driver does on first use is counted.
  run.sim.advance(Infinity, steps);
  gl.finish();
  const t0 = performance.now();
  for (let n = 0; n < COST_FRAMES; n++) {
    run.sim.advance(Infinity, steps);
    gl.finish();
  }
  return +((performance.now() - t0) / COST_FRAMES).toFixed(3);
}

// ---- One pulse of a magnetic pulse engine: plasma and field together, in their own solver ----
//
// The proving step of the plasma-and-field simulation
// (docs/superpowers/specs/2026-12-08-magpulse-plasma-field-simulation-design.md). As the blast's,
// these run a frame at a time and give the browser its turn, so all but `plasmaCost` return
// promises. Lengths on the grid are nozzle radii, speeds what all the starting energy would give
// the pulse's mass, masses the pulse's mass, and the magnetic constant is 1; `PlasmaUnits` turns
// them into SI.

/** How long a pulse is run for, solver time: the plasma crosses the nozzle in about one. */
const PLASMA_PULSE_TIME = 5;
/** Steps after which a pulse is taken not to finish. */
const PLASMA_STEP_CAP = 40_000;
const PLASMA_STEPS_A_FRAME = 64;
/** The view the grid is laid out for, nozzle radii aft of the ship's end and out from the centreline. */
const PLASMA_VIEW = { across: 3, up: 1.5 };
const MAG_PRESETS = ['mini-mag-orion', 'daedalus', 'daedalus-2', 'fusion-driven-rocket', 'z-pinch', 'vista'];
/** The ball in a uniform field: the grid's length, and the radius the textbook stops it at, grid lengths. */
const BALL_SPAN = 4;
const BALL_STOP = 0.6;
/** How long that ball is watched, solver time, and the steps in each frame of watching. */
const BALL_TIME = 3;
const BALL_STEPS_A_FRAME = 8;
/** Sweeps a step taken as a fully solved field, for measuring how far fewer sweeps trail it. */
const LAG_REFERENCE_SWEEPS = 200;

let plasmaShared: { gl: WebGL2RenderingContext; sim: PlasmaSim; reach: number } | null = null;

/** The plasma solver, made afresh when the grid's reach has changed (plasmaSize.ts): a solver keeps the size it was made with. */
function plasmaSolver(): PlasmaSim {
  const { gl } = begin();
  if (!plasmaShared || plasmaShared.gl !== gl || plasmaShared.reach !== PLASMA_REACH) {
    const sim = createPlasmaSim(gl);
    if (!sim) throw new Error('This browser cannot run the plasma simulation');
    plasmaShared = { gl, sim, reach: PLASMA_REACH };
  }
  return plasmaShared.sim;
}

/** Part of a texture, four numbers a cell. */
function readBlock(texture: WebGLTexture, x: number, y: number, width: number, height: number): Float32Array {
  const { gl, fbo } = context();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  const out = new Float32Array(width * height * 4);
  gl.readPixels(x, y, width, height, gl.RGBA, gl.FLOAT, out);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return out;
}

interface PlasmaCase { cfg: EngineConfig; start: PlasmaStart; units: PlasmaUnits; grid: PlasmaGrid; cells: PlasmaCells; setup: PlasmaSetup }

/** One pulse, set up as the app will set it up, in a vacuum. */
function plasmaCase(cfg: EngineConfig): PlasmaCase {
  const result = simulate(cfg, flightAt(IN_SPACE));
  const start = plasmaStart(cfg, result, engineProfile(cfg).magPulse);
  if (!start) throw new Error('Not a magnetic pulse engine');
  if (!(start.energyJ > 0) || !(start.massKg > 0)) throw new Error('This pulse has no jet to simulate');
  const units = plasmaUnits(start);
  const grid = plasmaGrid(PLASMA_VIEW.across, PLASMA_VIEW.up, start);
  const cells = plasmaCells(start, units, grid);
  const setup = { gamma: start.gamma, span: grid.span, upstream: grid.upstream, shipCols: grid.shipCols, shipRows: grid.shipRows, maxFast: cells.maxFast };
  return { cfg, start, units, grid, cells, setup };
}

type FieldSolve = { kind: 'sor' | 'multigrid'; sweeps: number; omega?: number };

/** A pulse started on the plasma solver and run a frame at a time, the hoops' and ship's push asked for each frame. */
function plasmaRunner(cells: PlasmaCells, setup: PlasmaSetup, fieldSolve: FieldSolve = PLASMA_FIELD_SOLVE) {
  const sim = plasmaSolver();
  sim.fieldSolve = { ...PLASMA_FIELD_SOLVE, ...fieldSolve };
  sim.start(cells, setup);
  let stamp = 0;
  let steps = 0;
  let latest: PushReading | null = null;
  return {
    sim,
    get steps() {
      return steps;
    },
    /** The latest reading of the pushes to have come back, solver units, or null. */
    get push() {
      return latest;
    },
    /** One frame: up to `stepsAFrame` steps toward solver time `until`, then the browser's turn. Returns the steps taken. */
    async frame(until: number, stepsAFrame: number): Promise<number> {
      sim.advance(until, stepsAFrame);
      steps += sim.lastSteps;
      latest = sim.readPush(++stamp, true) ?? latest;
      pace(stamp);
      await nextTurn();
      latest = sim.readPush(stamp, false) ?? latest;
      return sim.lastSteps;
    },
    /** The pushes from a reading asked for now: waits a few turns for it. */
    async pushNow(): Promise<PushReading> {
      stamp++;
      for (let n = 0; n < READING_WAIT; n++) {
        const reading = sim.readPush(stamp, true);
        if (reading && reading.stamp === stamp) return (latest = { ...reading });
        // See the request through: reading a cell back cannot return until the card has done the work.
        readBlock(sim.texture, 0, 0, 1, 1);
        await nextTurn();
      }
      throw new Error('The push was never read');
    },
  };
}
type PlasmaRunner = ReturnType<typeof plasmaRunner>;

const plasmaSolid = (setup: PlasmaSetup, i: number, j: number) => i < setup.shipCols && j < setup.shipRows;

/**
 * What is on the grid, solver units: the gas's energy, the field's (B²/2 over every cell but the
 * edge's), the pellet's mass, and psi summed over the pellet's mass.
 */
function plasmaTotals(sim: PlasmaSim, setup: PlasmaSetup) {
  const cell = setup.span / PLASMA_NX;
  const state = read(sim.texture, PLASMA_NX, PLASMA_NY);
  const scalar = read(sim.scalarTexture, PLASMA_NX, PLASMA_NY);
  const psi = read(sim.psiTexture, PLASMA_NX, PLASMA_NY);
  let gas = 0, field = 0, pellet = 0, psiMass = 0, bad = 0;
  // A cell that went bad is put back to still gas by the solver, which counts it in the scalar's
  // fourth number; so a bad cell is one that was ever put back, or is not a number now.
  for (let n = 0; n < state.length; n += 4) {
    let wrong = scalar[n + 3] > 0;
    for (let m = 0; m < 4; m++) if (!Number.isFinite(state[n + m]) || !Number.isFinite(scalar[n + m]) || !Number.isFinite(psi[n + m])) wrong = true;
    if (wrong) bad++;
  }
  for (let j = 0; j < PLASMA_NY; j++) {
    const r = (j + 0.5) * cell;
    const ring = 2 * Math.PI * r * cell * cell;
    for (let i = 0; i < PLASMA_NX; i++) {
      const k = j * PLASMA_NX + i;
      if (i > 0 && i < PLASMA_NX - 1 && j < PLASMA_NY - 1) {
        const gx = (psi[4 * (k + 1)] - psi[4 * (k - 1)]) / (2 * cell);
        const gr = (psi[4 * (k + PLASMA_NX)] - psi[4 * (j > 0 ? k - PLASMA_NX : k)]) / (2 * cell);
        field += (0.5 * (gx * gx + gr * gr) / (r * r)) * ring;
      }
      if (plasmaSolid(setup, i, j)) continue;
      gas += state[4 * k + 3] * ring;
      pellet += scalar[4 * k] * ring;
      psiMass += scalar[4 * k] * psi[4 * k] * ring;
    }
  }
  return { gas, field, pellet, psiMass, bad, psi };
}

/**
 * The pellet's mass through the plane of the aft-most hoop and out of the nozzle's other sides
 * since the last call, solver units: through the hoop's opening, and everywhere else (outside
 * the hoop at its plane, out of the top of the grid forward of it, and forward past the ship).
 */
function plasmaCrossings(c: PlasmaCase, sim: PlasmaSim, span: number): { through: number; leaked: number } {
  const { cell, upstream } = c.grid;
  const L = c.start.nozzleRadiusM;
  const last = c.start.loops.reduce((a, b) => (b.x > a.x ? b : a));
  const plane = Math.min(PLASMA_NX - 2, Math.max(1, Math.floor(((last.x - c.start.shipLenM) / L + upstream) / cell)));
  const opening = last.r / L;
  let through = 0, leaked = 0;
  const column = (i: number, sign: number, split: boolean) => {
    const state = readBlock(sim.texture, i, 0, 1, PLASMA_NY);
    const scalar = readBlock(sim.scalarTexture, i, 0, 1, PLASMA_NY);
    for (let j = 0; j < PLASMA_NY; j++) {
      if (plasmaSolid(c.setup, i, j)) continue;
      const rho = Math.max(state[4 * j], SOLVER_RHO_MIN);
      const r = (j + 0.5) * cell;
      const flow = sign * scalar[4 * j] * (state[4 * j + 1] / rho) * 2 * Math.PI * r * cell * span;
      if (!Number.isFinite(flow)) continue;
      if (split && r < opening) through += flow;
      else leaked += flow;
    }
  };
  column(plane, 1, true);
  column(0, -1, false);
  const state = readBlock(sim.texture, 0, PLASMA_NY - 1, plane, 1);
  const scalar = readBlock(sim.scalarTexture, 0, PLASMA_NY - 1, plane, 1);
  const r = (PLASMA_NY - 0.5) * cell;
  for (let i = 0; i < plane; i++) {
    const flow = scalar[4 * i] * (state[4 * i + 2] / Math.max(state[4 * i], SOLVER_RHO_MIN)) * 2 * Math.PI * r * cell * span;
    if (Number.isFinite(flow)) leaked += flow;
  }
  return { through, leaked };
}

/**
 * A whole pulse: frames until `PLASMA_PULSE_TIME` or the step cap. Counts the pellet's mass out
 * through the last hoop's opening and out any other way, and gives `watch` each frame.
 */
async function runPulse(c: PlasmaCase, fieldSolve?: FieldSolve, watch?: (run: PlasmaRunner) => void, stepsAFrame = PLASMA_STEPS_A_FRAME, atStart?: (run: PlasmaRunner) => void) {
  const run = plasmaRunner(c.cells, c.setup, fieldSolve);
  atStart?.(run);
  let through = 0, leaked = 0;
  let pushAtFourFifths: PushReading | null = null;
  while (run.sim.time < PLASMA_PULSE_TIME && run.steps < PLASMA_STEP_CAP) {
    const before = run.sim.time;
    if (!(await run.frame(PLASMA_PULSE_TIME, stepsAFrame))) break;
    const crossed = plasmaCrossings(c, run.sim, run.sim.time - before);
    through += crossed.through;
    leaked += crossed.leaked;
    if (!pushAtFourFifths && run.sim.time >= 0.8 * PLASMA_PULSE_TIME && run.push) pushAtFourFifths = { ...run.push };
    watch?.(run);
  }
  const push = await run.pushNow();
  return { run, push, pushAtFourFifths, through, leaked, finished: run.steps < PLASMA_STEP_CAP };
}

async function relaxInTurns(sim: PlasmaSim, sweeps: number): Promise<void> {
  const { gl } = context();
  for (let done = 0; done < sweeps; done += 50) {
    sim.relax(Math.min(50, sweeps - done));
    gl.finish();
    await nextTurn();
  }
}

/**
 * Design check 1, the field with no plasma, on the stock Mini-Mag Orion's hoops, the grid's
 * edges held at the loop formula's values. The loop formula's own field is relaxed `sweeps`
 * sweeps: how far the cell that moved most moved, as a share of the largest psi on the grid.
 * Then a field of nothing but the hoops' and the edges' values is relaxed as long: how far the
 * worst cell still is from the loop formula's. Last, the field a pulse really starts from
 * (settled onto the grid, edges open, scaled to the slider's current): how far its worst cell
 * is from the loop formula's, and what share of the slider's current the hoops carried on the
 * grid before the scaling.
 */
export async function plasmaField(sweeps = 2000): Promise<{ fromLoopsMovedPct: number; fromRoughOffPct: number; sweepsUsed: number; settledOffPct: number; wiresCarriedPct: number }> {
  const c = plasmaCase(engineConfig('mini-mag-orion'));
  const sim = plasmaSolver();
  sim.fieldSolve = { ...PLASMA_FIELD_SOLVE };
  const n = PLASMA_NX * PLASMA_NY;
  const state = new Float32Array(4 * n);
  for (let k = 0; k < n; k++) {
    state[4 * k] = c.cells.ambient.density;
    state[4 * k + 3] = c.cells.ambient.pressure / (c.start.gamma - 1);
  }
  const empty: PlasmaCells = { ...c.cells, state, scalar: new Float32Array(2 * n) };
  let largest = 0;
  for (let k = 0; k < n; k++) largest = Math.max(largest, Math.abs(c.cells.psi[k]));
  const worst = () => {
    const psi = read(sim.psiTexture, PLASMA_NX, PLASMA_NY);
    let off = 0;
    for (let k = 0; k < n; k++) off = Math.max(off, Math.abs(psi[4 * k] - c.cells.psi[k]));
    return pct(off / largest);
  };
  const held: PlasmaSetup = { ...c.setup, edges: 'held' };
  sim.start(empty, held);
  await relaxInTurns(sim, sweeps);
  const fromLoopsMovedPct = worst();
  const rough = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const i = k % PLASMA_NX;
    const j = (k - i) / PLASMA_NX;
    if (c.cells.hold[k] || i === 0 || i === PLASMA_NX - 1 || j === PLASMA_NY - 1) rough[k] = c.cells.psi[k];
  }
  sim.start({ ...empty, psi: rough }, held);
  await relaxInTurns(sim, sweeps);
  const fromRoughOffPct = worst();
  sim.start(empty, c.setup);
  return { fromLoopsMovedPct, fromRoughOffPct, sweepsUsed: sweeps, settledOffPct: worst(), wiresCarriedPct: pct(sim.settledFrom ?? 1) };
}

/**
 * Design check 2, flux is kept, through one stock pulse. The hoops' psi: the most any hoop cell
 * changed, as a share of the largest held. The plasma's: psi averaged over the pellet's mass,
 * its change from the start as a share of the largest held, read while at least 99% of the
 * pellet is still on the grid (a pellet starts on the axis, where psi is nearly nothing, so a
 * share of its own starting value would say little).
 */
export async function plasmaFlux(preset = 'mini-mag-orion'): Promise<{ hoopDriftPct: number; plasmaFluxDriftPct: number; badCells: number }> {
  const c = plasmaCase(engineConfig(preset));
  let held = 0;
  for (let k = 0; k < c.cells.hold.length; k++) if (c.cells.hold[k]) held = Math.max(held, Math.abs(c.cells.psi[k]));
  let first: number | null = null;
  let drift = 0;
  let frame = 0;
  let began: Float32Array | null = null;
  const { run } = await runPulse(c, undefined, (r) => {
    if (frame++ % 4 && first !== null) return;
    const t = plasmaTotals(r.sim, c.setup);
    if (t.pellet < 0.99) return;
    const mean = t.psiMass / t.pellet;
    if (first === null) first = mean;
    drift = Math.max(drift, Math.abs(mean - first));
  }, undefined, (r) => {
    // The field the pulse starts from, settled and scaled: not the loop formula's.
    began = plasmaTotals(r.sim, c.setup).psi;
    held = 0;
    for (let k = 0; k < c.cells.hold.length; k++) if (c.cells.hold[k]) held = Math.max(held, Math.abs(began[4 * k]));
  });
  const end = plasmaTotals(run.sim, c.setup);
  let hoop = 0;
  for (let k = 0; k < c.cells.hold.length; k++) if (c.cells.hold[k]) hoop = Math.max(hoop, Math.abs(end.psi[4 * k] - began![4 * k]));
  return { hoopDriftPct: pct(hoop / held), plasmaFluxDriftPct: pct(drift / held), badCells: end.bad };
}

/** A hot ball on the axis at the middle of a grid with a field the same everywhere, no hoops and no ship. */
function ballCase(): { cells: PlasmaCells; setup: PlasmaSetup; field: number; centre: number; cell: number } {
  const cell = BALL_SPAN / PLASMA_NX;
  const n = PLASMA_NX * PLASMA_NY;
  const gamma = 5 / 3;
  // E = pi B² R³ with the magnetic constant 1 and the ball's energy a half.
  const field = Math.sqrt(0.5 / (Math.PI * BALL_STOP ** 3));
  const state = new Float32Array(4 * n);
  const scalar = new Float32Array(2 * n);
  const psi = new Float32Array(n);
  const density = VACUUM_SHARE / ((4 * Math.PI) / 3);
  const ambient = { density, pressure: (density * VACUUM_SOUND * VACUUM_SOUND) / gamma };
  const centre = PLASMA_NX / 2;
  const radius = Math.max(BALL_MIN_CELLS * cell, BALL_NOZZLE_SHARE);
  let volume = 0;
  for (let j = 0; j < PLASMA_NY; j++) {
    const r = (j + 0.5) * cell;
    for (let i = 0; i < PLASMA_NX; i++) {
      const k = j * PLASMA_NX + i;
      psi[k] = 0.5 * field * r * r;
      state[4 * k] = ambient.density;
      state[4 * k + 3] = ambient.pressure / (gamma - 1);
      if (Math.hypot((i - centre) * cell, r) <= radius) {
        scalar[2 * k] = 1;
        volume += 2 * Math.PI * r * cell * cell;
      }
    }
  }
  for (let k = 0; k < n; k++) {
    if (!scalar[2 * k]) continue;
    scalar[2 * k] = 1 / volume;
    state[4 * k] = 1 / volume;
    state[4 * k + 3] = 0.5 / volume;
  }
  // As plasmaCells has it: the ball's free spread, and the field's waves at their cap.
  const sound = Math.sqrt(gamma * (gamma - 1) * 0.5);
  const maxFast = (2 / (gamma - 1)) * sound + Math.hypot(sound, ALFVEN_CAP);
  return {
    cells: { state, scalar, psi, hold: new Uint8Array(n), ambient, maxFast },
    setup: { gamma, span: BALL_SPAN, upstream: BALL_SPAN / 2, shipCols: 0, shipRows: 0, maxFast },
    field, centre, cell,
  };
}

/**
 * That ball run with one field solve: how far out its waist got (the farthest cell at right
 * angles to the field that is at least half pellet), whether it came back in by 15% after, and
 * when psi at a probe half as far out again as the textbook radius had fallen 15% (the field
 * being pushed out past it), with the step then.
 */
async function ballRun(fieldSolve: FieldSolve, fixed = false, weightAll = false) {
  const b = ballCase();
  const run = plasmaRunner(b.cells, fixed ? { ...b.setup, field: 'fixed', weight: weightAll ? 'all' : 'field' } : b.setup, fieldSolve);
  const probeRow = Math.floor((1.5 * BALL_STOP) / b.cell);
  const probeAtStart = b.cells.psi[probeRow * PLASMA_NX + b.centre];
  let stoppedAt = 0;
  let bounced = false;
  let fellAt: number | null = null;
  let stepAtFall = 0;
  const track: { time: number; waist: number }[] = [];
  while (run.sim.time < BALL_TIME && !bounced) {
    const before = run.sim.time;
    const took = await run.frame(BALL_TIME, BALL_STEPS_A_FRAME);
    if (!took) break;
    const state = readBlock(run.sim.texture, b.centre, 0, 1, PLASMA_NY);
    const scalar = readBlock(run.sim.scalarTexture, b.centre, 0, 1, PLASMA_NY);
    let waist = 0;
    for (let j = 0; j < PLASMA_NY; j++) if (scalar[4 * j] >= 0.5 * Math.max(state[4 * j], SOLVER_RHO_MIN)) waist = (j + 1) * b.cell;
    track.push({ time: run.sim.time, waist });
    stoppedAt = Math.max(stoppedAt, waist);
    if (waist < 0.85 * stoppedAt) bounced = true;
    if (fellAt === null && readBlock(run.sim.psiTexture, b.centre, probeRow, 1, 1)[0] <= 0.85 * probeAtStart) {
      fellAt = run.sim.time;
      stepAtFall = (run.sim.time - before) / took;
    }
  }
  let bad = 0;
  const end = plasmaTotals(run.sim, b.setup);
  bad = end.bad;
  return { stoppedAt, bounced, fellAt, stepAtFall, bad, track, steps: run.steps };
}

let ballReference: { fellAt: number | null } | null = null;

/**
 * Design check 3: a hot ball in a field that is the same everywhere must stop near
 * (E / (pi B²))^(1/3) and bounce. `lagSteps` is how many steps later the field at the probe
 * moved than with 200 sweeps a step, taken as fully solved (run once and kept).
 */
export async function plasmaBall(fieldSolve: FieldSolve = PLASMA_FIELD_SOLVE, fixed = false, weightAll = false): Promise<{ stoppedAt: number; textbook: number; offPct: number; bounced: boolean; lagSteps: number; steps: number; badCells: number }> {
  if (!ballReference && !fixed) ballReference = await ballRun({ kind: 'sor', sweeps: LAG_REFERENCE_SWEEPS, omega: fieldSolve.omega });
  const run = await ballRun(fieldSolve, fixed, weightAll);
  const lag = run.fellAt !== null && ballReference && ballReference.fellAt !== null && run.stepAtFall > 0 ? (run.fellAt - ballReference.fellAt) / run.stepAtFall : NaN;
  return {
    stoppedAt: sig(run.stoppedAt), textbook: BALL_STOP, offPct: pct(run.stoppedAt / BALL_STOP - 1),
    bounced: run.bounced, lagSteps: Math.round(lag), steps: run.steps, badCells: run.bad,
  };
}

/** The ball's waist against time for one field solve: for looking at how it stops. */
export async function plasmaBallTrack(fieldSolve: FieldSolve = PLASMA_FIELD_SOLVE, every = 10): Promise<{ time: number; waist: number }[]> {
  const run = await ballRun(fieldSolve);
  return run.track.filter((_, n) => n % every === 0).map((t) => ({ time: sig(t.time), waist: sig(t.waist) }));
}

/**
 * Design check 4: the gas's energy plus the field's through one stock pulse. `driftPct` is the
 * most the two together moved from their start, as a share of it, up to the moment 1% of the
 * pellet had left the grid (`heldUntilS`, seconds of the pulse); `leftGridPct` is how much of
 * the starting total was no longer on the grid at the end.
 */
export async function plasmaEnergy(preset = 'mini-mag-orion', edges: 'open' | 'held' = 'open'): Promise<{ driftPct: number; leftGridPct: number; heldUntilS: number; fieldSharePct: number }> {
  const stock = plasmaCase(engineConfig(preset));
  const c: PlasmaCase = { ...stock, setup: { ...stock.setup, edges } };
  let first: { gas: number; field: number } | null = null;
  let drift = 0;
  let heldUntil: number | null = null;
  let frame = 0;
  const { run } = await runPulse(c, undefined, (r) => {
    if (frame++ % 4 && first !== null) return;
    if (heldUntil !== null) return;
    const t = plasmaTotals(r.sim, c.setup);
    if (t.pellet < 0.99) {
      heldUntil = r.sim.time;
      return;
    }
    const whole = first!.gas + first!.field;
    const now = t.gas + t.field - whole;
    if (Math.abs(now) > Math.abs(drift)) drift = now;
  }, undefined, (r) => {
    // The start itself, as the solver holds it: the field settled and scaled, before a step.
    const t = plasmaTotals(r.sim, c.setup);
    first = { gas: t.gas, field: t.field };
  });
  const end = plasmaTotals(run.sim, c.setup);
  const whole = first!.gas + first!.field;
  return {
    driftPct: pct(drift / whole),
    leftGridPct: pct(1 - (end.gas + end.field) / whole),
    heldUntilS: sig((heldUntil ?? run.sim.time) * c.units.timeS),
    fieldSharePct: pct(first!.field / whole),
  };
}

/**
 * Design check 5: each stock magnetic pulse engine, and on Mini-Mag Orion, the Fusion Driven
 * Rocket and VISTA every slider that shapes a single pulse at both ends (energy, mass, nozzle,
 * coil current; the pulse rate only spaces pulses apart). Steps for the pulse, anything not a
 * number, and the share of the pellet that left the nozzle other than through its last hoop.
 */
export async function plasmaEnds(only?: string, fixed = false): Promise<{ case: string; stepsForPulse: number; badCells: number; leakedPct: number; throughPct: number }[]> {
  const rows: { case: string; stepsForPulse: number; badCells: number; leakedPct: number; throughPct: number }[] = [];
  const one = async (name: string, cfg: EngineConfig) => {
    let c: PlasmaCase;
    try {
      c = plasmaCase(cfg);
      if (fixed) c = fixedField(c);
    } catch (err) {
      rows.push({ case: `${name} (${(err as Error).message})`, stepsForPulse: 0, badCells: 0, leakedPct: 0, throughPct: 0 });
      return;
    }
    const pulse = await runPulse(c);
    rows.push({
      case: pulse.finished ? name : `${name} (not finished)`,
      stepsForPulse: pulse.run.steps,
      badCells: plasmaTotals(pulse.run.sim, c.setup).bad,
      leakedPct: pct(pulse.leaked),
      throughPct: pct(pulse.through),
    });
  };
  for (const preset of MAG_PRESETS) {
    if (only && preset !== only) continue;
    await one(`${preset}, stock`, engineConfig(preset));
  }
  for (const preset of [MAG_PRESETS[0], MAG_PRESETS[3], MAG_PRESETS[5]]) {
    if (only && preset !== only) continue;
    const stock = engineConfig(preset);
    const R = rangesFor(stock.energy);
    const ends = (k: 'pulseYieldKt' | 'pulseMassKg' | 'exitDia' | 'coilCurrentMA') => [R[k].min, R[k].max];
    for (const pulseYieldKt of ends('pulseYieldKt'))
      for (const pulseMassKg of ends('pulseMassKg'))
        for (const exitDia of ends('exitDia'))
          for (const coilCurrentMA of ends('coilCurrentMA')) {
            const cfg = sanitize({ ...stock, pulseYieldKt, pulseMassKg, exitDia, coilCurrentMA });
            await one(`${preset}, ${sig(cfg.pulseYieldKt * KT_J / 1e9)} GJ ${cfg.pulseMassKg} kg ${cfg.exitDia} m nozzle ${cfg.coilCurrentMA} MA`, cfg);
          }
  }
  return rows;
}

/** The same pulse with the field not solved: fixed as the loop formula has it, pushing by the squeeze rule (fieldPush.ts). */
function fixedField(c: PlasmaCase, fieldTimes = 1, weightAll = false): PlasmaCase {
  const cells = fieldTimes === 1 ? c.cells : { ...c.cells, psi: c.cells.psi.map((v) => v * fieldTimes) };
  return { ...c, cells, setup: { ...c.setup, field: 'fixed', weight: weightAll ? 'all' : 'field' } };
}

/** The squeeze at its most along the nozzle as the gas stands, by the processor's own rules. */
function squeezeNow(c: PlasmaCase, sim: PlasmaSim, line: Float32Array): number {
  const state = read(sim.texture, PLASMA_NX, PLASMA_NY);
  const scalar = read(sim.scalarTexture, PLASMA_NX, PLASMA_NY);
  let most = 1;
  for (let i = 0; i < PLASMA_NX; i++) {
    if (!(line[i] > 0)) continue;
    const share = (j: number) => {
      if (plasmaSolid(c.setup, i, j)) return 0;
      const k = 4 * (j * PLASMA_NX + i);
      return plasmaShare(Math.min(1, Math.max(0, scalar[k] / Math.max(state[k], 1e-6))));
    };
    most = Math.max(most, squeezeOf(filledShare(share, line[i], c.grid.cell, PLASMA_NY)));
  }
  return most;
}

/**
 * One pulse with the field not solved, N s: the field's push on the plasma (the ship gets the
 * equal and opposite), the gas's on the ship's face, the two together beside the formula's;
 * the squeeze at its most; how the pellet left; steps and bad cells. `fieldTimes` scales the
 * hoops' field: 0 is the plain gas, which the field must not push at all.
 */
export async function pushPulse(preset = 'mini-mag-orion', fieldTimes = 1, weightAll = false): Promise<{
  fieldNs: number; shipNs: number; formulaNs: number; ofFormulaPct: number; squeezeMost: number; lastFifthAddedPct: number;
  leakedPct: number; throughPct: number; steps: number; badCells: number; finished: boolean;
}> {
  const c = fixedField(plasmaCase(engineConfig(preset)), fieldTimes, weightAll);
  const line = nozzleLine(c.cells.hold, c.grid.cell, c.setup.upstream);
  let most = 1;
  let frame = 0;
  const pulse = await runPulse(c, undefined, (r) => {
    if (frame++ % 4 === 0) most = Math.max(most, squeezeNow(c, r.sim, line));
  });
  const si = c.units.impulseNs;
  const total = pulse.push.gridNs + pulse.push.shipNs;
  const before = pulse.pushAtFourFifths ? pulse.pushAtFourFifths.gridNs + pulse.pushAtFourFifths.shipNs : NaN;
  return {
    fieldNs: sig(pulse.push.gridNs * si), shipNs: sig(pulse.push.shipNs * si), formulaNs: sig(c.start.formulaKickNs),
    ofFormulaPct: pct((total * si) / c.start.formulaKickNs), squeezeMost: sig(most), lastFifthAddedPct: pct((total - before) / total),
    leakedPct: pct(pulse.leaked), throughPct: pct(pulse.through), steps: pulse.run.steps,
    badCells: plasmaTotals(pulse.run.sim, c.setup).bad, finished: pulse.finished,
  };
}

/**
 * One stock pulse's push where it lands, N s: on the hoops, on the ship's aft face, and the
 * field's push on the plasma summed over the grid (a cross-check on the hoops'), beside the
 * formula's. The coils' peak is the hoops' summed current at its most, beside the slider's.
 */
export async function plasmaPush(preset: EngineSpec = 'mini-mag-orion', fieldSolve?: FieldSolve): Promise<{
  hoopsNs: number; shipNs: number; gridNs: number; wholeGridNs: number; formulaNs: number; ofFormulaPct: number; peakCoilMA: number; endCoilMA: number; sliderMA: number;
  lastFifthAddedPct: number; leakedPct: number; throughPct: number; steps: number;
}> {
  const c = plasmaCase(engineConfig(preset));
  const pulse = await runPulse(c, fieldSolve);
  // The same pulse again, the grid adding up the field's whole push on everything but the hoops.
  const whole = await runPulse({ ...c, setup: { ...c.setup, gridPush: 'whole' } }, fieldSolve);
  const si = c.units.impulseNs;
  const total = pulse.push.hoopsNs + pulse.push.shipNs;
  const before = pulse.pushAtFourFifths ? pulse.pushAtFourFifths.hoopsNs + pulse.pushAtFourFifths.shipNs : NaN;
  return {
    hoopsNs: sig(pulse.push.hoopsNs * si), shipNs: sig(pulse.push.shipNs * si), gridNs: sig(pulse.push.gridNs * si), wholeGridNs: sig(whole.push.gridNs * si),
    formulaNs: sig(c.start.formulaKickNs), ofFormulaPct: pct((total * si) / c.start.formulaKickNs),
    peakCoilMA: sig((pulse.push.peakHoopCurrent * c.units.currentA) / 1e6),
    endCoilMA: sig((pulse.push.hoopCurrent * c.units.currentA) / 1e6), sliderMA: c.cfg.coilCurrentMA,
    lastFifthAddedPct: pct((total - before) / total), leakedPct: pct(pulse.leaked), throughPct: pct(pulse.through), steps: pulse.run.steps,
  };
}

/**
 * The proving step's push check again on a grid of wider reach (plasmaSize.ts): the same cell,
 * `reach` times the columns and rows, so the edges stand that much further from the hoops. For
 * each reach, the push lost through the edges is the field's whole push on everything but the
 * hoops less the hoops' own push, which should be nothing: the field pushes the hoops and the
 * rest equally and oppositely. Also the cost of a frame of 16 steps and the seconds the two
 * pulses took. `forward` is the share of the grid's length forward of the ship's end, a
 * sixteenth unless given. The reach is put back to 1 at the end, whatever happens.
 */
export async function plasmaReach(reaches = [1, 1.5, 2, 3], preset: EngineSpec = 'mini-mag-orion', fieldSolve?: FieldSolve, forward?: number) {
  const rows = [];
  try {
    for (const reach of reaches) {
      setPlasmaReach(reach, forward);
      const c = plasmaCase(engineConfig(preset));
      const t0 = performance.now();
      const p = await plasmaPush(preset, fieldSolve);
      const seconds = (performance.now() - t0) / 1000;
      const bad = plasmaTotals(plasmaSolver(), c.setup).bad;
      const lost = p.wholeGridNs - p.hoopsNs;
      // How near the nearest edge of the grid comes to a hoop, nozzle radii.
      let nearest = Infinity;
      for (const loop of c.start.loops) {
        const x = (loop.x - c.start.shipLenM) / c.start.nozzleRadiusM;
        const r = loop.r / c.start.nozzleRadiusM;
        nearest = Math.min(nearest, x + c.grid.upstream, c.grid.span - c.grid.upstream - x, (c.grid.span * PLASMA_NY) / PLASMA_NX - r);
      }
      // As design check 6: the share of the starting ball's energy the push stands for, push² / (2 x mass x energy).
      const pushNs = p.hoopsNs + p.shipNs;
      rows.push({
        reach, cells: `${PLASMA_NX} x ${PLASMA_NY}`, lengthRadii: sig(c.grid.span), forwardRadii: sig(c.grid.upstream), heightRadii: sig((c.grid.span * PLASMA_NY) / PLASMA_NX),
        hoopsNs: p.hoopsNs, shipNs: p.shipNs, appliedGridNs: p.gridNs, wholeGridNs: p.wholeGridNs, lostThroughEdgesNs: sig(lost),
        lostOfWholePct: pct(lost / p.wholeGridNs), ofFormulaPct: p.ofFormulaPct, formulaNs: p.formulaNs,
        shareTurnedPct: pct((Math.sign(pushNs) * pushNs * pushNs) / (2 * c.start.massKg * c.start.energyJ)), nearestEdgeRadii: sig(nearest), leakedPct: p.leakedPct, throughPct: p.throughPct,
        lastFifthAddedPct: p.lastFifthAddedPct, peakCoilMA: p.peakCoilMA, steps: p.steps, badCells: bad,
        finished: p.steps < PLASMA_STEP_CAP, frameOf16Ms: plasmaCost(16, fieldSolve), secondsForTwoPulses: +seconds.toFixed(1),
      });
    }
  } finally {
    setPlasmaReach(1);
  }
  return rows;
}

/**
 * For a picture of a pulse (not a measurement): one stock pulse on a grid of this reach, stopped
 * at each of `times` (solver time, a pulse being 5), with the pellet's density and the flux
 * function a cell each, and the pushes so far in N s. Lines of equal flux are the field's lines.
 * `plasmaNs` is the field's push on the plasma as applied, or with `whole` its push on everything
 * but the hoops.
 * The reach is put back to 1 at the end.
 */
export async function plasmaSnapshots(reach = 1, times = [0.3, 1, 2.5, 5], preset = 'mini-mag-orion', forward?: number, whole = false) {
  try {
    setPlasmaReach(reach, forward);
    const c = plasmaCase(engineConfig(preset));
    const run = plasmaRunner(c.cells, whole ? { ...c.setup, gridPush: 'whole' } : c.setup);
    const n = PLASMA_NX * PLASMA_NY;
    const si = c.units.impulseNs;
    const shots = [];
    for (const t of times) {
      while (run.sim.time < t && run.steps < PLASMA_STEP_CAP) {
        const took = await run.frame(t, PLASMA_STEPS_A_FRAME);
        // As the whole-pulse tools do by counting what crosses: a cell read back each frame, or on
        // some cards the solver's own readings (its step among them) are never marked ready.
        readBlock(run.sim.texture, 0, 0, 1, 1);
        if (!took) break;
      }
      const push = await run.pushNow();
      const scalar = read(run.sim.scalarTexture, PLASMA_NX, PLASMA_NY);
      const field = read(run.sim.psiTexture, PLASMA_NX, PLASMA_NY);
      const pellet = new Float32Array(n);
      const psi = new Float32Array(n);
      for (let k = 0; k < n; k++) { pellet[k] = scalar[4 * k]; psi[k] = field[4 * k]; }
      shots.push({ time: run.sim.time, steps: run.steps, hoopsNs: push.hoopsNs * si, shipNs: push.shipNs * si, plasmaNs: push.gridNs * si, pellet, psi });
    }
    return {
      reach, nx: PLASMA_NX, ny: PLASMA_NY, cell: c.grid.cell, upstream: c.grid.upstream, shipCols: c.grid.shipCols, shipRows: c.grid.shipRows,
      hold: c.cells.hold, formulaNs: c.start.formulaKickNs, shots,
    };
  } finally {
    setPlasmaReach(1);
  }
}

/**
 * Design check 6, VISTA's capsule: the share of its charged debris' energy the simulated nozzle
 * turned into the jet, push² / (2 x mass x debris energy), beside the paper's 32%.
 */
export async function plasmaVista(): Promise<{ shareTurnedPct: number; paperPct: 32; pushNs: number; formulaNs: number }> {
  const c = plasmaCase(engineConfig('vista'));
  const pulse = await runPulse(c);
  const pushNs = (pulse.push.hoopsNs + pulse.push.shipNs) * c.units.impulseNs;
  return {
    shareTurnedPct: pct((pushNs * pushNs) / (2 * c.start.massKg * c.start.energyJ)), paperPct: 32,
    pushNs: sig(pushNs), formulaNs: sig(c.start.formulaKickNs),
  };
}

/**
 * Design check 7: milliseconds a frame for `steps` steps with one field solve, over 120 frames,
 * on a stock Mini-Mag Orion pulse. Each frame ends by reading one cell back, which cannot return
 * until the card has done the frame's work. (`gl.finish()`, which `blastCost` waits on, was seen
 * to return before the work was done on an Intel UHD 730 through Direct3D: it gave figures eight
 * times too low.) `blast: true` times the blast's own solver the same way, for comparison.
 */
export function plasmaCost(steps: number, fieldSolve: FieldSolve = PLASMA_FIELD_SOLVE, blast = false, fixed = false): number {
  let frame: () => void;
  if (blast) {
    const run = blastRunner(blastCase(engineConfig('orion-10m'), IN_SPACE));
    frame = () => {
      run.sim.advance(Infinity, steps);
      readBlock(run.sim.texture, 0, 0, 1, 1);
    };
  } else {
    const stock = plasmaCase(engineConfig('mini-mag-orion'));
    const c = fixed ? fixedField(stock) : stock;
    const run = plasmaRunner(c.cells, c.setup, fieldSolve);
    frame = () => {
      run.sim.advance(Infinity, steps);
      readBlock(run.sim.texture, 0, 0, 1, 1);
    };
  }
  frame();
  const t0 = performance.now();
  for (let n = 0; n < COST_FRAMES; n++) frame();
  return +((performance.now() - t0) / COST_FRAMES).toFixed(3);
}

/** What the fastest cell's signal is made of, read from the gas as it stands. For gate 1 of the steady-stepping design. */
function stepMakeup(sim: PlasmaSim, setup: PlasmaSetup) {
  const state = read(sim.texture, PLASMA_NX, PLASMA_NY);
  const scalar = read(sim.scalarTexture, PLASMA_NX, PLASMA_NY);
  const of = (k: number) => {
    const rho = state[4 * k];
    const u = Math.hypot(state[4 * k + 1], state[4 * k + 2]) / rho;
    const p = Math.max((setup.gamma - 1) * (state[4 * k + 3] - 0.5 * rho * u * u), 0);
    return { i: k % PLASMA_NX, j: Math.floor(k / PLASMA_NX), density: rho, plasma: plasmaShare(Math.min(1, Math.max(0, scalar[4 * k] / rho))), flow: u, sound: Math.sqrt((setup.gamma * p) / rho) };
  };
  let top = -1, topSum = 0, densest = 0;
  for (let j = 0; j < PLASMA_NY; j++) for (let i = 0; i < PLASMA_NX; i++) {
    const k = j * PLASMA_NX + i;
    if (plasmaSolid(setup, i, j) || !(state[4 * k] > 0)) continue;
    const c = of(k);
    densest = Math.max(densest, c.density);
    if (Number.isFinite(c.flow + c.sound) && c.flow + c.sound > topSum) { topSum = c.flow + c.sound; top = k; }
  }
  const c = of(top);
  return { i: c.i, j: c.j, density: sig(c.density), densest: sig(densest), plasma: sig(c.plasma), flow: sig(c.flow), sound: sig(c.sound) };
}

/**
 * Gate 1 of the steady-stepping design: through a run with the field fixed, at each of `at`
 * steps, the cell whose flow speed plus sound speed is greatest, and the fastest signal the
 * solver itself stepped by (worked back from its step), which has the field's speed in it too.
 */
export async function stepProbe(which: 'ball' | string, weightAll: boolean, at: number[], stepsAFrame = 16) {
  const ball = which === 'ball' ? ballCase() : null;
  const pulse = ball ? null : fixedField(plasmaCase(engineConfig(which)), 1, weightAll);
  const cells = ball ? ball.cells : pulse!.cells;
  const setup: PlasmaSetup = ball ? { ...ball.setup, field: 'fixed', weight: weightAll ? 'all' : 'field' } : pulse!.setup;
  const until = ball ? BALL_TIME : PLASMA_PULSE_TIME;
  const run = plasmaRunner(cells, setup);
  const cell = setup.span / PLASMA_NX;
  const rows: Record<string, number>[] = [];
  for (const steps of at) {
    let step = 0;
    while (run.steps < steps && run.sim.time < until) {
      const before = run.sim.time;
      const took = await run.frame(until, stepsAFrame);
      // A real read each frame, so the solver's own reading of its fastest signal is not left
      // frames behind: with weight 'all' a late reading breaks the run down (9 December 2026).
      readBlock(run.sim.texture, 0, 0, 1, 1);
      if (!took) break;
      step = (run.sim.time - before) / took;
    }
    rows.push({ steps: run.steps, time: sig(run.sim.time), solverFastest: sig((PLASMA_CFL * cell) / (1.25 * step)), ...stepMakeup(run.sim, setup) });
    if (run.sim.time >= until) break;
  }
  return rows;
}

/**
 * Gate 3b of the pressure-solve design: on the gas as it stands partway through a run with the
 * field fixed, the pressure equation for a step as long as a fastest signal of `fastest` would
 * allow (the fallback's is about 7), and the sweeps it takes to settle every cell to within 1%
 * of the answer, starting from the pressure the gas has, for each over-relaxation in `omegas`.
 * The answer is from sweeping until the equation is met to one part in ten million, or 40,000
 * sweeps. The sweeping is done here, off the graphics card.
 */
export async function pressureSweeps(which: 'ball' | string, weightAll: boolean, atSteps: number, fastest = 7, omegas = [1, 1.5, 1.8, 1.9, 1.95]) {
  const ball = which === 'ball' ? ballCase() : null;
  const pulse = ball ? null : fixedField(plasmaCase(engineConfig(which)), 1, weightAll);
  const cells = ball ? ball.cells : pulse!.cells;
  const setup: PlasmaSetup = ball ? { ...ball.setup, field: 'fixed', weight: weightAll ? 'all' : 'field' } : pulse!.setup;
  const until = ball ? BALL_TIME : PLASMA_PULSE_TIME;
  const run = plasmaRunner(cells, setup);
  while (run.steps < atSteps && run.sim.time < until) {
    if (!(await run.frame(until, ball ? 8 : 16))) break;
    readBlock(run.sim.texture, 0, 0, 1, 1);
  }
  const state = read(run.sim.texture, PLASMA_NX, PLASMA_NY);
  const n = PLASMA_NX * PLASMA_NY;
  const cell = setup.span / PLASMA_NX;
  const dt = (PLASMA_CFL * cell) / (1.25 * fastest);
  const g = {
    nx: PLASMA_NX, ny: PLASMA_NY, cell, dt, gamma: setup.gamma,
    density: new Float64Array(n), pressure: new Float64Array(n), ux: new Float64Array(n), ur: new Float64Array(n),
    wall: new Uint8Array(n), kept: new Uint8Array(n),
  };
  let stiffest = 0, sweptCells = 0, overOne = 0;
  for (let j = 0; j < PLASMA_NY; j++) for (let i = 0; i < PLASMA_NX; i++) {
    const k = j * PLASMA_NX + i;
    const rho = state[4 * k];
    if (plasmaSolid(setup, i, j) || !(rho > 0) || !Number.isFinite(rho)) { g.wall[k] = 1; g.density[k] = 1; g.pressure[k] = 1; continue; }
    g.density[k] = rho;
    g.ux[k] = state[4 * k + 1] / rho;
    g.ur[k] = state[4 * k + 2] / rho;
    g.pressure[k] = Math.max((setup.gamma - 1) * (state[4 * k + 3] - 0.5 * rho * (g.ux[k] ** 2 + g.ur[k] ** 2)), 1e-12);
    if (i === 0 || i === PLASMA_NX - 1 || j === PLASMA_NY - 1) { g.kept[k] = 1; continue; }
    const courant = (Math.sqrt((setup.gamma * g.pressure[k]) / rho) * dt) / cell;
    stiffest = Math.max(stiffest, courant);
    sweptCells++;
    if (courant > 1) overOne++;
  }
  const eq = pressureEquation(g);
  const exact = Float64Array.from(g.pressure);
  let exactSweeps = 0;
  while (exactSweeps < 40000 && residualOf(eq, exact) > 1e-7) {
    for (let m = 0; m < 250; m++) sweep(eq, exact, 1.9);
    exactSweeps += 250;
    await nextTurn();
  }
  const settle: Record<string, number> = {};
  for (const omega of omegas) {
    const p = Float64Array.from(g.pressure);
    let sweeps = 0;
    const settled = () => {
      for (let k = 0; k < n; k++) if (eq.swept[k] && Math.abs(p[k] - exact[k]) > 0.01 * Math.abs(exact[k])) return false;
      return true;
    };
    while (!settled() && sweeps < 5000) {
      for (let m = 0; m < (sweeps < 100 ? 1 : 10); m++) sweep(eq, p, omega);
      sweeps += sweeps < 100 ? 1 : 10;
      if (sweeps % 200 === 0) await nextTurn();
    }
    settle[String(omega)] = settled() ? sweeps : Infinity;
  }
  return { steps: run.steps, time: sig(run.sim.time), stepLength: sig(dt), soundStepsAcrossACell: sig(stiffest), cellsSwept: sweptCells, cellsOverOne: overOne, answerSweeps: exactSweeps, answerMiss: sig(residualOf(eq, exact)), settle };
}

// ---- The magnetic pulse engines with the field stood in for by a wall (fieldWall.ts) ----

const WALL_STEP_CAP = 40_000;

/** One pulse set up for the blast solver, as the app sets it up (wallInputs.ts). Null where the field is broken. */
function wallCase(cfg: EngineConfig) {
  const result = simulate(cfg, flightAt(IN_SPACE));
  return { structural: result.limits.structural, pulse: wallPulseOf(cfg, result, engineProfile(cfg).magPulse) };
}

function wallStart(c: WallPulse): BlastSim {
  const sim = begin().blast;
  sim.start(c.cells, c.setup);
  return sim;
}

/** The running totals of pressure, a cell each, and the cells marked as having been put back or not numbers. */
function wallTotals(sim: BlastSim): { total: Float32Array; bad: number } {
  const state = read(sim.texture, SIM_NX, SIM_NY);
  const scalar = read(sim.scalarTexture, SIM_NX, SIM_NY);
  const total = new Float32Array(SIM_NX * SIM_NY);
  let bad = 0;
  for (let n = 0; n < total.length; n++) {
    const t = scalar[4 * n + 1];
    let wrong = !(t >= 0) || !Number.isFinite(scalar[4 * n]);
    for (let m = 0; m < 4; m++) if (!Number.isFinite(state[4 * n + m])) wrong = true;
    if (wrong) bad++;
    else total[n] = t;
  }
  return { total, bad };
}

/**
 * One pulse of a magnetic pulse engine with its field stood in for by a wall, run on the blast
 * solver a frame at a time as the app would run it, nothing read between frames. The push is
 * the pressure on the wall's faces over the pulse (wallPush); `ofMostPct` is against the most
 * the pellet's energy could give its mass, the square root of twice the one times the other;
 * `rimPct` is the share of the push that fell on the wall's own end round the bowl's mouth,
 * which a field does not have; `lastFifthAddedPct` how much of the push came in the last fifth
 * of the time. A field the app calls broken (structural limit 1 or more) has no wall and is
 * not run.
 */
export async function wallPulse(spec: EngineSpec = 'mini-mag-orion', stepsAFrame = 64): Promise<{
  structural: number; shrink: number; atFloor: boolean; openRowsAtPellet: number; broken: boolean;
  pushNs: number; formulaNs: number; ofFormulaPct: number; ofMostPct: number; rimPct: number; lastFifthAddedPct: number;
  steps: number; finished: boolean; badCells: number;
}> {
  const made = wallCase(engineConfig(spec));
  const c = made.pulse;
  const kick = simulate(engineConfig(spec), flightAt(IN_SPACE)).magPulse?.kick ?? NaN;
  if (!c) {
    return {
      structural: sig(made.structural), shrink: 1, atFloor: false, openRowsAtPellet: 0, broken: true,
      pushNs: NaN, formulaNs: sig(kick), ofFormulaPct: NaN, ofMostPct: NaN, rimPct: NaN, lastFifthAddedPct: NaN, steps: 0, finished: false, badCells: 0,
    };
  }
  const base = { structural: sig(c.structural), shrink: sig(c.shrink), atFloor: c.shrink <= WALL_SHRINK_MIN, openRowsAtPellet: c.rows[c.grid.focusCol], broken: false };
  const sim = wallStart(c);
  const pushOf = (total: Float32Array) => wallPush(total, c.rows, SIM_NX, SIM_NY, c.grid.cell) * c.units.impulseNs;
  let steps = 0;
  let atFourFifths = NaN;
  while (sim.time < WALL_RUN_TIME && steps < WALL_STEP_CAP) {
    sim.advance(WALL_RUN_TIME, stepsAFrame);
    if (!sim.lastSteps) break;
    steps += sim.lastSteps;
    if (Number.isNaN(atFourFifths) && sim.time >= 0.8 * WALL_RUN_TIME) atFourFifths = pushOf(wallTotals(sim).total);
    await nextTurn();
  }
  const end = wallTotals(sim);
  const push = pushOf(end.total);
  // The rim: what the push would be without the columns aft of the wall's last.
  let last = -1;
  for (let i = 0; i < SIM_NX; i++) if (c.rows[i] < SIM_NY) last = i;
  const inside = Float32Array.from(end.total);
  for (let j = 0; j < SIM_NY; j++) for (let i = last + 1; i < SIM_NX; i++) inside[j * SIM_NX + i] = 0;
  return {
    ...base,
    pushNs: sig(push), formulaNs: sig(c.start.formulaKickNs), ofFormulaPct: +((100 * push) / c.start.formulaKickNs).toFixed(2),
    ofMostPct: +((100 * push) / c.units.impulseNs).toFixed(2), rimPct: +((100 * (push - pushOf(inside))) / push).toFixed(2),
    lastFifthAddedPct: +((100 * (push - atFourFifths)) / push).toFixed(2),
    steps, finished: steps < WALL_STEP_CAP && sim.time >= 0.99 * WALL_RUN_TIME, badCells: end.bad,
  };
}

/** `wallPulse` on the stock Mini-Mag Orion with one of coil current, pellet energy and pellet mass at each end of its slider. */
export async function wallEnds(preset = 'mini-mag-orion') {
  const stock = getPreset(preset)!.config;
  const R = rangesFor(stock.energy);
  const rows: ({ case: string } & Awaited<ReturnType<typeof wallPulse>>)[] = [];
  for (const k of ['coilCurrentMA', 'pulseYieldKt', 'pulseMassKg'] as const) {
    for (const v of [R[k].min, R[k].max]) {
      const cfg = sanitize({ ...stock, [k]: v });
      rows.push({ case: `${k} ${v}`, ...(await wallPulse({ name: `${preset} ${k} ${v}`, cfg })) });
    }
  }
  return rows;
}

/**
 * Milliseconds a frame of `steps` steps, timed over 60 frames with a real read of the grid each
 * (this pane's `gl.finish()` returns early): the wall's pulse on a stock engine beside a stock
 * 10 m Orion blast in a vacuum, the same solver without a wall.
 */
export function wallCost(steps = 16, preset = 'mini-mag-orion'): { wallMs: number; orionMs: number } {
  const time = (sim: BlastSim) => {
    const frame = () => { sim.advance(Infinity, steps); readBlock(sim.texture, 0, 0, 1, 1); };
    frame();
    const t0 = performance.now();
    for (let n = 0; n < 60; n++) frame();
    return +((performance.now() - t0) / 60).toFixed(3);
  };
  const wallMs = time(wallStart(wallCase(engineConfig(preset)).pulse!));
  const orionMs = time(blastRunner(blastCase(engineConfig('orion-10m'), IN_SPACE)).sim);
  return { wallMs, orionMs };
}

// ---- A plasma thruster's exhaust in the plume grid ----
//
// Stage 1 of docs/superpowers/specs/2026-12-23-beam-plumes-design.md: the MPD thruster's and
// VASIMR's exhausts run through the plume solver as a hot gas, with no picture, to be measured.
//
//   acc.plasmaPlume('princeton-mpd');                       // the stock engine
//   acc.plasmaPlume('vx-200', { tempEV: 50 });              // the same at another heat
//   acc.plasmaJet('Cory', 20200, 39.95, 10, 0.0254);        // a jet given outright
//   acc.plasmaPlumeCost();                                   // beside an ordinary plume

export interface PlasmaPlumeOptions {
  /** Heat of the plasma, eV, in place of the measured figure the app uses */
  tempEV?: number;
  /** Frames run from cold before anything is read, the first 60 of them lighting up */
  frames?: number;
  /** How long the grid is, in jet radii */
  length?: number;
}

/** Distances behind the thruster, in jet radii, at which the plume is read. */
const PLASMA_STATIONS = [0.1, 1, 2, 4, 8, 11];

/** A plasma jet run through the plume grid from cold, and what the grid then holds. */
function plasmaRun(name: string, gas: BeamGas, opt: PlasmaPlumeOptions = {}) {
  const { plume } = begin();
  const inputs = beamGasSimInputs(gas, 1);
  const length = gridLength(opt.length ?? SIM_MAX_PLASMA);
  const upstream = Math.min(2, 0.15 * length);
  const cell = (length + upstream) / SIM_NX;
  const frames = opt.frames ?? 600;
  const g = inputs.gamma;
  plume.reset();
  const t0 = performance.now();
  for (let n = 0; n < frames; n++) {
    plume.step({ ...inputs, fire: n < 60 ? (n + 1) / 60 : 1 }, length + upstream, null, upstream);
    pace(n);
  }
  context().gl.finish();
  const msAFrame = (performance.now() - t0) / frames;

  // What enters: gas at density 1, pressure 1 and speed uExit through a mouth of radius 1.
  const enters = (inputs.uExit ** 2 + 1 - inputs.pAmb) * Math.PI;
  const entersFlow = inputs.uExit * Math.PI;
  const samples = 4;
  const thrust = PLASMA_STATIONS.map(() => 0);
  const flow = PLASMA_STATIONS.map(() => 0);
  const profiles = PLASMA_STATIONS.map(() => new Float64Array(SIM_NY));
  const first: number[] = [];
  const last: number[] = [];
  for (let k = 0; k < samples; k++) {
    for (let n = 0; n < 50; n++) {
      plume.step(inputs, length + upstream, null, upstream);
      pace(n);
    }
    const state = read(plume.texture, SIM_NX, SIM_NY);
    const scalar = read(plume.scalarTexture, SIM_NX, SIM_NY);
    PLASMA_STATIONS.forEach((x, s) => {
      const i = Math.min(SIM_NX - 1, Math.floor((x + upstream) / cell));
      let f = 0;
      let m = 0;
      for (let j = 0; j < SIM_NY; j++) {
        const n = (j * SIM_NX + i) * 4;
        const rho = state[n];
        const ux = state[n + 1] / rho;
        const vr = state[n + 2] / rho;
        const p = (g - 1) * (state[n + 3] - 0.5 * rho * (ux * ux + vr * vr));
        const ring = 2 * Math.PI * (j + 0.5) * cell * cell;
        const force = rho * ux * ux + p - inputs.pAmb;
        f += force * ring;
        m += scalar[n] * ux * ring;
        profiles[s][j] += force / samples;
      }
      thrust[s] += f / enters / samples;
      flow[s] += m / entersFlow / samples;
      if (k === 0) first[s] = f / enters;
      if (k === samples - 1) last[s] = f / enters;
    });
  }
  const { plumeWild } = wildCells(g);
  const row: Record<string, string | number> = {
    jet: name,
    'leaves at (m/s)': Math.round(gas.speed),
    Mach: +gas.mach.toFixed(2),
    'heat (eV)': +gas.tempEV.toFixed(1),
    'push from pressure': pct(gas.pressureShare),
    'cells across jet radius': +(1 / cell).toFixed(1),
    'grid tall (radii)': +(SIM_NY * cell).toFixed(1),
  };
  PLASMA_STATIONS.forEach((x, s) => (row[`push at ${x}`] = pct(thrust[s])));
  PLASMA_STATIONS.forEach((x, s) => (row[`flow at ${x}`] = pct(flow[s])));
  // How far the push at each distance moved between the first reading and the last, 150 frames on.
  row['still changing'] = pct(Math.max(...PLASMA_STATIONS.map((_, s) => Math.abs(last[s] - first[s]))));
  PLASMA_STATIONS.forEach((x, s) => (row[`width at ${x} (radii)`] = +profileSigma(profiles[s], cell).toFixed(2)));
  PLASMA_STATIONS.forEach((x, s) => (row[`core width at ${x}`] = +profileCoreSigma(profiles[s], cell).toFixed(2)));
  PLASMA_STATIONS.forEach((x, s) => (row[`width by push at ${x}`] = +profileThrustSigma(profiles[s], cell).toFixed(2)));
  PLASMA_STATIONS.forEach((x, s) => (row[`90% of push within, at ${x}`] = +radiusHolding(profiles[s], cell, 0.9).toFixed(2)));
  row['cells gone wild'] = plumeWild;
  row['ms a frame'] = +msAFrame.toFixed(2);
  if (context().gl.isContextLost()) row['context lost'] = 'yes';
  return { row, profiles, cell };
}

/** The longest plume grid there is, in jet radii (SIM_MAX_LENGTH in plume.ts). */
const SIM_MAX_PLASMA = 24;

/**
 * An MPD thruster's or a VASIMR's exhaust in the plume grid: the push and the flow the grid
 * carries at a few distances (percentages of what enters; steady flow keeps both, so each should
 * be 100 until the plume is wider than the grid), and the plume's width there.
 */
export function plasmaPlume(spec: EngineSpec, opt: PlasmaPlumeOptions = {}) {
  const cfg = engineConfig(spec);
  const result = simulate(cfg, flightAt(IN_SPACE));
  let gas = beamGas(cfg, result);
  if (!gas) throw new Error('Not a running MPD thruster or VASIMR');
  if (opt.tempEV !== undefined) {
    const propellant = isBeamPropellant(cfg.propellant) ? cfg.propellant : 'argon';
    gas = { ...plasmaExit(result.thrust / result.massFlow, BEAM_PROPELLANTS[propellant].massU, opt.tempEV), radiusM: gas.radiusM, startM: gas.startM };
  }
  const name = typeof spec === 'string' ? spec : spec.name;
  const run = plasmaRun(name, gas, opt);
  const row = { ...run.row, 'formula push (N)': sig(result.thrust), 'jet radius (m)': sig(gas.radiusM) };
  // The VX-200's plume was measured as the cone holding 90% of the force between 0.4 m and 1.6 m
  // behind the engine.
  if (cfg.energy === 'vasimr') {
    const at = (metres: number) => {
      const x = metres / gas!.radiusM;
      const i = PLASMA_STATIONS.reduce((best, s, k) => (Math.abs(s - x) < Math.abs(PLASMA_STATIONS[best] - x) ? k : best), 0);
      return { x: PLASMA_STATIONS[i], r: radiusHolding(run.profiles[i], run.cell, 0.9) };
    };
    const near = at(0.4);
    const far = at(1.6);
    return { ...row, [`cone holding 90% of push, ${near.x} to ${far.x} radii (deg)`]: +coneHalfAngleDeg(near, far).toFixed(1) };
  }
  return row;
}

/** A jet given outright: its push per kg/s (m/s), the mass of its atoms, its heat (eV) and its radius (m). */
export function plasmaJet(name: string, thrustPerFlow: number, massU: number, tempEV: number, radiusM: number, opt: PlasmaPlumeOptions = {}) {
  return plasmaRun(name, { ...plasmaExit(thrustPerFlow, massU, tempEV), radiusM, startM: 0 }, opt).row;
}

/** Milliseconds a frame for a plasma plume and for an ordinary one (Merlin 1D at sea level) on the same grid. */
export function plasmaPlumeCost(frames = 240) {
  const { plume } = begin();
  const time = (inputs: SimInputs, length: number, upstream: number) => {
    plume.reset();
    for (let n = 0; n < 20; n++) plume.step(inputs, length + upstream, null, upstream);
    context().gl.finish();
    const t0 = performance.now();
    for (let n = 0; n < frames; n++) {
      plume.step(inputs, length + upstream, null, upstream);
      pace(n);
    }
    context().gl.finish();
    return +((performance.now() - t0) / frames).toFixed(2);
  };
  const length = gridLength(SIM_MAX_PLASMA);
  const upstream = Math.min(2, 0.15 * length);
  const mpd = getPreset('princeton-mpd')!.config;
  const vasimr = getPreset('vx-200')!.config;
  const bell = fingerprintSetup('bell');
  return {
    'MPD ms a frame': time(beamGasSimInputs(beamGas(mpd, simulate(mpd, flightAt(IN_SPACE)))!, 1), length, upstream),
    'VASIMR ms a frame': time(beamGasSimInputs(beamGas(vasimr, simulate(vasimr, flightAt(IN_SPACE)))!, 1), length, upstream),
    'ordinary plume ms a frame': time(bell.inputs, length, upstream),
  };
}
