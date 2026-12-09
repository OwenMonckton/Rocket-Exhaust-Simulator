// The blast of one Orion pulse charge behind a round pusher plate, worked out on the GPU by the
// same gas solver as the plume (the core it shares with fluidSim.ts), on a grid of the same size.
//
// What differs is everything round the core. There is no nozzle: the charge's gas starts in the
// grid (see blastInputs.ts) and the plate is a solid disc standing in it. Nothing tops the air up
// or clears it away, since a blast wave is the air moving. The time step follows the fastest gas
// actually in the grid rather than the fastest it could ever be, because a blast's gas starts
// hundreds of times faster than it ends. And each cell keeps a running total of its pressure over
// time, so one reading after the blast says how hard the gas pushed on the plate.
import type { BlastCells } from './blastInputs';
import { GLSL_FLUX, GLSL_STATE, SIM_NX, SIM_NY, VERT } from './fluidSim';

/** The share of the largest step a cell could take that each step does take, as the plume's `CFL`. */
export const BLAST_CFL = 0.45;

export interface BlastSetup {
  gamma: number; span: number; upstream: number; plateThickness: number; plateCells: number; maxSpeed: number;
  /**
   * A shaped wall as well as, or in place of, the plate: for each column, the rows from the
   * centreline out that are open, every row beyond being solid (wallRows in fieldWall.ts). For
   * the magnetic pulse engines' field stood in for by a wall. Left out, there is none, and the
   * solver is the Orion blast's as it always was.
   */
  wall?: Float32Array;
}
/** Running totals of pressure over time, solver units, a value for each row of the grid. */
export interface PlateReading { face: Float32Array; back: Float32Array; stamp: number }
/** The whole grid's second texture as it comes back: four numbers a cell, the running total of pressure the second. */
export interface TotalsReading { raw: Float32Array; stamp: number }
export interface BlastSim {
  readonly texture: WebGLTexture;        // density, momentum (x, r), energy
  readonly scalarTexture: WebGLTexture;  // R: the charge's material; G: running total of pressure x time
  /** Solver-units time since `start`, and steps taken by the last `advance`. */
  readonly time: number;
  readonly lastSteps: number;
  start(cells: BlastCells, setup: BlastSetup): void;
  /** Step until `time` reaches `until` or `maxSteps` have been taken, whichever is first. */
  advance(until: number, maxSteps: number): void;
  /** Carry the gas over to a grid of another extent. The running totals do not survive it. */
  regrid(span: number, upstream: number, plateThickness: number, plateCells: number): void;
  /** As `EngineSim.readColumns`: asks without waiting, returns the latest reading that has come back. */
  readPlate(stamp: number, ask: boolean): PlateReading | null;
  /** The same for every cell's running total, for a shaped wall's push (wallInputs.ts). Built the first time it is asked. */
  readTotals(stamp: number, ask: boolean): TotalsReading | null;
  /** Still ambient gas, time zero. */
  clear(ambient: { density: number; pressure: number }, gamma: number): void;
}

/** The time step for a grid cell and the fastest gas last seen. */
export function blastStep(cell: number, maxSpeed: number): number {
  // A quarter over, as the plume's step has: the gas may have sped up a little since it was seen.
  return (BLAST_CFL * cell) / (1.25 * maxSpeed);
}

/**
 * The slowest the fastest gas is ever taken to be, in debris speeds. A reading of still gas would
 * otherwise give a step so long that the first thing to move would outrun it.
 */
const SLOWEST = 0.02;

/** The side of the blocks the reduction takes the fastest gas over, a cell of the small target each. */
const BLOCK = 8;
const SMALL_NX = Math.ceil(SIM_NX / BLOCK);
const SMALL_NY = Math.ceil(SIM_NY / BLOCK);

// The plate, as whole columns and rows: worked out on the CPU from the same rule blastInputs.ts
// uses, so the shader, the starting cells and the columns read back all agree on every cell.
const GLSL_PLATE = `uniform ivec2 uPlateCols;   // the plate's first column and the one after its last
uniform int uPlateCells;    // rows the plate covers from the centreline out; 0 for no plate

uniform sampler2D uWall;     // a shaped wall: each column's open rows from the centreline (fieldWall.ts)
uniform int uWallOn;        // 1 when there is one

bool solid(ivec2 c) {
  if (uWallOn == 1 && float(c.y) >= texelFetch(uWall, ivec2(c.x, 0), 0).x) return true;
  return c.y < uPlateCells && c.x >= uPlateCols.x && c.x < uPlateCols.y;
}
`;

export const BLAST_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D uPrev;    // gas state at the start of the time step
uniform sampler2D uCur;     // gas state this stage advances
uniform sampler2D uPrevS;   // the charge's material and the running total of pressure, same two roles
uniform sampler2D uCurS;
uniform int uStage;
uniform ivec2 uGrid;
uniform float uDx;
uniform float uDt;
uniform float uGamma;
uniform vec2 uAmb;          // density, pressure

layout(location = 0) out vec4 outU;
layout(location = 1) out vec4 outS;

${GLSL_STATE}
${GLSL_PLATE}
vec4 ambient() {
  return vec4(uAmb.x, 0.0, 0.0, uAmb.y);
}

// The stored cell a neighbour's gas comes from. Across the centreline it is the mirror image;
// beyond every other edge it is the edge cell itself, so gas leaves as freely as it arrives there.
ivec2 home(ivec2 c) {
  if (c.y < 0) c.y = -1 - c.y;
  return clamp(c, ivec2(0), uGrid - 1);
}

// Primitive state of a cell, including the cells just outside the grid.
// Also returns how much of it is the charge's own material (0 = air, 1 = charge).
vec4 cell(ivec2 c, out float frac) {
  bool mirrored = c.y < 0;
  ivec2 h = home(c);
  vec4 w = toPrim(texelFetch(uCur, h, 0));
  frac = clamp(texelFetch(uCurS, h, 0).x / w.x, 0.0, 1.0);
  if (mirrored) w.z = -w.z;
  return w;
}

// The gas mirrored in the plate's face or back (its axial speed turned round), or in its rim
// (its radial speed turned round).
vec4 flipX(vec4 w) {
  return vec4(w.x, -w.y, w.z, w.w);
}

vec4 flipR(vec4 w) {
  return vec4(w.x, w.y, -w.z, w.w);
}

${GLSL_FLUX}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  // The plate's own cells are not simulated: they hold the still gas, and every neighbour reads
  // mirror images in place of them.
  if (solid(c)) {
    outU = toCons(ambient());
    outS = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  float f0, fxm2, fxm1, fxp1, fxp2, fym2, fym1, fyp1, fyp2;
  vec4 w0 = cell(c, f0);
  vec4 xm2 = cell(c + ivec2(-2, 0), fxm2);
  vec4 xm1 = cell(c + ivec2(-1, 0), fxm1);
  vec4 xp1 = cell(c + ivec2(1, 0), fxp1);
  vec4 xp2 = cell(c + ivec2(2, 0), fxp2);
  vec4 ym2 = cell(c + ivec2(0, -2), fym2);
  vec4 ym1 = cell(c + ivec2(0, -1), fym1);
  vec4 yp1 = cell(c + ivec2(0, 1), fyp1);
  vec4 yp2 = cell(c + ivec2(0, 2), fyp2);

  // Where a neighbour is the plate, replace it (and whatever lies beyond) with mirror images, as
  // the plume's walls do. The plate's face and back stand across the axis, its rim along it.
  if (solid(home(c + ivec2(-1, 0)))) { xm1 = flipX(w0); fxm1 = f0; xm2 = flipX(xp1); fxm2 = fxp1; }
  else if (solid(home(c + ivec2(-2, 0)))) { xm2 = flipX(xm1); fxm2 = fxm1; }
  if (solid(home(c + ivec2(1, 0)))) { xp1 = flipX(w0); fxp1 = f0; xp2 = flipX(xm1); fxp2 = fxm1; }
  else if (solid(home(c + ivec2(2, 0)))) { xp2 = flipX(xp1); fxp2 = fxp1; }
  if (solid(home(c + ivec2(0, -1)))) { ym1 = flipR(w0); fym1 = f0; ym2 = flipR(yp1); fym2 = fyp1; }
  else if (solid(home(c + ivec2(0, -2)))) { ym2 = flipR(ym1); fym2 = fym1; }
  if (solid(home(c + ivec2(0, 1)))) { yp1 = flipR(w0); fyp1 = f0; yp2 = flipR(ym1); fyp2 = fym1; }
  else if (solid(home(c + ivec2(0, 2)))) { yp2 = flipR(yp1); fyp2 = fyp1; }

  float sxL, sxR, syB, syT;
  vec4 fxL = faceFlux(xm2, xm1, w0, xp1, fxm2, fxm1, f0, fxp1, sxL);
  vec4 fxR = faceFlux(xm1, w0, xp1, xp2, fxm1, f0, fxp1, fxp2, sxR);
  // Radial direction: swap the velocity components, reuse the same flux, swap back.
  vec4 fyB = faceFlux(ym2.xzyw, ym1.xzyw, w0.xzyw, yp1.xzyw, fym2, fym1, f0, fyp1, syB).xzyw;
  vec4 fyT = faceFlux(ym1.xzyw, w0.xzyw, yp1.xzyw, yp2.xzyw, fym1, f0, fyp1, fyp2, syT).xzyw;

  // Each cell is a ring around the centreline. Its outer face is larger than its
  // inner one, and the pressure on its sloping sides pushes it outward.
  float rB = float(c.y) * uDx;
  float rT = rB + uDx;
  float rC = rB + 0.5 * uDx;
  float k1 = uDt / uDx;
  float k2 = uDt / (rC * uDx);

  vec4 U1 = toCons(w0) - k1 * (fxR - fxL) - k2 * (rT * fyT - rB * fyB) + vec4(0.0, 0.0, uDt * w0.w / rC, 0.0);
  float S1 = w0.x * f0 - k1 * (sxR - sxL) - k2 * (rT * syT - rB * syB);
  if (uStage == 1) {
    U1 = 0.5 * texelFetch(uPrev, c, 0) + 0.5 * U1;
    S1 = 0.5 * texelFetch(uPrevS, c, 0).x + 0.5 * S1;
  }

  vec4 w = toPrim(U1);
  S1 = clamp(S1, 0.0, w.x);
  // Stored as it will be read, floors and all, as the plume's cells are.
  U1 = toCons(w);

  bool bad = any(isnan(U1)) || any(isinf(U1)) || isnan(S1);
  if (bad) {
    U1 = toCons(ambient());
    S1 = 0.0;
  }
  // The running total of pressure over time: carried through the first stage, added to on the
  // second, so once a step.
  float total = texelFetch(uPrevS, c, 0).y;
  if (uStage == 1) total += uDt * toPrim(U1).w;
  // With a shaped wall, a cell that had to be put back is marked for good by a total no
  // pressure could give, so a run can be checked for them afterwards.
  if (uWallOn == 1 && bad) total = -1.0e30;
  outU = U1;
  outS = vec4(S1, total, 0.0, 1.0);
}
`;

// The fastest gas in a block of cells: |u| + c of the gas itself on the first pass, the largest of
// an earlier pass's answers on the second. The plate's cells hold still gas and are left out.
const REDUCE = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D uSrc;
uniform ivec2 uSrcSize;
uniform ivec2 uBlock;
uniform int uFirst;         // 1 when reading the gas itself
uniform float uGamma;

layout(location = 0) out vec4 outFast;

${GLSL_STATE}
${GLSL_PLATE}
// Loops have fixed bounds, the blocks being smaller, so any compiler can take them.
const int MAX_BLOCK = 64;

void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * uBlock;
  float fastest = 0.0;
  for (int j = 0; j < MAX_BLOCK; j++) {
    if (j >= uBlock.y) break;
    for (int i = 0; i < MAX_BLOCK; i++) {
      if (i >= uBlock.x) break;
      ivec2 c = base + ivec2(i, j);
      if (c.x >= uSrcSize.x || c.y >= uSrcSize.y) continue;
      float s;
      if (uFirst == 1) {
        if (solid(c)) continue;
        vec4 w = toPrim(texelFetch(uSrc, c, 0));
        s = length(w.yz) + sqrt(uGamma * w.w / w.x);
      } else {
        s = texelFetch(uSrc, c, 0).x;
      }
      if (!isnan(s) && !isinf(s)) fastest = max(fastest, s);
    }
  }
  outFast = vec4(fastest, 0.0, 0.0, 1.0);
}
`;

// Carries the gas over to a grid of another extent, as the plume's RESAMPLE does. The running
// totals were for cells that have moved, so they start again from nothing, and cells the plate
// now covers hold the still gas, as the plate's cells always do.
const BLAST_RESAMPLE = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D uSrcU;
uniform sampler2D uSrcS;
uniform ivec2 uGrid;
uniform float uDxOld;
uniform float uUpOld;
uniform float uDxNew;
uniform float uUpNew;
uniform vec4 uAmbU;         // the still gas, conserved

layout(location = 0) out vec4 outU;
layout(location = 1) out vec4 outS;

${GLSL_PLATE}
ivec2 clampCell(ivec2 c) {
  return clamp(c, ivec2(0), uGrid - 1);
}

void main() {
  if (solid(ivec2(gl_FragCoord.xy))) {
    outU = uAmbU;
    outS = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 c = gl_FragCoord.xy;   // cell centre on the new grid (already offset by half a cell)
  vec2 p = vec2(c.x * uDxNew - uUpNew, c.y * uDxNew);
  // The same point on the old grid, in cells. Beyond the old grid the edge cells carry on.
  vec2 f = vec2((p.x + uUpOld) / uDxOld, p.y / uDxOld) - 0.5;
  ivec2 i = ivec2(floor(f));
  vec2 t = f - vec2(i);
  ivec2 a = clampCell(i);
  ivec2 b = clampCell(i + ivec2(1, 0));
  ivec2 d = clampCell(i + ivec2(0, 1));
  ivec2 e = clampCell(i + ivec2(1, 1));
  outU = mix(mix(texelFetch(uSrcU, a, 0), texelFetch(uSrcU, b, 0), t.x),
             mix(texelFetch(uSrcU, d, 0), texelFetch(uSrcU, e, 0), t.x), t.y);
  float s = mix(mix(texelFetch(uSrcS, a, 0).x, texelFetch(uSrcS, b, 0).x, t.x),
                mix(texelFetch(uSrcS, d, 0).x, texelFetch(uSrcS, e, 0).x, t.x), t.y);
  outS = vec4(s, 0.0, 0.0, 1.0);
}
`;

/** The grid's extent, and the plate's cells on it. */
interface Layout { cell: number; upstream: number; plateCells: number; plateFrom: number; plateTo: number; face: number; back: number }

function layout(span: number, upstream: number, plateThickness: number, plateCells: number): Layout {
  const cell = span / SIM_NX;
  const x = (i: number) => (i + 0.5) * cell - upstream;
  let plateFrom = SIM_NX, plateTo = SIM_NX, face = SIM_NX - 1, back = 0;
  for (let i = SIM_NX - 1; i >= 0; i--) if (x(i) > 0) face = i;
  for (let i = 0; i < SIM_NX; i++) {
    if (x(i) < -plateThickness) back = i;
    if (x(i) >= -plateThickness && x(i) < 0) {
      if (plateFrom === SIM_NX) plateFrom = i;
      plateTo = i + 1;
    }
  }
  return { cell, upstream, plateCells: Math.max(0, Math.min(SIM_NY, plateCells)), plateFrom, plateTo, face, back };
}

/** Expects a full-screen triangle at vertex attribute 0, as `createFluidSim` does. Null without float render targets. */
export function createBlastSim(gl: WebGL2RenderingContext): BlastSim | null {
  if (!gl.getExtension('EXT_color_buffer_float')) return null;
  // Smooth sampling when the blast is drawn; without it the picture just looks blockier.
  const smooth = gl.getExtension('OES_texture_float_linear') !== null;

  const compile = (type: number, source: string): WebGLShader => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed');
    return shader;
  };
  const link = (fragment: string): WebGLProgram => {
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'program link failed');
    return p;
  };
  let program: WebGLProgram, reducer: WebGLProgram, resampler: WebGLProgram;
  try {
    program = link(BLAST_FRAG);
    reducer = link(REDUCE);
    resampler = link(BLAST_RESAMPLE);
  } catch (err) {
    console.error('Blast simulation shader failed to build', err);
    return null;
  }
  const where = (from: WebGLProgram) => (name: string) => gl.getUniformLocation(from, name);
  const u = where(program);
  const loc = {
    prev: u('uPrev'), cur: u('uCur'), prevS: u('uPrevS'), curS: u('uCurS'), stage: u('uStage'), grid: u('uGrid'),
    dx: u('uDx'), dt: u('uDt'), gamma: u('uGamma'), amb: u('uAmb'), plateCols: u('uPlateCols'), plateCells: u('uPlateCells'), wall: u('uWall'), wallOn: u('uWallOn'),
  };
  const q = where(reducer);
  const qloc = {
    src: q('uSrc'), srcSize: q('uSrcSize'), block: q('uBlock'), first: q('uFirst'), gamma: q('uGamma'),
    plateCols: q('uPlateCols'), plateCells: q('uPlateCells'), wall: q('uWall'), wallOn: q('uWallOn'),
  };
  const r = where(resampler);
  const rloc = {
    srcU: r('uSrcU'), srcS: r('uSrcS'), grid: r('uGrid'), dxOld: r('uDxOld'), upOld: r('uUpOld'),
    dxNew: r('uDxNew'), upNew: r('uUpNew'), ambU: r('uAmbU'), plateCols: r('uPlateCols'), plateCells: r('uPlateCells'), wall: r('uWall'), wallOn: r('uWallOn'),
  };

  const makeTexture = (format: number, width: number, height: number, filter: number) => {
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  };
  let complete = true;
  const target = (textures: WebGLTexture[]) => {
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    textures.forEach((t, n) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + n, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(textures.map((_, n) => gl.COLOR_ATTACHMENT0 + n));
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) complete = false;
    return fbo;
  };
  // Three states: start of step, after stage one, end of step.
  const filter = smooth ? gl.LINEAR : gl.NEAREST;
  const targets = [0, 1, 2].map(() => {
    const state = makeTexture(gl.RGBA32F, SIM_NX, SIM_NY, filter);
    const scalar = makeTexture(gl.RG32F, SIM_NX, SIM_NY, filter);
    return { state, scalar, fbo: target([state, scalar]) };
  });
  const blocks = makeTexture(gl.R32F, SMALL_NX, SMALL_NY, gl.NEAREST);
  const blocksFbo = target([blocks]);
  const fastestTexture = makeTexture(gl.R32F, 1, 1, gl.NEAREST);
  const fastestFbo = target([fastestTexture]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!complete) return null;

  // Readings come back through buffers on the graphics card, picked up once a marker placed after
  // them says the card has got that far, as the engine's grid reads its columns.
  const makeBuffer = (bytes: number) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return buffer;
  };
  const COLUMN_BYTES = SIM_NY * 16;
  const plateBuffer = makeBuffer(2 * COLUMN_BYTES);
  const plateRaw = new Float32Array(2 * SIM_NY * 4);
  const reading: PlateReading = { face: new Float32Array(SIM_NY), back: new Float32Array(SIM_NY), stamp: 0 };
  let readingReady = false;
  let platePending: { sync: WebGLSync; stamp: number; blast: number } | null = null;
  let totalsBuffer: WebGLBuffer | null = null;
  const totals: TotalsReading = { raw: new Float32Array(0), stamp: 0 };
  let totalsReady = false;
  let totalsPending: { sync: WebGLSync; stamp: number; blast: number } | null = null;
  const speedBuffer = makeBuffer(16);
  const speedRaw = new Float32Array(4);
  let speedPending: { sync: WebGLSync; blast: number } | null = null;
  // Counts the blasts and regrids, so a reading asked for before one is never taken for after it.
  let blast = 0;

  let started = false;
  let current = 0;
  let time = 0;
  let lastSteps = 0;
  let gamma = 5 / 3;
  let ambient = { density: 1, pressure: 1 };
  let grid = layout(SIM_NX, 0, 0, 0);
  let fastest = 1;
  const wallTexture = makeTexture(gl.R32F, SIM_NX, 1, gl.NEAREST);
  let wallOn = false;

  const bind = (unit: number, texture: WebGLTexture | null) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  };
  const done = () => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const unit of [3, 2, 1, 0]) bind(unit, null);
    sim.texture = targets[current].state;
    sim.scalarTexture = targets[current].scalar;
  };
  const forget = () => {
    blast++;
    readingReady = false;
    totalsReady = false;
  };
  const ambientState = () => [ambient.density, 0, 0, ambient.pressure / (gamma - 1)];
  const upload = (state: Float32Array, scalar: Float32Array) => {
    const both = new Float32Array(SIM_NX * SIM_NY * 2);
    for (let n = 0; n < SIM_NX * SIM_NY; n++) both[n * 2] = scalar[n];
    bind(0, targets[current].state);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIM_NX, SIM_NY, gl.RGBA, gl.FLOAT, state);
    bind(0, targets[current].scalar);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIM_NX, SIM_NY, gl.RG, gl.FLOAT, both);
    started = true;
    time = 0;
    lastSteps = 0;
    forget();
    done();
  };
  const plateUniforms = (cols: WebGLUniformLocation | null, cells: WebGLUniformLocation | null) => {
    gl.uniform2i(cols, grid.plateFrom, grid.plateTo);
    gl.uniform1i(cells, grid.plateCells);
  };
  const wallUniforms = (wall: WebGLUniformLocation | null, on: WebGLUniformLocation | null) => {
    gl.uniform1i(on, wallOn ? 1 : 0);
    gl.uniform1i(wall, 5);
    bind(5, wallTexture);
  };

  // The fastest gas in the grid, into the one-cell target, then asked for without waiting.
  const askFastest = () => {
    gl.useProgram(reducer);
    gl.uniform1i(qloc.src, 0);
    gl.uniform1f(qloc.gamma, gamma);
    plateUniforms(qloc.plateCols, qloc.plateCells);
    wallUniforms(qloc.wall, qloc.wallOn);
    const pass = (src: WebGLTexture, width: number, height: number, block: number[], first: number, fbo: WebGLFramebuffer, outW: number, outH: number) => {
      bind(0, src);
      gl.uniform2i(qloc.srcSize, width, height);
      gl.uniform2i(qloc.block, block[0], block[1]);
      gl.uniform1i(qloc.first, first);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, outW, outH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    pass(targets[current].state, SIM_NX, SIM_NY, [BLOCK, BLOCK], 1, blocksFbo, SMALL_NX, SMALL_NY);
    pass(blocks, SMALL_NX, SMALL_NY, [SMALL_NX, SMALL_NY], 0, fastestFbo, 1, 1);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, speedBuffer);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) speedPending = { sync, blast };
    gl.flush();
  };
  const pickUpFastest = () => {
    if (!speedPending) return;
    const status = gl.clientWaitSync(speedPending.sync, 0, 0);
    if (status === gl.TIMEOUT_EXPIRED) return;
    gl.deleteSync(speedPending.sync);
    if (status !== gl.WAIT_FAILED && speedPending.blast === blast) {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, speedBuffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, speedRaw);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      if (Number.isFinite(speedRaw[0])) fastest = Math.max(SLOWEST, speedRaw[0]);
    }
    speedPending = null;
  };

  const sim = {
    texture: targets[0].state,
    scalarTexture: targets[0].scalar,
    get time() {
      return time;
    },
    get lastSteps() {
      return lastSteps;
    },
    start(cells: BlastCells, setup: BlastSetup) {
      gamma = setup.gamma;
      ambient = { ...cells.ambient };
      grid = layout(setup.span, setup.upstream, setup.plateThickness, setup.plateCells);
      fastest = Math.max(SLOWEST, setup.maxSpeed);
      wallOn = !!setup.wall;
      if (setup.wall) {
        bind(5, wallTexture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIM_NX, 1, gl.RED, gl.FLOAT, setup.wall);
      }
      upload(cells.state, cells.scalar);
    },
    clear(still: { density: number; pressure: number }, g: number) {
      wallOn = false;
      gamma = g;
      ambient = { ...still };
      const state = new Float32Array(SIM_NX * SIM_NY * 4);
      const one = ambientState();
      for (let n = 0; n < SIM_NX * SIM_NY; n++) state.set(one, n * 4);
      fastest = Math.max(SLOWEST, Math.sqrt((g * still.pressure) / still.density));
      upload(state, new Float32Array(SIM_NX * SIM_NY));
    },
    advance(until: number, maxSteps: number) {
      lastSteps = 0;
      if (!started) return;
      pickUpFastest();
      // One step for the whole call, from the fastest gas known as it starts.
      const dt = blastStep(grid.cell, fastest);
      if (!(dt > 0) || time + dt > until || maxSteps < 1) return;
      gl.useProgram(program);
      gl.uniform2i(loc.grid, SIM_NX, SIM_NY);
      gl.uniform1f(loc.dx, grid.cell);
      gl.uniform1f(loc.dt, dt);
      gl.uniform1f(loc.gamma, gamma);
      gl.uniform2f(loc.amb, ambient.density, ambient.pressure);
      plateUniforms(loc.plateCols, loc.plateCells);
      wallUniforms(loc.wall, loc.wallOn);
      gl.uniform1i(loc.prev, 0);
      gl.uniform1i(loc.cur, 1);
      gl.uniform1i(loc.prevS, 2);
      gl.uniform1i(loc.curS, 3);
      gl.viewport(0, 0, SIM_NX, SIM_NY);
      while (lastSteps < maxSteps && time + dt <= until) {
        const a = targets[current];
        const b = targets[(current + 1) % 3];
        const c = targets[(current + 2) % 3];
        bind(0, a.state);
        bind(2, a.scalar);
        // Stage one: a -> b
        bind(1, a.state);
        bind(3, a.scalar);
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
        gl.uniform1i(loc.stage, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        // Stage two: (a, b) -> c
        bind(1, b.state);
        bind(3, b.scalar);
        gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo);
        gl.uniform1i(loc.stage, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        current = (current + 2) % 3;
        time += dt;
        lastSteps++;
      }
      for (const unit of [3, 2, 1]) bind(unit, null);
      if (!speedPending) askFastest();
      done();
    },
    regrid(span: number, upstream: number, plateThickness: number, plateCells: number) {
      const old = grid;
      grid = layout(span, upstream, plateThickness, plateCells);
      if (!started) return;
      const from = targets[current];
      const to = targets[(current + 1) % 3];
      gl.useProgram(resampler);
      gl.viewport(0, 0, SIM_NX, SIM_NY);
      bind(0, from.state);
      bind(1, from.scalar);
      gl.uniform1i(rloc.srcU, 0);
      gl.uniform1i(rloc.srcS, 1);
      gl.uniform2i(rloc.grid, SIM_NX, SIM_NY);
      gl.uniform1f(rloc.dxOld, old.cell);
      gl.uniform1f(rloc.upOld, old.upstream);
      gl.uniform1f(rloc.dxNew, grid.cell);
      gl.uniform1f(rloc.upNew, grid.upstream);
      gl.uniform4fv(rloc.ambU, ambientState());
      plateUniforms(rloc.plateCols, rloc.plateCells);
      wallUniforms(rloc.wall, rloc.wallOn);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      current = (current + 1) % 3;
      // The running totals are gone, and so is any reading of them still on its way. The fastest
      // gas is the same gas wherever the cells fall, so its reading stands.
      forget();
      if (speedPending) speedPending.blast = blast;
      done();
    },
    readPlate(stamp: number, ask: boolean) {
      if (platePending) {
        const status = gl.clientWaitSync(platePending.sync, 0, 0);
        if (status === gl.TIMEOUT_EXPIRED) return readingReady ? reading : null;
        gl.deleteSync(platePending.sync);
        if (status !== gl.WAIT_FAILED && platePending.blast === blast) {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, plateBuffer);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, plateRaw);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          // Each cell came back as four numbers; the running total is the second.
          for (let j = 0; j < SIM_NY; j++) {
            reading.face[j] = plateRaw[j * 4 + 1];
            reading.back[j] = plateRaw[(SIM_NY + j) * 4 + 1];
          }
          reading.stamp = platePending.stamp;
          readingReady = true;
        }
        platePending = null;
      }
      if (ask && started) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, targets[current].fbo);
        gl.readBuffer(gl.COLOR_ATTACHMENT1);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, plateBuffer);
        gl.readPixels(grid.face, 0, 1, SIM_NY, gl.RGBA, gl.FLOAT, 0);
        gl.readPixels(grid.back, 0, 1, SIM_NY, gl.RGBA, gl.FLOAT, COLUMN_BYTES);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) platePending = { sync, stamp, blast };
        gl.flush();
      }
      return readingReady ? reading : null;
    },
    readTotals(stamp: number, ask: boolean) {
      if (totalsPending) {
        const status = gl.clientWaitSync(totalsPending.sync, 0, 0);
        if (status === gl.TIMEOUT_EXPIRED) return totalsReady ? totals : null;
        gl.deleteSync(totalsPending.sync);
        if (status !== gl.WAIT_FAILED && totalsPending.blast === blast) {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, totalsBuffer);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, totals.raw);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          totals.stamp = totalsPending.stamp;
          totalsReady = true;
        }
        totalsPending = null;
      }
      if (ask && started) {
        if (!totalsBuffer) {
          totalsBuffer = makeBuffer(SIM_NX * SIM_NY * 16);
          totals.raw = new Float32Array(SIM_NX * SIM_NY * 4);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, targets[current].fbo);
        gl.readBuffer(gl.COLOR_ATTACHMENT1);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, totalsBuffer);
        gl.readPixels(0, 0, SIM_NX, SIM_NY, gl.RGBA, gl.FLOAT, 0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) totalsPending = { sync, stamp, blast };
        gl.flush();
      }
      return totalsReady ? totals : null;
    },
  };
  return sim;
}
