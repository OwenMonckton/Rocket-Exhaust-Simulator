import { areaRatio, machFromAreaRatio } from '../physics/nozzle';
import { gasFor } from '../physics/engine';
import { EXHAUSTS, divergingWall, edCapRadii, edCapTilt, ringWallRadius } from '../physics/exhausts';
import { isBeamType, type BeamType } from '../physics/electric';
import { isBeam, isMagPulse, isPulse } from '../physics/parts';
import type { EngineConfig } from '../physics/types';

export interface ProfilePoint {
  /** Distance from the injector face, m */
  x: number;
  /** Inner wall radius, m */
  r: number;
}

export interface EngineProfile {
  points: ProfilePoint[];
  chamberEndX: number;
  throatX: number;
  exitX: number;
  length: number;
  maxRadius: number;
  /**
   * Centreline offsets (m) of the chambers that are drawn. A multi-chamber engine shows two,
   * side by side; the rest are hidden behind them.
   */
  offsets: number[];
  /** Half the height of everything drawn, m */
  halfHeight: number;
  /** Space needed ahead of the injector face for a shared turbopump or a stowed nozzle extension, m */
  frontSpace: number;
  /** Present when the nozzle has a deployable extension */
  extension: NozzleExtension | null;
  /**
   * Present for an aerospike. `points` is then just the jet's design outline, from the lip to
   * the spike's base, `throatX` the lip and `exitX` the base.
   */
  spike: SpikeGeometry | null;
  /** Where a dual bell's wall kinks; null for every other exhaust */
  kink: ProfilePoint | null;
  /** The plug in the throat of an expansion-deflection nozzle; null for every other exhaust */
  plug: PlugGeometry | null;
  /**
   * Set for a beam thruster, which has no chamber, throat or nozzle. `points` is then the plain
   * body it is drawn as, and the throat and exit are both its face.
   */
  beam?: BeamType;
  /**
   * Set for a nuclear pulse engine, which has none either. `points` is then the outline it is
   * laid out by, and the throat and exit are both the face of its pusher plate.
   */
  pulse?: PulseLayout;
  /**
   * Set for a magnetic pulse engine. `points` is then the outline it is laid out by, and the
   * throat and exit are both the mouth of its magnetic nozzle.
   */
  magPulse?: MagPulseLayout;
}

/** Where a magnetic pulse engine's parts stand along its length, m from the front of what is drawn. */
export interface MagPulseLayout {
  /** Length and radius of the end of the ship */
  shipLen: number;
  shipRadius: number;
  /** Where on the centre line each pellet goes off */
  focusX: number;
  /** The coils, front to back: where each hoop stands and its radius */
  coils: { x: number; r: number }[];
}

/**
 * The outline a magnetic pulse engine is laid out by: the end of the ship, then hoops of coil
 * that open out aft like a bell, the last as wide as the nozzle. Its proportions are a drawing's,
 * not a design's: no source gives them.
 */
function magPulseProfile(cfg: EngineConfig): EngineProfile {
  const d = cfg.exitDia;
  const r = d / 2;
  const shipLen = 0.35 * d;
  const shipRadius = 0.16 * d;
  const first = shipLen + 0.14 * d;
  const length = shipLen + 0.72 * d;
  const coils = [0, 1, 2, 3].map((i) => {
    const t = i / 3;
    // A bell's curve: opening fast at first, then levelling off.
    return { x: first + t * (length - first), r: r * (0.52 + 0.48 * Math.sqrt(t)) };
  });
  return {
    points: [{ x: 0, r: shipRadius }, { x: shipLen, r: shipRadius }, { x: first, r: coils[0].r }, { x: length, r }],
    chamberEndX: shipLen,
    throatX: length,
    exitX: length,
    length,
    maxRadius: r,
    offsets: [0],
    halfHeight: 1.08 * r,
    frontSpace: 0,
    extension: null,
    spike: null,
    kink: null,
    plug: null,
    magPulse: { shipLen, shipRadius, focusX: first + 0.45 * (length - first), coils },
  };
}

/** Where a pulse engine's parts stand along its length, m from the front of what is drawn. */
export interface PulseLayout {
  /** Length and radius of the end of the ship */
  shipLen: number;
  shipRadius: number;
  /** The front of the pusher plate at rest; its face is the profile's exit */
  plateX: number;
  /** How far behind the plate's face the charges go off, which the view has to hold */
  standoff: number;
}

/**
 * The outline a pulse engine is laid out by: the end of the ship, shock absorbers long enough for
 * their whole travel, and the pusher plate.
 */
function pulseProfile(cfg: EngineConfig): EngineProfile {
  const r = cfg.exitDia / 2;
  const shipLen = 0.5 * cfg.exitDia;
  const shipRadius = 0.3 * cfg.exitDia;
  const plateX = shipLen + cfg.absorberTravelM + 0.25 * cfg.exitDia;
  const length = plateX + cfg.wall;
  return {
    points: [{ x: 0, r: shipRadius }, { x: shipLen, r: shipRadius }, { x: plateX, r }, { x: length, r }],
    chamberEndX: shipLen,
    throatX: length,
    exitX: length,
    length,
    maxRadius: r,
    offsets: [0],
    halfHeight: r,
    frontSpace: 0,
    extension: null,
    spike: null,
    kink: null,
    plug: null,
    pulse: { shipLen, shipRadius, plateX, standoff: cfg.pulseStandoffM },
  };
}

/** A beam thruster's body as a share of its diameter: a gridded thruster's discharge chamber is deep, a Hall thruster is a flat disc. */
const BEAM_BODY: Record<BeamType, number> = { ion: 0.6, hall: 0.35, mpd: 0.8, vasimr: 1.6, fragment: 0.5 };

/** The outline a beam thruster is laid out by: a body as wide as its diameter, with its small neutraliser beside it. */
function beamProfile(cfg: EngineConfig): EngineProfile {
  const beam: BeamType = isBeamType(cfg.energy) ? cfg.energy : 'ion';
  const r = cfg.exitDia / 2;
  // A fission fragment rocket on fuel disks is a long stack on its shaft, not a squat drum.
  const length = (cfg.propellant === 'fission-disks' && beam === 'fragment' ? 1.3 : BEAM_BODY[beam]) * cfg.exitDia;
  return {
    points: [{ x: 0, r }, { x: length, r }],
    chamberEndX: length,
    throatX: length,
    exitX: length,
    length,
    maxRadius: r,
    offsets: [0],
    // Room for the neutraliser that sits beside the body.
    halfHeight: 1.3 * r,
    frontSpace: 0,
    extension: null,
    spike: null,
    kink: null,
    plug: null,
    beam,
  };
}

/**
 * The plug of an expansion-deflection nozzle: a stalk down the middle of the chamber that flares
 * out to a flat-backed rim at the throat. The gas passes through the ring between rim and wall.
 */
export interface PlugGeometry {
  /** x of the plug's flat back, which is the plane of the ring (the profile's `throatX`) */
  baseX: number;
  /** Radius of the rim, m */
  rimR: number;
  /** Where the stalk starts, back in the chamber, and its radius */
  stalkX: number;
  stalkR: number;
  /** Where the stalk begins to flare out to the rim */
  flareX: number;
  /**
   * The cap: past the ring the plug flares on outward beside the wall, throwing the gas onto it,
   * and ends in a flat back at `capX` with radius `capR`.
   */
  capX: number;
  capR: number;
  /** The cap's surface from the rim to its back, a few points along */
  cap: ProfilePoint[];
}

/** Radius of the plug at x: nothing ahead of the stalk or behind the cap's flat back. */
export function plugRadius(plug: PlugGeometry, x: number): number {
  if (x < plug.stalkX || x > plug.capX) return 0;
  if (x <= plug.flareX) return plug.stalkR;
  if (x <= plug.baseX) return plug.stalkR + ((plug.rimR - plug.stalkR) * (x - plug.flareX)) / (plug.baseX - plug.flareX);
  const c = plug.cap;
  const i = Math.min(c.length - 1, Math.max(1, c.findIndex((q) => q.x >= x)));
  return c[i - 1].r + ((c[i].r - c[i - 1].r) * (x - c[i - 1].x)) / Math.max(1e-12, c[i].x - c[i - 1].x);
}

export interface SpikePoint extends ProfilePoint {
  /** Mach number of the flow along the spike surface here */
  mach: number;
}

/**
 * Cross-section through an aerospike: one thrust cell above the axis (mirrored below), tilted
 * in towards the spike it fires along.
 */
export interface SpikeGeometry {
  /** Outer lip of the cell exit, where the jet's free outer edge begins */
  lip: ProfilePoint;
  /** Spike surface from the inner edge of the cell exit to the flat base */
  contour: SpikePoint[];
  /** Where the spike is cut off */
  base: ProfilePoint;
  /** How far a full-length spike would run from the lip before coming to a point, m */
  fullLength: number;
  cell: ThrustCell;
}

export interface ThrustCell {
  /** Centre of the injector face */
  origin: ProfilePoint;
  /** Inward tilt of the cell's axis from the engine axis, radians */
  tilt: number;
  /**
   * Inner wall contour in the cell's own frame, seen from the side: `x` along its axis from the
   * injector face, `r` half the height of the passage. The chamber and throat are round; past
   * the throat the nozzle flattens into a slot, so its height there says nothing about its area.
   */
  points: ProfilePoint[];
  /** Radius of the round throat, m */
  throatR: number;
  chamberEndS: number;
  throatS: number;
  exitS: number;
  /** Area ratio at the cell exit, where the spike takes over */
  exitAreaRatio: number;
}

export interface NozzleExtension {
  /** Where the extension seats: the exit of the fixed nozzle */
  seam: ProfilePoint;
  /** The fixed nozzle's contour, from the injector face to the seam */
  fixedPoints: ProfilePoint[];
  /** The extension's contour in its seated position, from the seam to the exit */
  points: ProfilePoint[];
  /** Axial length of the extension, m */
  length: number;
  /** How far forward of its seated position it currently sits, m (0 when seated) */
  shift: number;
  /** Slope (dr/dx) of the nozzle wall at the seam */
  seamSlope: number;
}

export interface View {
  /** Pixels per metre */
  ppm: number;
  /** Screen x of the injector face */
  originX: number;
  /** Screen y of the engine centreline */
  centreY: number;
}

const DEG = Math.PI / 180;

/** Inner wall contour: cylinder, smooth converging section, then the exhaust's diverging wall. */
export function engineProfile(cfg: EngineConfig): EngineProfile {
  if (isBeam(cfg.energy)) return beamProfile(cfg);
  if (isPulse(cfg.energy)) return pulseProfile(cfg);
  if (isMagPulse(cfg.energy)) return magPulseProfile(cfg);
  if (cfg.exhaust === 'aerospike') return aerospikeProfile(cfg);
  const rc = cfg.chamberDia / 2;
  // The wall's radius at the throat: wider than a plain throat where a plug fills its middle.
  const rt = ringWallRadius(cfg);
  const re = cfg.exitDia / 2;
  const points: ProfilePoint[] = [
    { x: 0, r: rc },
    { x: cfg.chamberLen, r: rc },
  ];

  const convLen = Math.max((rc - rt) / Math.tan(30 * DEG), 0.15 * rt);
  const N_CONV = 14;
  for (let i = 1; i <= N_CONV; i++) {
    const t = i / N_CONV;
    points.push({ x: cfg.chamberLen + convLen * t, r: rt + (rc - rt) * (0.5 + 0.5 * Math.cos(Math.PI * t)) });
  }
  const throatX = cfg.chamberLen + convLen;

  // The diverging wall, if there is one: a bell, a cone or a dual bell.
  const wall = divergingWall(cfg);
  for (const p of wall.points) points.push({ x: throatX + p.x, r: p.r });
  const exitX = throatX + wall.length;
  const kink = wall.kink ? { x: throatX + wall.kink.x, r: wall.kink.r } : null;
  // With no nozzle the engine ends at its throat.
  const lipR = EXHAUSTS[cfg.exhaust].hasNozzle ? re : rt;

  // An expansion-deflection nozzle's plug: its rim fills the middle of the throat, and it flares
  // out to there over a length of about its own width from a thin stalk.
  let plug: PlugGeometry | null = null;
  if (cfg.exhaust === 'expansionDeflection') {
    const rimR = cfg.plugShare * rt;
    const flareX = Math.max(throatX - 1.5 * rimR, 0.5 * throatX);
    const capLen = edCapRadii(cfg) * rt;
    plug = {
      baseX: throatX,
      rimR,
      stalkX: 0.3 * flareX,
      stalkR: 0.3 * rimR,
      flareX,
      capX: throatX + capLen,
      capR: rimR,
      cap: [],
    };
    // The cap's surface, point by point. It flares at its angle, but never so fast that the
    // passage between it and the wall (which is still coming round its throat arc there) is
    // narrower than the throat: where the straight flare would pinch, the cap follows the wall.
    const throatR2 = (cfg.throatDia / 2) ** 2;
    const N_CAP = 12;
    const cap: ProfilePoint[] = [];
    for (let i = 0; i <= N_CAP; i++) {
      const x = throatX + (capLen * i) / N_CAP;
      const j = points.findIndex((q) => q.x >= x);
      const a = points[Math.max(0, j - 1)];
      const b = points[Math.max(0, j)];
      const wallR = j <= 0 ? b.r : a.r + ((b.r - a.r) * (x - a.x)) / Math.max(1e-12, b.x - a.x);
      const straight = rimR + Math.tan(edCapTilt(cfg)) * (x - throatX);
      cap.push({ x, r: Math.min(straight, Math.sqrt(Math.max(rimR * rimR, wallR * wallR - throatR2))) });
    }
    plug.cap = cap;
    plug.capR = cap[N_CAP].r;
  }

  // Chambers of a multi-chamber engine sit just far enough apart for their nozzles to clear.
  const multi = cfg.chambers > 1;
  const pitch = 1.18 * 2 * Math.max(rc, lipR);

  // Deployable extension: split the bell where the fixed nozzle ends. Stowed, the extension
  // sits forward by its own length, wrapped around the engine.
  let extension: NozzleExtension | null = null;
  const fixedR = cfg.extFixedDia / 2;
  if (EXHAUSTS[cfg.exhaust].extension && fixedR > rt && fixedR < re) {
    const i = points.findIndex((p) => p.x > throatX && p.r >= fixedR);
    if (i > 0) {
      const a = points[i - 1];
      const b = points[i];
      const f = (fixedR - a.r) / Math.max(1e-12, b.r - a.r);
      const seam = { x: a.x + (b.x - a.x) * f, r: fixedR };
      const length = exitX - seam.x;
      extension = {
        seam,
        fixedPoints: [...points.slice(0, i), seam],
        points: [seam, ...points.slice(i)],
        length,
        shift: (1 - cfg.extDeploy) * length,
        seamSlope: (b.r - a.r) / Math.max(1e-12, b.x - a.x),
      };
    }
  }
  const stowedOverhang = extension ? Math.max(0, extension.length - extension.seam.x) + 0.1 * re : 0;

  return {
    points,
    extension,
    chamberEndX: cfg.chamberLen,
    throatX,
    exitX,
    length: exitX,
    maxRadius: Math.max(rc, lipR),
    offsets: multi ? [-pitch / 2, pitch / 2] : [0],
    halfHeight: Math.max(rc, lipR) + (multi ? pitch / 2 : 0),
    frontSpace: Math.max(multi ? 0.75 * pitch : 0, stowedOverhang),
    spike: null,
    kink,
    plug,
  };
}

/** Prandtl–Meyer angle: how far supersonic flow has turned to reach a Mach number, radians. */
export function prandtlMeyer(mach: number, g: number): number {
  const k = Math.sqrt((g + 1) / (g - 1));
  const b = Math.sqrt(Math.max(0, mach * mach - 1));
  return k * Math.atan(b / k) - Math.atan(b);
}

/** Largest inward tilt of the thrust cells. The cells do the first part of the expansion themselves. */
const CELL_TILT = 40 * DEG;
const SPIKE_SAMPLES = 40;

/**
 * Aerospike geometry. The spike contour is Angelino's approximation of an ideal plug: each Mach
 * line fanning out from the lip ends on the spike where the flow crossing it has the area its
 * Mach number needs. Thrust cells tilted in by up to `CELL_TILT` deliver gas already partly
 * expanded, and the spike is cut off flat according to `nozzleLenPct`.
 */
function aerospikeProfile(cfg: EngineConfig): EngineProfile {
  const g = gasFor(cfg).gas.gamma;
  // The whole engine's flow leaves across a circle n times one cell's share of the exit area.
  const lipR = (Math.sqrt(cfg.chambers) * cfg.exitDia) / 2;
  const eps = (cfg.exitDia / cfg.throatDia) ** 2;
  const exitMach = machFromAreaRatio(eps, g);
  const nuExit = prandtlMeyer(exitMach, g);
  const tilt = Math.min(CELL_TILT, 0.6 * nuExit);

  // Mach number leaving the cells: the flow still has `tilt` left to turn along the spike.
  let lo = 1;
  let hi = exitMach;
  for (let i = 0; i < 50; i++) {
    const mid = 0.5 * (lo + hi);
    if (prandtlMeyer(mid, g) < nuExit - tilt) lo = mid;
    else hi = mid;
  }
  const cellMach = 0.5 * (lo + hi);
  const cellEps = areaRatio(cellMach, g);

  // Spike surface, measured from the lip.
  const raw: SpikePoint[] = [];
  for (let i = 0; i <= SPIKE_SAMPLES; i++) {
    const t = i / SPIKE_SAMPLES;
    const mach = cellMach + (exitMach - cellMach) * t;
    const mu = Math.asin(1 / mach);
    const alpha = nuExit - prandtlMeyer(mach, g) + mu;
    const share = (areaRatio(mach, g) / eps) * (Math.sin(alpha) / Math.sin(mu));
    const r = lipR * Math.sqrt(Math.max(0, 1 - share));
    raw.push({ x: (lipR - r) / Math.tan(alpha), r, mach });
  }
  raw[raw.length - 1].r = 0;
  const fullLength = raw[raw.length - 1].x;

  // The cells' exit is a thin slot running round the lip, square to the flow. Its height is what
  // the gas needs at the cell's exit Mach number: the first Mach line from the lip, seen at its
  // Mach angle. With the cell tilted in, the slot's inner edge sits a little forward of the lip.
  const firstMu = Math.asin(1 / cellMach);
  const exitH = Math.hypot(raw[0].x, lipR - raw[0].r) * Math.sin(firstMu);
  const inner = { x: -exitH * Math.sin(tilt), r: lipR - exitH * Math.cos(tilt) };

  // Each cell has a round chamber and throat, and a nozzle that flattens into its share of the
  // slot, so seen from the side it can narrow towards the exit while its area still grows.
  const rc = cfg.chamberDia / 2;
  const rt = cfg.throatDia / 2;
  const convLen = Math.max((rc - rt) / Math.tan(30 * DEG), 0.15 * rt);
  const divLen = Math.max(((Math.sqrt(cellEps) - 1) * rt) / Math.tan(15 * DEG), 2 * rt);
  const throatS = cfg.chamberLen + convLen;
  const exitS = throatS + divLen;
  const cellPts: ProfilePoint[] = [
    { x: 0, r: rc },
    { x: cfg.chamberLen, r: rc },
  ];
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    cellPts.push({ x: cfg.chamberLen + convLen * t, r: rt + (rc - rt) * (0.5 + 0.5 * Math.cos(Math.PI * t)) });
  }
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    cellPts.push({ x: throatS + divLen * t, r: rt + (exitH / 2 - rt) * t * t * (3 - 2 * t) });
  }

  // The cell's axis points down the flow, tilted in towards the spike.
  const exitMid = { x: -0.5 * exitH * Math.sin(tilt), r: lipR - 0.5 * exitH * Math.cos(tilt) };
  const injector = { x: exitMid.x - exitS * Math.cos(tilt), r: exitMid.r + exitS * Math.sin(tilt) };
  // The lower corner of the injector face is the furthest-forward part of the engine.
  const shift = -(injector.x - rc * Math.sin(tilt));

  // The spike's surface begins at the slot's inner edge. It runs straight, along the flow, as far
  // as the first Mach line from the lip, then follows Angelino's contour.
  const surface: SpikePoint[] = [{ ...inner, mach: cellMach }, ...raw];
  // Cut the spike off where `nozzleLenPct` says: 60 % keeps a fifth of it, 100 % all of it.
  const keep = 0.2 + (0.8 * (cfg.nozzleLenPct - 60)) / 40;
  const cutX = Math.max(inner.x + 1e-6, keep * fullLength);
  const contour: SpikePoint[] = [surface[0]];
  for (let i = 1; i < surface.length; i++) {
    const a = surface[i - 1];
    const b = surface[i];
    if (b.x >= cutX) {
      const f = Math.min(1, Math.max(0, (cutX - a.x) / Math.max(1e-12, b.x - a.x)));
      contour.push({ x: cutX, r: a.r + (b.r - a.r) * f, mach: a.mach + (b.mach - a.mach) * f });
      break;
    }
    contour.push(b);
  }
  const moved = contour.map((p) => ({ ...p, x: p.x + shift }));
  const base = moved[moved.length - 1];
  const lip = { x: shift, r: lipR };
  const top = injector.r + rc * Math.cos(tilt);
  const spike: SpikeGeometry = {
    lip,
    contour: moved,
    base: { x: base.x, r: base.r },
    fullLength,
    cell: {
      origin: { x: injector.x + shift, r: injector.r },
      tilt,
      points: cellPts,
      throatR: rt,
      chamberEndS: cfg.chamberLen,
      throatS,
      exitS,
      exitAreaRatio: cellEps,
    },
  };
  // A reactor's chamber stands where the cells would, and the picture has to take it in.
  const chamber = cfg.energy === 'reactor' ? spikeChamber(spike) : null;

  return {
    points: [lip, { x: base.x, r: lipR }],
    chamberEndX: lip.x,
    throatX: lip.x,
    exitX: base.x,
    length: base.x,
    maxRadius: lipR,
    offsets: [0],
    halfHeight: chamber ? 1.06 * chamber.radius : Math.max(lipR, top),
    frontSpace: chamber ? Math.max(0, -chamber.x0) + 0.15 * chamber.radius : 0,
    extension: null,
    kink: null,
    plug: null,
    spike,
  };
}

/** How far behind a thrust cell's injector face its head reaches, in chamber radii. */
export const SPIKE_HEAD = 0.18;

/**
 * A nuclear thermal aerospike has no thrust cells. Its reactor sits in one chamber as wide as the
 * top of the spike, and the spike's flat top is the back wall of that chamber. The hot hydrogen
 * leaves by the ring-shaped gap left between the chamber's wall and the spike's shoulder: narrowest
 * just inside (the throat), opening out to the slot at the lip, where the spike takes over.
 */
export interface SpikeChamber {
  /** The chamber's front end, m (ahead of the engine's x = 0) */
  x0: number;
  /** Inner radius of the chamber, m */
  radius: number;
  /** The reactor's fuel, from its cold end to its hot end, m */
  coreX0: number;
  coreX1: number;
  /** The spike's flat top: where it is, and how far out it reaches before the shoulder begins */
  faceX: number;
  faceR: number;
  /** Where the chamber's wall starts to turn in towards the gap, m */
  rampX: number;
  /** The narrowest part of the gap: its edge on the chamber's wall, and its edge on the spike */
  throatOuter: ProfilePoint;
  throatInner: ProfilePoint;
}

export function spikeChamber(spike: SpikeGeometry): SpikeChamber {
  const lip = spike.lip;
  const inner = spike.contour[0];
  const cos = Math.cos(spike.cell.tilt);
  const sin = Math.sin(spike.cell.tilt);
  // The slot at the lip is square to the flow, which heads in towards the spike. The gap runs
  // back from it against the flow, narrowing to the throat.
  const slot = Math.hypot(lip.x - inner.x, lip.r - inner.r);
  const gap = slot / spike.cell.exitAreaRatio;
  const back = 1.5 * slot;
  const mid = { x: 0.5 * (lip.x + inner.x) - back * cos, r: 0.5 * (lip.r + inner.r) + back * sin };
  const throatOuter = { x: mid.x + 0.5 * gap * sin, r: mid.r + 0.5 * gap * cos };
  const throatInner = { x: mid.x - 0.5 * gap * sin, r: mid.r - 0.5 * gap * cos };
  const radius = Math.max(lip.r, throatOuter.r) + 0.04 * lip.r;
  // The shoulder runs at 45 degrees from the edge of the flat top to the throat.
  const faceR = Math.min(throatInner.r, Math.max(0.55 * radius, throatInner.r - 0.12 * lip.r));
  const faceX = throatInner.x - (throatInner.r - faceR);
  const length = 2.4 * radius;
  const x0 = faceX - length;
  return {
    x0,
    radius,
    coreX0: x0 + 0.08 * length,
    coreX1: faceX - 0.22 * length,
    faceX,
    faceR,
    rampX: throatOuter.x - 1.2 * (radius - throatOuter.r) - 0.02 * radius,
    throatOuter,
    throatInner,
  };
}

/**
 * Outer radius (m) of an aerospike's jet at a point along the spike, where the spike's surface
 * is at `spikeR`. The gas flows in a ring around the spike. At the design altitude its outer
 * edge runs straight back from the lip; below it, the air squeezes the jet's flow area down, and
 * the ring fills that same share of the space between the spike and the lip's radius. Behind the
 * base it closes over a pocket of slower gas that travels with it.
 */
export function spikeJetRadius(cfg: EngineConfig, effectiveExitDia: number, spikeR: number): number {
  const lipR = (Math.sqrt(cfg.chambers) * cfg.exitDia) / 2;
  const share = Math.min(1, (effectiveExitDia / cfg.exitDia) ** 2);
  return Math.sqrt(spikeR * spikeR + share * (lipR * lipR - spikeR * spikeR));
}

/**
 * Radius (m) of the spike's surface at a distance x along the engine. Forward of where the
 * surface begins it keeps the radius it begins at; behind the base there is nothing, so 0.
 */
export function spikeSurfaceRadius(spike: SpikeGeometry, x: number): number {
  const c = spike.contour;
  if (x <= c[0].x) return c[0].r;
  for (let i = 1; i < c.length; i++) {
    if (x <= c[i].x) {
      const f = (x - c[i - 1].x) / Math.max(1e-12, c[i].x - c[i - 1].x);
      return c[i - 1].r + (c[i].r - c[i - 1].r) * f;
    }
  }
  return 0;
}

/** Inner wall radius at a distance x along the engine. */
export function radiusAt(profile: EngineProfile, x: number): number {
  const p = profile.points;
  if (x <= p[0].x) return p[0].r;
  for (let i = 1; i < p.length; i++) {
    if (x <= p[i].x) {
      const f = (x - p[i - 1].x) / Math.max(1e-12, p[i].x - p[i - 1].x);
      return p[i - 1].r + (p[i].r - p[i - 1].r) * f;
    }
  }
  return p[p.length - 1].r;
}

/** Fit the engine into the left part of the stage, leaving room for the plume. Zoom below 1 shrinks the engine to show more plume. */
export function viewTransform(profile: EngineProfile, widthPx: number, heightPx: number, zoom = 1): View {
  // The injector head and feed lines sit behind x = 0, so reserve some margin for them, and enough
  // for the numbered marks of the feeds to stand ahead of the engine clear of the thrust wall.
  const margin = Math.max(0.06 * widthPx, 76);
  if (profile.pulse) {
    // A pulse engine has no plume to leave room for, but its charges go off a long way behind it:
    // the ship, the plate and the standoff all have to fit, with the blast's near side on the stage.
    const lead = Math.min(margin, 0.12 * widthPx);
    const ppm = zoom * Math.min(
      (0.86 * widthPx - lead) / (profile.length + profile.pulse.standoff + 0.08 * profile.maxRadius),
      (0.34 * widthPx) / profile.length,
      (0.55 * heightPx) / (2 * profile.halfHeight),
    );
    return { ppm, originX: lead + 0.08 * profile.maxRadius * ppm, centreY: heightPx / 2 };
  }
  if (profile.magPulse) {
    // A magnetic pulse engine's nozzle is most of what there is to see, so it is given more of
    // the stage than an engine with a plume to show, and the jet the rest.
    const lead = Math.min(margin, 0.12 * widthPx);
    // The stage starts at half zoom, to leave a simulated plume room (main.ts): sized for that,
    // and held to what fits however far it is zoomed in.
    const fits = (wide: number, tall: number) => Math.min((wide * widthPx - lead) / profile.length, (tall * heightPx) / (2 * profile.halfHeight));
    const ppm = Math.min(zoom * fits(0.88, 1.24), fits(0.5, 0.8));
    return { ppm, originX: lead + 0.08 * profile.maxRadius * ppm, centreY: heightPx / 2 };
  }
  const fit =
    zoom * Math.min((0.34 * widthPx) / (profile.length + profile.frontSpace), (0.55 * heightPx) / (2 * profile.halfHeight));
  // A long engine with a small nozzle (a solid booster) would leave the plume only a few
  // pixels wide, so keep the nozzle exit a sensible size and let the front of the engine
  // run off the left edge instead.
  const exitRadius = profile.points[profile.points.length - 1].r;
  const minExitPx = heightPx * (0.03 + 0.04 * Math.min(zoom, 1));
  const ppm = Math.max(fit, minExitPx / exitRadius);
  const exitLimit = margin + 0.36 * widthPx;
  const originX = Math.min(
    margin + (0.08 * profile.maxRadius + profile.frontSpace) * ppm,
    exitLimit - profile.length * ppm,
  );
  return { ppm, originX, centreY: heightPx / 2 };
}

/** A solid motor's grain stops this fraction of the way along the case. */
export const GRAIN_END = 0.97;

/**
 * Radius of the bore through a solid motor's grain at a distance x along the case, or Infinity
 * past the end of the grain. The bore is a cone: a narrow point at the head of the motor,
 * opening out toward the nozzle. The flame front is the surface of that cone.
 *
 * `burnt` runs from 0 (a freshly cast grain) to 1 (nothing left). The grain burns back from
 * its surface at the same rate everywhere, so the whole cone widens, reaching the case wall
 * first at the nozzle end and last at the head. Where the result is at least the case radius,
 * the grain there is gone.
 */
export function grainBore(cfg: EngineConfig, x: number, burnt = 0): number {
  const rc = cfg.chamberDia / 2;
  const end = cfg.chamberLen * GRAIN_END;
  if (x >= end) return Infinity;
  const tip = 0.07 * rc;
  // Never narrower at its mouth than the throat, or the bore would choke the flow instead.
  const mouth = Math.min(0.9 * rc, Math.max(0.4 * rc, 0.6 * cfg.throatDia));
  // The last of the grain is cut back to the case wall instead of ending in a square step.
  const chamfer = Math.min(0.3 * rc, 0.15 * end);
  const coneEnd = end - chamfer;
  const burnedBack = Math.min(1, Math.max(0, burnt)) * 0.95 * rc;
  if (x <= coneEnd) return tip + (mouth - tip) * Math.max(0, x / coneEnd) + burnedBack;
  const t = (x - coneEnd) / chamfer;
  return mouth + (rc - mouth) * t * t * (3 - 2 * t) + burnedBack;
}

/** What to say under a solid motor about its grain. */
export function grainLabel(cfg: EngineConfig, burnt: number): string {
  const left = grainLeft(cfg, burnt);
  return left > 0.005 ? `Propellant left: ${Math.round(left * 100)}%` : 'Burnt out. Fire loads a fresh motor.';
}

/** How much of a solid motor's propellant is left, as a fraction of a fresh grain. */
export function grainLeft(cfg: EngineConfig, burnt: number): number {
  const rc = cfg.chamberDia / 2;
  const end = cfg.chamberLen * GRAIN_END;
  const N = 60;
  let left = 0;
  let fresh = 0;
  for (let i = 0; i < N; i++) {
    const x = ((i + 0.5) / N) * end;
    left += Math.max(0, rc * rc - Math.min(rc, grainBore(cfg, x, burnt)) ** 2);
    fresh += rc * rc - Math.min(rc, grainBore(cfg, x, 0)) ** 2;
  }
  return fresh > 0 ? left / fresh : 0;
}