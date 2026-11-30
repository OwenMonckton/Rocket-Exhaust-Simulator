// What stands in the chamber of a heated-gas electric engine, for the cutaway: a resistojet's
// heater coil, and an arcjet's rod and arc. Shapes only, in metres; engineView.ts draws them.
import type { EngineConfig } from '../physics/types';
import { rand } from './drawUtil';
import { radiusAt, type EngineProfile, type ProfilePoint } from './geometry';

/**
 * A heater coil seen from the side: a wire winding back and forth across the centreline, down the
 * middle of the chamber. `r` is signed: above the centreline or below it.
 */
export function heaterCoil(chamberLen: number, rc: number): ProfilePoint[] {
  const x0 = 0.15 * chamberLen;
  const x1 = 0.85 * chamberLen;
  // About one turn for every half-radius of length, so a stubby chamber and a long one both read as a coil.
  const turns = Math.min(12, Math.max(4, Math.round((x1 - x0) / (0.5 * rc))));
  const steps = turns * 16;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return { x: x0 + (x1 - x0) * t, r: 0.62 * rc * Math.sin(2 * Math.PI * turns * t) };
  });
}

export interface ArcShape {
  /** Radius of the rod (the cathode) that runs down the centreline from the injector face */
  rodR: number;
  /** Where the rod ends, just short of the throat */
  tipX: number;
  /** Where the arc lands on the wall (the anode): just past the throat */
  attach: ProfilePoint;
}

/**
 * An arcjet strikes its arc from the tip of a rod, through the throat, to the nozzle wall just
 * beyond it; the gas is heated as it is squeezed through the throat alongside the arc. Where a
 * plug stands in the throat there is no way through, and the arc lands at the throat itself.
 */
export function arcShape(profile: EngineProfile, cfg: EngineConfig): ArcShape {
  const rt = cfg.throatDia / 2;
  const tipX = Math.max(0.55 * cfg.chamberLen, profile.throatX - Math.max(1.5 * rt, 0.25 * (profile.throatX - profile.chamberEndX)));
  const reach = Math.min(1.5 * rt, 0.4 * (profile.exitX - profile.throatX));
  const x = profile.plug ? profile.throatX : profile.throatX + reach;
  return {
    rodR: Math.min(0.16 * cfg.chamberDia / 2, 0.5 * radiusAt(profile, tipX)),
    tipX,
    attach: { x, r: radiusAt(profile, x) },
  };
}

/** The arc at a moment: a jagged line from the rod's tip to the wall, redrawn thirty times a second. */
export function arcPath(profile: EngineProfile, shape: ArcShape, timeS: number): ProfilePoint[] {
  const N = 9;
  const seed = Math.floor(timeS * 30) * 31;
  return Array.from({ length: N + 1 }, (_, i) => {
    if (i === 0) return { x: shape.tipX, r: 0 };
    if (i === N) return shape.attach;
    const t = i / N;
    const x = shape.tipX + (shape.attach.x - shape.tipX) * t;
    const room = radiusAt(profile, x);
    // Along the centreline to the throat, then out to the wall; jagged all the way.
    const r = shape.attach.r * t * t * t + (rand(seed + i) - 0.5) * 0.7 * room;
    return { x, r: Math.max(-0.9 * room, Math.min(0.9 * room, r)) };
  });
}
