// The picture of a magnetic pulse engine: the end of the ship, the hoops of coil that make its
// magnetic nozzle, and each pellet going off among them. Drawn on the 2D canvas; the gas
// simulation has no part in it. Its proportions are a drawing's: no source gives them.
//
// A pulse is over in millionths of a second, so it is slowed to be seen, and a caption says by how
// much. Above two pulses a second they would blur into one, so one is shown at a time, and the
// caption says how many stand behind it.
import { destroys } from '../physics/limits';
import type { EngineConfig, Failure, RGB, SimResult } from '../physics/types';
import { css, drawFailure, drawScaleBar, lerp3 } from './drawUtil';
import type { EngineAnim } from './engineView';
import { engineProfile, type View } from './geometry';

/** Seconds on screen the plasma takes to swell from the pellet to where the field stops it. */
export const SWELL_S = 0.18;
/** Seconds the flash lasts on screen. */
const FLASH_S = 0.1;
/** Seconds on screen the stopped plasma takes to stream away aft. */
const JET_S = 0.45;
/** Seconds on screen a pellet takes to travel from the ship to where it goes off. */
const PELLET_S = 0.3;
/** The shortest time on screen between one pulse shown and the next. */
const SHOWN_MIN_S = 0.5;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Seconds on screen between the pulses that are shown: the engine's own, or half a second where it is faster than that. */
export function shownPeriod(periodS: number): number {
  return Math.max(periodS, SHOWN_MIN_S);
}

/** How many real pulses each one shown stands for. */
export function pulsesSkipped(periodS: number): number {
  return Math.max(1, Math.round(shownPeriod(periodS) / periodS));
}

/**
 * Where one cycle has got to, `t` seconds on screen after a pellet went off, with `periodS` on
 * screen between them. Each from 0 to 1: `flash` how bright the flash still is, `swell` how far
 * the plasma has grown toward where the field stops it, `jet` how far the stopped plasma has
 * streamed away aft, and `pellet` how far the next pellet has travelled to its place.
 */
export function magPhase(t: number, periodS: number): { pellet: number; flash: number; swell: number; jet: number } {
  const tau = ((t % periodS) + periodS) % periodS;
  const out = Math.min(PELLET_S, 0.5 * periodS);
  return {
    pellet: tau > periodS - out ? clamp01((tau - (periodS - out)) / out) : 0,
    flash: clamp01(1 - tau / FLASH_S),
    swell: clamp01(tau / SWELL_S),
    jet: clamp01((tau - SWELL_S) / Math.min(JET_S, Math.max(0.05, periodS - SWELL_S))),
  };
}

/** The one moment drawn for anyone who has asked for less motion: the plasma stopped by the field, half of it away. */
export function stillPhase(): { pellet: number; flash: number; swell: number; jet: number } {
  return { pellet: 0, flash: 0, swell: 1, jet: 0.5 };
}

/** The radius of the ball of plasma, which slows as it nears `stop`, where the field holds it. */
export function plasmaRadius(swell: number, stop: number): number {
  const s = clamp01(swell);
  return stop * (1 - (1 - s) ** 2);
}

/** How far the field is pushed outward, 0 to 1: most as the plasma is stopped, easing as it leaves. */
export function fieldBulge(swell: number, jet: number): number {
  return clamp01(swell) * (1 - clamp01(jet));
}

/** How many times the blast is slowed to be seen: the plasma really crosses the nozzle's radius at the jet's speed. */
export function magSlowdown(cfg: EngineConfig, result: SimResult): number {
  const speed = result.magPulse?.jetSpeed ?? 0;
  return speed > 0 ? SWELL_S / (cfg.exitDia / 2 / speed) : 0;
}

/** The line under the picture: how far the blast is slowed, and how many pulses each one shown stands for. */
export function magCaption(cfg: EngineConfig, result: SimResult): string {
  const slowed = `Blast slowed ${Number(magSlowdown(cfg, result).toPrecision(2)).toLocaleString('en-US')} times`;
  const period = result.magPulse?.periodS ?? 1;
  const ratio = shownPeriod(period) / period;
  if (ratio < 1.005) return slowed;
  const whole = Math.round(ratio);
  // Where the pulses shown are not one in a whole number of the real ones, the two rates say it truly.
  if (Math.abs(ratio - whole) > 0.005 * ratio) return `${slowed}, ${1 / SHOWN_MIN_S} pulses a second shown of ${Number((1 / period).toPrecision(3)).toLocaleString('en-US')}`;
  return `${slowed}, one pulse in ${whole.toLocaleString('en-US')} shown`;
}

/** True where a failure leaves wreckage to draw: in air, or with pellets it cannot light, the engine simply does not run. */
export function wrecked(failure: Failure): boolean {
  return destroys(failure);
}

/** A stage narrower than this is a phone's, with the scale and the zoom buttons along its foot. */
const NARROW_PX = 560;

/** The caption as the lines it is drawn in: one, or two on a phone where one would run under the zoom buttons. */
export function captionLines(caption: string, widthPx: number): string[] {
  if (widthPx >= NARROW_PX) return [caption];
  // A sentence before the slowdown (that the field is shown as a wall) has a line of its own.
  const stop = caption.indexOf('. ');
  if (stop > 0) return [caption.slice(0, stop + 1), ...captionLines(caption.slice(stop + 2), widthPx)];
  const at = caption.indexOf(', ');
  return at > 0 ? [caption.slice(0, at + 1), caption.slice(at + 2)] : [caption];
}

/** How wide a hoop of coil looks for its radius: each is seen at a slight angle, not edge on. */
const HOOP_TILT = 0.16;

/** Half the width on the page of a hoop of radius `r`, seen at that angle. */
export function hoopHalfWidth(r: number): number {
  return HOOP_TILT * r;
}

const METAL = '#5b6670';
const EDGE = 'rgba(255,255,255,0.55)';
const COIL = '#e0a263';
/** The far side of a hoop, behind the plasma. */
const COIL_FAR = '#7d5630';
/** Plasma: white hot, cooling through a pale blue-white. */
const PLASMA: RGB = [0.7, 0.82, 1];
const FIELD: RGB = [0.45, 0.8, 1];
const WHITE: RGB = [1, 1, 1];

const calm = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

export function drawMagPulseEngine(
  ctx: CanvasRenderingContext2D,
  cfg: EngineConfig,
  result: SimResult,
  view: View,
  anim: Pick<EngineAnim, 'fire' | 'timeS' | 'failure' | 'failT' | 'blastSimulated' | 'blastCaption' | 'wallLine'>,
  widthPx: number,
  heightPx: number,
): void {
  const profile = engineProfile(cfg);
  const layout = profile.magPulse!;
  // The gas solver is drawing the blast underneath, against a wall that stands in for the field:
  // leave out the drawn plasma, jet and field lines, and draw the wall's line instead.
  const gasDrawn = !!anim.blastSimulated;
  const m = result.magPulse;
  const ppm = view.ppm;
  const X = (x: number) => view.originX + x * ppm;
  const cy = view.centreY;
  const R = (cfg.exitDia / 2) * ppm;
  const lit = anim.fire > 0 && !anim.failure && !!m && result.thrust > 0;
  const fire = Math.min(1, anim.fire);
  const still = calm();
  const phase = !lit ? null : still ? stillPhase() : magPhase(anim.timeS, shownPeriod(m!.periodS));
  const focus = X(layout.focusX);
  const mouth = X(profile.length);
  const first = layout.coils[0];
  // The wall of the field at a place along the nozzle: the line the coils stand on.
  const wallAt = (x: number) => {
    const t = clamp01((x - first.x) / (profile.length - first.x));
    return (cfg.exitDia / 2) * (0.52 + 0.48 * Math.sqrt(t)) * ppm;
  };
  // Where the field stops the plasma: well inside the coils.
  const stop = 0.62 * wallAt(layout.focusX);
  const bulge = phase && !gasDrawn ? fieldBulge(phase.swell, phase.jet) * fire : 0;

  // --- The jet: what the field has turned back, streaming away aft. Behind everything.
  if (lit && !gasDrawn) {
    const far = Math.max(mouth + 4 * R, widthPx);
    // A steady faint stream: in life the pulses follow one another far faster than the eye.
    const stream = ctx.createLinearGradient(focus, 0, far, 0);
    stream.addColorStop(0, css(PLASMA, 0));
    stream.addColorStop(0.12, css(PLASMA, 0.075 * fire));
    stream.addColorStop(1, css(PLASMA, 0));
    ctx.fillStyle = stream;
    // Laid down in narrowing layers, so it is brightest along the middle and has no hard edge.
    for (const k of [1, 0.8, 0.6, 0.42, 0.26]) {
      ctx.beginPath();
      ctx.moveTo(focus, cy - 0.5 * k * stop);
      ctx.quadraticCurveTo(mouth, cy - 0.62 * k * R, far, cy - k * (0.8 * R + 0.12 * (far - mouth)));
      ctx.lineTo(far, cy + k * (0.8 * R + 0.12 * (far - mouth)));
      ctx.quadraticCurveTo(mouth, cy + 0.62 * k * R, focus, cy + 0.5 * k * stop);
      ctx.closePath();
      ctx.fill();
    }
    // The plasma of the pulse shown, on its way out: a bright slug that lengthens and thins.
    if (phase!.jet > 0) {
      const j = phase!.jet;
      const cx = focus + j * 2.6 * R;
      const len = stop * (1 + 2.2 * j);
      const half = stop * (0.9 + 0.5 * j);
      const slug = ctx.createRadialGradient(cx, cy, 0, cx, cy, len);
      const tone = lerp3(WHITE, PLASMA, j);
      slug.addColorStop(0, css(tone, 0.85 * fire * (1 - j)));
      slug.addColorStop(1, css(PLASMA, 0));
      ctx.fillStyle = slug;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, half / len);
      ctx.translate(-cx, -cy);
      ctx.beginPath();
      ctx.arc(cx, cy, len, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // --- The field: lines running aft inside the coils, pushed outward where the plasma presses on them.
  ctx.lineWidth = 1;
  if (gasDrawn && anim.wallLine && anim.wallLine.length > 1) {
    // The wall that stands in for the field, as the solver has it: a line, mirrored about the centreline.
    const shipEndX = X(layout.shipLen);
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = css(FIELD, 0.75);
    ctx.beginPath();
    const line = anim.wallLine;
    for (let i = line.length - 1; i >= 0; i--) {
      const px = shipEndX + line[i].x * R;
      const py = cy - line[i].r * R;
      if (i === line.length - 1) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    for (let i = 0; i < line.length; i++) ctx.lineTo(shipEndX + line[i].x * R, cy + line[i].r * R);
    ctx.stroke();
    ctx.lineWidth = 1;
  }
  for (const share of gasDrawn ? [] : [0.3, 0.55, 0.8]) {
    for (const side of [-1, 1]) {
      ctx.strokeStyle = css(FIELD, (lit ? 0.22 + 0.4 * bulge : 0.12) * (lit ? fire : 1));
      ctx.beginPath();
      const steps = 24;
      for (let i = 0; i <= steps; i++) {
        const x = first.x + (i / steps) * (profile.length - first.x) * 1.12;
        const base = share * wallAt(Math.min(x, profile.length)) * (x > profile.length ? 1 + 0.9 * ((x - profile.length) / cfg.exitDia) : 1);
        // The push is greatest abreast of the plasma, and the lines nearest it move most.
        const near = Math.exp(-(((x - layout.focusX) / (0.22 * cfg.exitDia)) ** 2));
        const y = base + bulge * near * (1 - share) * 0.5 * stop + (base < stop * bulge * near ? (stop * bulge * near - base) * 0.6 : 0);
        if (i === 0) ctx.moveTo(X(x), cy + side * y);
        else ctx.lineTo(X(x), cy + side * y);
      }
      ctx.stroke();
    }
  }

  // --- The far side of each hoop of coil, which the plasma hides.
  const turn = Math.max(3, 0.03 * cfg.exitDia * ppm);
  ctx.lineCap = 'round';
  ctx.lineWidth = turn;
  ctx.strokeStyle = COIL_FAR;
  for (const c of layout.coils) {
    ctx.beginPath();
    ctx.ellipse(X(c.x), cy, hoopHalfWidth(c.r) * ppm, c.r * ppm, 0, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
  }

  // --- The plasma of the pulse shown, swelling until the field stops it.
  if (lit && !gasDrawn && phase!.jet < 1) {
    const r = plasmaRadius(phase!.swell, stop);
    if (r > 0.5) {
      const left = 1 - phase!.jet;
      const tone = lerp3(WHITE, PLASMA, 0.6 * phase!.swell);
      const ball = ctx.createRadialGradient(focus, cy, 0, focus, cy, r);
      ball.addColorStop(0, css(WHITE, 0.95 * fire * left));
      ball.addColorStop(0.6, css(tone, 0.8 * fire * left));
      ball.addColorStop(1, css(PLASMA, 0));
      ctx.fillStyle = ball;
      ctx.beginPath();
      ctx.arc(focus, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (lit && !gasDrawn && phase!.flash > 0.01) {
    const size = Math.max(12, 0.5 * stop);
    const glow = ctx.createRadialGradient(focus, cy, 0, focus, cy, size);
    glow.addColorStop(0, css(WHITE, fire * phase!.flash));
    glow.addColorStop(1, css(WHITE, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(focus - size, cy - size, 2 * size, 2 * size);
  }

  // --- The end of the ship, and the frame that carries the coils.
  const shipR = layout.shipRadius * ppm;
  const shipEnd = X(layout.shipLen);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = EDGE;
  // The rails follow the bell's curve, which the hoops stand on.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(shipEnd, cy + side * 0.8 * shipR);
    for (let i = 0; i <= 16; i++) {
      const x = first.x + (i / 16) * (profile.length - first.x);
      ctx.lineTo(X(x), cy + side * wallAt(x));
    }
    ctx.stroke();
  }
  ctx.fillStyle = METAL;
  ctx.fillRect(X(0) - 0.5 * shipR, cy - shipR, shipEnd - X(0) + 0.5 * shipR, 2 * shipR);
  ctx.strokeRect(X(0) - 0.5 * shipR, cy - shipR, shipEnd - X(0) + 0.5 * shipR, 2 * shipR);
  // The tube the pellets are fired down, which stops short of where they go off.
  const bore = Math.max(1.5, 0.012 * cfg.exitDia * ppm);
  const feedEnd = shipEnd + 0.45 * (focus - shipEnd);
  ctx.fillStyle = '#10151a';
  ctx.fillRect(X(0) - 0.5 * shipR, cy - bore, shipEnd - X(0) + 0.5 * shipR, 2 * bore);
  ctx.fillStyle = METAL;
  ctx.fillRect(shipEnd, cy - bore, feedEnd - shipEnd, 2 * bore);
  ctx.strokeRect(shipEnd, cy - bore, feedEnd - shipEnd, 2 * bore);

  // --- The near side of each hoop, in front of the plasma, glowing with its current while it runs.
  for (const c of layout.coils) {
    const near = () => {
      ctx.beginPath();
      ctx.ellipse(X(c.x), cy, hoopHalfWidth(c.r) * ppm, c.r * ppm, 0, Math.PI / 2, 1.5 * Math.PI);
      ctx.stroke();
    };
    if (lit) {
      ctx.lineWidth = 3 * turn;
      ctx.strokeStyle = css(FIELD, (0.1 + 0.16 * bulge) * fire);
      near();
    }
    ctx.lineWidth = turn;
    ctx.strokeStyle = COIL;
    near();
  }
  ctx.lineCap = 'butt';
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = EDGE;

  // --- The next pellet on its way to its place.
  // With the gas simulated the pellets go off when the solver is ready, not on the drawn cycle: none is drawn on its way.
  if (lit && !gasDrawn && phase!.pellet > 0) {
    const px = feedEnd + (focus - feedEnd) * phase!.pellet;
    ctx.fillStyle = '#e8ecf0';
    ctx.beginPath();
    ctx.arc(px, cy, Math.max(2, 0.8 * bore), 0, Math.PI * 2);
    ctx.fill();
  }

  // --- How far the blast has been slowed, and how many pulses the one shown stands for.
  if (lit) {
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = '12px system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    // Centred under the picture; on a phone, where the scale and the zoom buttons take that line, above the scale.
    const narrow = widthPx < NARROW_PX;
    ctx.textAlign = narrow ? 'left' : 'center';
    const lines = captionLines(gasDrawn ? (anim.blastCaption ?? '') : magCaption(cfg, result), widthPx);
    lines.forEach((line, i) => ctx.fillText(line, narrow ? 18 : widthPx / 2, heightPx - (narrow ? 44 : 16) - 15 * (lines.length - 1 - i)));
    ctx.textAlign = 'left';
  }

  if (wrecked(anim.failure)) {
    // What gives way is the coils nearest the plasma.
    const at = X(layout.coils[1].x);
    const r = layout.coils[1].r * ppm;
    drawFailure(ctx, anim as EngineAnim, at, cy, [{ x: at, y: cy - r, seed: 3 }, { x: at, y: cy + r, seed: 11 }], Math.max(26, 0.5 * R), widthPx, heightPx);
  }
  drawScaleBar(ctx, ppm, heightPx);
}
