import type { BlastStart } from '../physics/blast';
import { AIR_R, BLAST_EDGE, BLAST_FRAGMENT_SHADER, OPAQUE_DENSITY } from './blast.frag';
import { blastCells, blastGrid, type BlastGrid, type BlastUnits } from './blastInputs';
import { createBlastSim, type BlastSim, type PlateReading, type TotalsReading } from './blastSim';
import { WALL_EDGE, WALL_OPAQUE_DENSITY, wallGlowScale, type WallPulse } from './wallInputs';
import { EMBER, FIREBALL, PLASMA } from './pulseView';
import { ENGINE_NX, createEngineSim, type ColumnReading, type EngineSim, type EngineSimInputs } from './engineSim';
import { SIM_NX, SIM_NY, STEPS_PER_FRAME, createFluidSim, wallShape, type FluidSim, type SimInputs, type SimWall } from './fluidSim';
import { stepGas, type EngineStep, type PlumeStep } from './gasSim';
import { createPacer } from './pacing';
import { FRAGMENT_SHADER, VERTEX_SHADER } from './plume.frag';
import { VACUUM_FLOOR, type PlumeParams } from './plumeParams';

export interface PlumeTarget {
  /** Device pixels, origin bottom-left as WebGL expects */
  exitX: number;
  exitY: number;
  radiusPx: number;
  /** Vertical offsets (device pixels) of each nozzle exit that gets a plume; one entry for a single-chamber engine */
  offsetsPx: number[];
  /** A nozzle extension standing in the plume, in exit radii from the plume's origin; the plume cannot pass through it */
  wall?: SimWall | null;
  /**
   * Colour the simulated gas over an aerospike's spike by its speed or temperature, as "Show
   * inside" does for the gas in a bell engine. `machMax` is the Mach number at the top of the
   * speed scale, `exitTemp` the bottom of the temperature scale over chamber temperature.
   */
  spikeView?: { mode: 'mach' | 'temp'; machMax: number; exitTemp: number } | null;
}

/** The gas inside the engine, from its own simulation, and where and how to draw it. */
export interface EngineGas {
  inputs: EngineSimInputs;
  /** Device pixel x of the injector face */
  originX: number;
  /** Device pixels per metre */
  scale: number;
  /** What to colour the gas by */
  mode: 'flame' | 'mach' | 'temp';
  /** Temperature at the nozzle exit over chamber temperature: the cold end of the colour scales */
  exitTemp: number;
  /** Mach number at the top of the speed scale */
  machMax: number;
  /**
   * Mach number the plume simulation takes its units from, when the plume should start from
   * the gas this simulation delivers to the nozzle exit. Left out, the plume starts from a formula.
   */
  feedsPlumeAtMach?: number;
  /**
   * Where this simulation's stretch of engine ends, in plume radii from the plume's origin, and
   * the nozzle's radius there. Left out, it ends where the plume begins. With a nozzle extension
   * seated it carries on through the extension to the true exit.
   */
  exit?: { x: number; radius: number };
}

export interface PlumeRenderer {
  /** Pass `sim` to draw the plume from the gas simulation instead of the hand-shaped model. */
  draw(p: PlumeParams, target: PlumeTarget, timeS: number, sim?: SimInputs | null, engine?: EngineGas | null): void;
  resize(widthPx: number, heightPx: number): void;
  /**
   * The share of a full frame's solver steps the last frame took: 1 on a machine that keeps up
   * with a changing plume, less on a slow one or once the gas has settled (pacing.ts).
   */
  readonly pace: number;
  /** Start the gas simulation again from still air. */
  resetSim(): void;
  /** Start the simulation of the gas inside the engine again. */
  resetEngineSim(): void;
  /**
   * The simulated gas where it leaves the engine's grid, as it was a few frames ago (see
   * `EngineSim.readColumns`). Null when there is nothing to read yet, or no such simulation.
   */
  engineColumns(stamp: number, station: number, ask: boolean): ColumnReading | null;
  /** False when this browser cannot run the gas simulation */
  readonly simAvailable: boolean;
  /** False when this browser cannot run the simulation of the gas inside the engine */
  readonly engineSimAvailable: boolean;
  /**
   * A nuclear pulse engine's blast, simulated on its own grid and drawn over the sky. Built the
   * first time it is asked for, so engines that never need it pay nothing. Null where it cannot be
   * built, and while the WebGL context is lost.
   */
  readonly blast: BlastLayer | null;
}

/** Where the blast's grid sits on the canvas, in device pixels, origin bottom-left. */
export interface BlastView {
  /** x of the plate's face at rest, and y of the centreline */
  faceX: number;
  centreY: number;
  /** The plate's radius */
  radiusPx: number;
  /** How far the plate has swung toward the ship */
  swingPx: number;
  inAir: boolean;
  /** 0 to 1: the whole picture's strength, as the engine runs down or the blast ends */
  fade: number;
}

export interface BlastLayer {
  /** Fill the grid for a new charge, sized for this view. Returns the grid used. */
  start(start: BlastStart, units: BlastUnits, view: BlastView): BlastGrid;
  /** Regrid if the view has outgrown the grid, then step toward `until`, at most `maxSteps`. Returns true if it regridded. */
  step(until: number, maxSteps: number, view: BlastView): boolean;
  /** Draw the gas over whatever `draw` left on the canvas. */
  draw(view: BlastView): void;
  plate(stamp: number, ask: boolean): PlateReading | null;
  /**
   * Fill the grid with one pulse of a magnetic pulse engine against its wall (wallInputs.ts). The
   * grid is the pulse's own and is never re-made as the view changes. It is drawn with `faceX` at
   * the end of the ship and `radiusPx` the nozzle's radius.
   */
  startWall(pulse: WallPulse): void;
  /** Every cell's running total of pressure, asked for without waiting: for the wall's push. */
  totals(stamp: number, ask: boolean): TotalsReading | null;
  clear(): void;
  /** The length in plate radii of the grid this view would get with the charge at `standoff` plate radii (see `blastGridFor`). */
  span(view: Pick<BlastView, 'faceX' | 'centreY' | 'radiusPx'>, standoff: number): number;
  readonly time: number;
}

/**
 * The blast grid a view needs: from the plate's face to the canvas's right edge, and from the
 * centreline to its top or bottom, whichever is further, in plate radii (see `blastGrid`, which
 * also keeps room behind the plate and round the charge).
 */
export function blastGridFor(view: Pick<BlastView, 'faceX' | 'centreY' | 'radiusPx'>, widthPx: number, heightPx: number, standoff: number): BlastGrid {
  const per = view.radiusPx > 0 ? 1 / view.radiusPx : 0;
  const reach = (px: number) => (Number.isFinite(px * per) ? Math.max(0, px * per) : 0);
  return blastGrid(reach(widthPx - view.faceX), reach(Math.max(view.centreY, heightPx - view.centreY)), standoff);
}

/** How much longer than the view needs a grid may be before it is made again, smaller. */
const REGRID_SHRINK = 1.5;

/**
 * True when the grid in use no longer suits the view: shorter than it needs, or more than half
 * again as long. Small changes are left alone: every regrid blurs the gas a little and spoils the
 * blast's push for the row of figures.
 */
export function blastRegridNeeded(current: BlastGrid, wanted: BlastGrid): boolean {
  return wanted.span > current.span * (1 + 1e-9) || wanted.span * REGRID_SHRINK < current.span;
}

const UNIFORMS = [
  'uRes', 'uExit', 'uRadius', 'uTime', 'uIntensity', 'uSettle', 'uBloom', 'uSpacing', 'uDiamond',
  'uPhase', 'uTurb', 'uLen', 'uOpacity', 'uSoot', 'uSmoke', 'uStars', 'uCore', 'uMid', 'uEdge',
  'uSkyTop', 'uSkyBottom', 'uUseSim', 'uSim', 'uSimGrid', 'uSimCell', 'uSimGamma', 'uSimAmbT', 'uSimT0', 'uSimAmbP', 'uSimS', 'uAfter', 'uAfterCol', 'uParticles', 'uPlasma', 'uExitCount', 'uExitOffsets', 'uWallOn', 'uWall', 'uWallShape', 'uSimUp', 'uSimLip', 'uSimCurve', 'uSimFade', 'uSimFloor', 'uSimUnit', 'uSpikeView', 'uSpikeScale',
  'uInOn', 'uIn', 'uInRad', 'uInStations', 'uInOrigin', 'uInScale', 'uInLen', 'uInMode', 'uInGamma', 'uInExitT', 'uInMachMax', 'uInRestT', 'uInOpacity',
] as const;

/** Longest stretch of plume the gas simulation covers, in exit radii. */
export const SIM_MAX_LENGTH = 24;

/**
 * How long to make the simulation grid (in exit radii) to cover at least `needed`.
 * The length only comes in steps about 9% apart: every change means carrying the gas over
 * to the new grid, which blurs it slightly, so it should not happen on every frame of a zoom.
 */
export function gridLength(needed: number): number {
  const steps = Math.ceil(8 * Math.log2(Math.max(4, needed) / 4) - 1e-9);
  return Math.min(SIM_MAX_LENGTH, 4 * 2 ** (steps / 8));
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed');
  }
  return shader;
}

/** Returns null when WebGL2 is unavailable or the shader cannot be built. */
export function createPlumeRenderer(canvas: HTMLCanvasElement): PlumeRenderer | null {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
  if (!gl) return null;

  let u: Record<string, WebGLUniformLocation | null> = {};
  let program: WebGLProgram | null = null;
  let sim: FluidSim | null = null;
  let engineSim: EngineSim | null = null;
  // The blast layer is built when first asked for, and again after the context is restored.
  let blastLayer: BlastLayer | null = null;
  let blastTried = false;

  const build = (): boolean => {
    try {
      program = gl.createProgram()!;
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program) ?? 'program link failed');
      }
      // One full-screen triangle at attribute 0, shared by the plume and the simulation.
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      u = {};
      for (const name of UNIFORMS) u[name] = gl.getUniformLocation(program, name);
      sim = createFluidSim(gl);
      engineSim = sim ? createEngineSim(gl) : null;
      blastLayer = null;
      blastTried = false;
      return true;
    } catch (err) {
      console.error('Plume shader failed to build', err);
      return false;
    }
  };
  if (!build()) return null;

  let lost = false;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = !build();
  });

  const buildBlast = (): BlastLayer | null => {
    const solver = createBlastSim(gl);
    if (!solver) return null;
    let shader: WebGLProgram;
    try {
      shader = gl.createProgram()!;
      gl.attachShader(shader, compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
      gl.attachShader(shader, compile(gl, gl.FRAGMENT_SHADER, BLAST_FRAGMENT_SHADER));
      gl.linkProgram(shader);
      if (!gl.getProgramParameter(shader, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(shader) ?? 'program link failed');
    } catch (err) {
      console.error('Blast shader failed to build', err);
      return null;
    }
    return createBlastLayer(gl, canvas, solver, shader, () => lost);
  };

  const pacer = createPacer();
  let pace = 1;
  let lastTimeS: number | null = null;
  let resets = 0;

  return {
    get simAvailable() {
      return sim !== null;
    },
    get pace() {
      return pace;
    },
    get engineSimAvailable() {
      return engineSim !== null;
    },
    get blast() {
      if (lost) return null;
      if (!blastTried) {
        blastTried = true;
        blastLayer = buildBlast();
      }
      return blastLayer;
    },
    resetSim() {
      sim?.reset();
      resets++;
    },
    resetEngineSim() {
      engineSim?.reset();
      resets++;
    },
    engineColumns(stamp, station, ask) {
      return lost ? null : (engineSim?.readColumns(stamp, station, ask) ?? null);
    },
    resize(widthPx, heightPx) {
      if (canvas.width !== widthPx || canvas.height !== heightPx) {
        canvas.width = widthPx;
        canvas.height = heightPx;
      }
    },
    draw(p, target, timeS, simInputs, engine) {
      if (lost) return;
      const useEngine = !!engine && engineSim !== null && engine.scale > 0 && engine.inputs.length > 0;
      const useSim = !!simInputs && sim !== null && target.radiusPx > 0.5;
      let cell = 1;
      let upstream = 0;
      let fadeX = 1.1;
      let fadeY = 0.45;
      if (useSim) {
        // Size the grid to cover the visible plume, whatever the zoom.
        const across = (canvas.width - target.exitX) / target.radiusPx;
        const up = (0.5 * canvas.height + Math.max(...target.offsetsPx.map(Math.abs))) / target.radiusPx;
        // An expansion-deflection nozzle's grid is sized by its bell, so that its ring and plug
        // span the same cells whatever the zoom.
        const length = simInputs!.ed
          ? simInputs!.ed.lengthRadii
          : gridLength(Math.max(across * 1.05, (up * 1.05 * SIM_NX) / SIM_NY));
        // A strip beside the nozzle, upstream of its exit, for exhaust that curls back around the lip.
        upstream = Math.min(2, 0.15 * length);
        cell = (length + upstream) / SIM_NX;
        // Zoomed out far enough, the grid ends on screen. A plume that fills it (as one does in
        // a vacuum) would stop there in a hard straight line, so let it thin out gradually instead.
        const height = SIM_NY * cell;
        fadeX = Math.min(0.3 * length, 1.1 + 1.5 * Math.max(0, across - length));
        fadeY = Math.min(0.3 * height, 0.45 + 1.5 * Math.max(0, up - height));
      }
      // With both simulated they run as one, linked across the nozzle exit; see gasSim.
      const plumeStep: PlumeStep | null = useSim ? { inputs: simInputs!, span: cell * SIM_NX, upstream, wall: target.wall } : null;
      const engineStep: EngineStep | null = useEngine
        ? {
            inputs: engine!.inputs,
            link:
              useSim && engine!.feedsPlumeAtMach !== undefined
                ? {
                    mach: engine!.feedsPlumeAtMach,
                    unitRadius: target.radiusPx / engine!.scale,
                    exitX: engine!.exit?.x ?? 0,
                    exitRadius: engine!.exit?.radius ?? 1,
                  }
                : undefined,
          }
        : null;
      // How many steps this frame: fewer on a machine that cannot keep up, and fewer once
      // nothing the solvers are asked for has changed for a while.
      const steps = pacer.next({
        intervalMs: lastTimeS === null ? 0 : (timeS - lastTimeS) * 1000,
        key: JSON.stringify([plumeStep, engineStep, resets]),
        lit: (simInputs?.fire ?? 0) > 0 || (engine?.inputs.fire ?? 0) > 0,
      });
      lastTimeS = timeS;
      // For measuring in development: `__forceSteps` sets the number, `__steps` reports it.
      const dev = import.meta.env.DEV ? (globalThis as { __steps?: number; __forceSteps?: number }) : null;
      const taken = dev?.__forceSteps ?? steps;
      if (dev) dev.__steps = taken;
      pace = taken / STEPS_PER_FRAME;
      stepGas(sim, engineSim, plumeStep, engineStep, taken);

      gl.useProgram(program);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u.uRes, canvas.width, canvas.height);
      gl.uniform2f(u.uExit, target.exitX, target.exitY);
      gl.uniform1f(u.uRadius, target.radiusPx);
      gl.uniform1i(u.uExitCount, Math.min(2, target.offsetsPx.length));
      gl.uniform1fv(u.uExitOffsets, [target.offsetsPx[0] ?? 0, target.offsetsPx[1] ?? 0]);
      // Keep time small so the noise stays precise on long sessions.
      gl.uniform1f(u.uTime, timeS % 600);
      gl.uniform1f(u.uIntensity, p.intensity);
      gl.uniform1f(u.uSettle, p.settleRadius);
      gl.uniform1f(u.uBloom, p.bloom);
      gl.uniform1f(u.uSpacing, p.diamondSpacing);
      gl.uniform1f(u.uDiamond, p.diamondStrength);
      gl.uniform1f(u.uPhase, p.diamondPhase);
      gl.uniform1f(u.uTurb, p.turbulence);
      gl.uniform1f(u.uLen, Math.max(0.5, p.length));
      gl.uniform1f(u.uOpacity, p.opacity);
      gl.uniform1f(u.uSoot, p.soot);
      gl.uniform1f(u.uSmoke, p.smoke);
      gl.uniform1f(u.uStars, p.stars);
      gl.uniform3fv(u.uCore, p.core);
      gl.uniform3fv(u.uMid, p.mid);
      gl.uniform3fv(u.uEdge, p.edge);
      gl.uniform3fv(u.uSkyTop, p.skyTop);
      gl.uniform3fv(u.uSkyBottom, p.skyBottom);

      const wall = target.wall;
      const hasWall = !!wall && wall.x1 > 0 && wall.x1 > wall.x0;
      gl.uniform1f(u.uWallOn, hasWall ? 1 : 0);
      if (hasWall) {
        gl.uniform4f(u.uWall, wall!.x0, wall!.r0, wall!.x1, wall!.r1);
        const shape = wallShape(wall!);
        gl.uniform2f(u.uWallShape, shape.slope, shape.curve);
      }

      gl.uniform1f(u.uUseSim, useSim ? 1 : 0);
      gl.uniform1i(u.uSim, 0);
      gl.uniform1i(u.uSimS, 1);
      gl.uniform1f(u.uAfter, p.afterburn);
      gl.uniform3fv(u.uAfterCol, p.afterburnColor);
      gl.uniform1f(u.uParticles, p.particles);
      gl.uniform1f(u.uPlasma, p.plasma ? 1 : 0);
      if (useSim) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, sim!.scalarTexture);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, sim!.texture);
        gl.uniform2f(u.uSimGrid, SIM_NX, SIM_NY);
        gl.uniform1f(u.uSimCell, cell);
        gl.uniform1f(u.uSimUp, upstream);
        gl.uniform2f(u.uSimFade, fadeX, fadeY);
        gl.uniform1f(u.uSimLip, simInputs!.divergence);
        gl.uniform1f(u.uSimCurve, simInputs!.wallCurve);
        gl.uniform1f(u.uSimGamma, simInputs!.gamma);
        // The glow is judged against exhaust as it leaves a nozzle. An aerospike's gas enters the
        // grid before the spike has expanded it, so measure it against where the spike takes it.
        const unitDensity = simInputs!.spike?.designDensity ?? 1;
        const unitTemp = simInputs!.spike?.designTemp ?? 1;
        gl.uniform2f(u.uSimUnit, unitDensity, unitTemp);
        gl.uniform1f(u.uSimAmbT, simInputs!.pAmb / simInputs!.rhoAmb / unitTemp);
        gl.uniform1f(u.uSimT0, simInputs!.t0 / unitTemp);
        gl.uniform1f(u.uSimAmbP, simInputs!.pAmb / (unitDensity * unitTemp));
        gl.uniform1f(u.uSimFloor, VACUUM_FLOOR / (unitDensity * unitTemp));
      }
      const spike = useSim ? simInputs!.spike : undefined;
      const spikeView = spike ? target.spikeView : null;
      gl.uniform1i(u.uSpikeView, spikeView ? (spikeView.mode === 'mach' ? 1 : 2) : 0);
      // The stretch of the grid whose gas is coloured: along the spike, or for an
      // expansion-deflection nozzle, whose "spike" is only its plug, the whole length of its bell.
      const viewLength = useSim && simInputs!.ed && target.wall ? target.wall.x1 : (spike?.length ?? 0);
      if (spike && spikeView) gl.uniform3f(u.uSpikeScale, viewLength, spikeView.machMax, spikeView.exitTemp);
      gl.uniform1f(u.uInOn, useEngine ? 1 : 0);
      gl.uniform1i(u.uIn, 2);
      gl.uniform1i(u.uInRad, 3);
      if (useEngine) {
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, engineSim!.radiusTexture);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, engineSim!.texture);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform1f(u.uInStations, ENGINE_NX);
        gl.uniform1f(u.uInOrigin, engine!.originX);
        gl.uniform1f(u.uInScale, engine!.scale);
        gl.uniform1f(u.uInLen, engine!.inputs.length);
        gl.uniform1i(u.uInMode, engine!.mode === 'mach' ? 1 : engine!.mode === 'temp' ? 2 : 0);
        gl.uniform1f(u.uInGamma, engine!.inputs.gamma);
        gl.uniform1f(u.uInExitT, engine!.exitTemp);
        gl.uniform1f(u.uInMachMax, engine!.machMax);
        gl.uniform1f(u.uInRestT, engine!.inputs.restTemp);
        gl.uniform1f(u.uInOpacity, p.opacity);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

/** The blast grid a layer is running on, and what its gas is measured in. */
interface BlastSetupNow { grid: BlastGrid; gamma: number; ambient: { density: number; pressure: number }; tempK: number; wall: boolean }

function createBlastLayer(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement, solver: BlastSim, shader: WebGLProgram, lost: () => boolean): BlastLayer {
  const names = [
    'uGas', 'uOwn', 'uGrid', 'uCell', 'uUp', 'uPlateT', 'uPlateR', 'uGamma', 'uAmb', 'uTempK', 'uInAir',
    'uFace', 'uRadiusPx', 'uStandoffPx', 'uSwingPx', 'uFade', 'uPlasma', 'uFireball', 'uEmber', 'uShutFront', 'uOpaque', 'uEdge',
  ] as const;
  const u: Record<string, WebGLUniformLocation | null> = {};
  for (const name of names) u[name] = gl.getUniformLocation(shader, name);
  let now: BlastSetupNow | null = null;
  const usable = (view: BlastView) => view.radiusPx > 0.5 && Number.isFinite(view.faceX) && Number.isFinite(view.centreY);

  return {
    get time() {
      return solver.time;
    },
    span(view, standoff) {
      return blastGridFor(view, canvas.width, canvas.height, standoff).span;
    },
    start(start, units, view) {
      const grid = blastGridFor(view, canvas.width, canvas.height, start.standoffM / units.lengthM);
      const cells = blastCells(start, units, grid);
      now = { grid, gamma: start.gamma, ambient: cells.ambient, tempK: units.speed ** 2 / AIR_R, wall: false };
      solver.start(cells, {
        gamma: start.gamma,
        span: grid.span,
        upstream: grid.upstream,
        plateThickness: grid.plateThickness,
        plateCells: grid.plateCells,
        maxSpeed: cells.maxSpeed,
      });
      return grid;
    },
    step(until, maxSteps, view) {
      if (!now || lost()) return false;
      let regridded = false;
      if (usable(view) && !now.wall) {
        const wanted = blastGridFor(view, canvas.width, canvas.height, now.grid.standoff);
        if (blastRegridNeeded(now.grid, wanted)) {
          now.grid = wanted;
          solver.regrid(wanted.span, wanted.upstream, wanted.plateThickness, wanted.plateCells);
          regridded = true;
        }
      }
      const steps = Number.isFinite(maxSteps) ? Math.max(0, Math.floor(maxSteps)) : 0;
      if (Number.isFinite(until)) solver.advance(until, steps);
      return regridded;
    },
    draw(view) {
      if (!now || lost() || !usable(view) || !(view.fade > 0)) return;
      const { grid } = now;
      // The solver leaves its own target, viewport, program and textures bound: set every one.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(shader);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, solver.scalarTexture);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, solver.texture);
      gl.uniform1i(u.uGas, 0);
      gl.uniform1i(u.uOwn, 1);
      gl.uniform2f(u.uGrid, SIM_NX, SIM_NY);
      gl.uniform1f(u.uCell, grid.cell);
      gl.uniform1f(u.uUp, grid.upstream);
      gl.uniform1f(u.uPlateT, grid.plateThickness);
      gl.uniform1f(u.uPlateR, grid.plateCells * grid.cell);
      gl.uniform1f(u.uGamma, now.gamma);
      gl.uniform2f(u.uAmb, now.ambient.density, now.ambient.pressure);
      gl.uniform1f(u.uTempK, now.tempK);
      gl.uniform1f(u.uInAir, view.inAir ? 1 : 0);
      gl.uniform1f(u.uShutFront, now.wall ? 1 : 0);
      gl.uniform1f(u.uOpaque, now.wall ? WALL_OPAQUE_DENSITY : OPAQUE_DENSITY);
      gl.uniform2fv(u.uEdge, now.wall ? WALL_EDGE : BLAST_EDGE);
      gl.uniform2f(u.uFace, view.faceX, view.centreY);
      gl.uniform1f(u.uRadiusPx, view.radiusPx);
      gl.uniform1f(u.uStandoffPx, grid.standoff * view.radiusPx);
      gl.uniform1f(u.uSwingPx, Math.max(0, view.swingPx));
      gl.uniform1f(u.uFade, Math.min(1, view.fade));
      gl.uniform3fv(u.uPlasma, PLASMA);
      gl.uniform3fv(u.uFireball, FIREBALL);
      gl.uniform3fv(u.uEmber, EMBER);
      // Premultiplied colour over the sky; the plume's own drawing has blending off, as it is left.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);
    },
    plate(stamp, ask) {
      return lost() ? null : solver.readPlate(stamp, ask);
    },
    startWall(pulse) {
      const g = pulse.grid;
      now = {
        grid: { span: g.span, upstream: g.upstream, cell: g.cell, plateCells: 0, plateThickness: 0, standoff: 0 },
        gamma: pulse.start.gamma, ambient: pulse.cells.ambient, tempK: wallGlowScale(pulse.start.gamma), wall: true,
      };
      solver.start(pulse.cells, pulse.setup);
    },
    totals(stamp, ask) {
      return lost() ? null : solver.readTotals(stamp, ask);
    },
    clear() {
      if (lost()) return;
      solver.clear(now?.ambient ?? { density: 1, pressure: 1 }, now?.gamma ?? 5 / 3);
      now = null;
    },
  };
}
