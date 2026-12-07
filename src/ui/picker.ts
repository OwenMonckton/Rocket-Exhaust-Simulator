import { simulate } from '../physics/engine';
import { isElectric, isMagPulse, isPulse } from '../physics/parts';
import { PRESETS, type Preset } from '../physics/presets';
import type { WorldId } from '../physics/types';
import { worldOf } from '../physics/worlds';
import { fmtThrust } from './readouts';
import type { EngineConfig } from '../physics/types';
import { engineProfile } from '../render/geometry';

/** Value of the picker entry that starts a blank engine. */
export const NEW_ENGINE = '__new';

const W = 132;
const H = 56;

/**
 * The engine's outline as an SVG path, from the same wall the picture draws, fitted to the
 * card with one scale so a long engine and a squat one keep their own proportions.
 */
export function silhouettePath(config: EngineConfig): string {
  const profile = engineProfile(config);
  if (profile.beam) {
    // A beam thruster's card: its body, then the two grids of a gridded thruster standing off its
    // mouth, or the centre pole of a Hall thruster standing in its ring-shaped channel.
    const k = Math.min((W - 40) / profile.length, (H - 10) / (2 * profile.maxRadius));
    const len = profile.length * k;
    const r = profile.maxRadius * k;
    const x = (W - len) / 2;
    const y = H / 2;
    // Absolute points throughout, as the engines' outlines are.
    const box = (bx: number, by: number, bw: number, bh: number) => {
      const [l, t, rt, b] = [bx, by, bx + bw, by + bh].map((n) => n.toFixed(1));
      return `M${l} ${t}L${rt} ${t}L${rt} ${b}L${l} ${b}Z`;
    };
    // A magnetoplasmadynamic thruster: an open cup, the anode, round a cathode rod.
    if (profile.beam === 'mpd') return box(x, y - r, 0.2 * len, 2 * r) + box(x + 0.2 * len, y - r, 0.8 * len, 0.14 * r) + box(x + 0.2 * len, y + 0.86 * r, 0.8 * len, 0.14 * r) + box(x + 0.2 * len, y - 0.2 * r, 0.6 * len, 0.4 * r);
    // A VASIMR: a narrow tube through three pairs of magnet coils.
    if (profile.beam === 'vasimr') {
      const coils = [0.08, 0.42, 0.76].map((t) => box(x + t * len, y - r, 0.16 * len, 0.55 * r) + box(x + t * len, y + 0.45 * r, 0.16 * len, 0.55 * r)).join('');
      return box(x, y - 0.3 * r, len, 0.6 * r) + coils;
    }
    // A fission fragment rocket: a drum with a bore through it.
    // On fuel disks: a motor, a moderator bar down each side, and the disks between them.
    if (profile.beam === 'fragment' && config.propellant === 'fission-disks') {
      const stack = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7].map((t) => box(x + t * len, y - 0.6 * r, 0.04 * len, 1.2 * r)).join('');
      return box(x, y - 0.3 * r, 0.1 * len, 0.6 * r) + box(x + 0.1 * len, y - r, 0.9 * len, 0.3 * r) + box(x + 0.1 * len, y + 0.7 * r, 0.9 * len, 0.3 * r) + stack;
    }
    if (profile.beam === 'fragment') return box(x, y - r, 0.15 * len, 2 * r) + box(x + 0.15 * len, y - r, 0.85 * len, 0.62 * r) + box(x + 0.15 * len, y + 0.38 * r, 0.85 * len, 0.62 * r);
    if (profile.beam === 'ion') return box(x, y - r, len, 2 * r) + box(x + len + 3, y - r, 2, 2 * r) + box(x + len + 8, y - r, 2, 2 * r);
    return box(x, y - r, len * 0.5, 2 * r) + box(x + len * 0.5, y - r, len * 0.5, 0.12 * r) + box(x + len * 0.5, y + 0.88 * r, len * 0.5, 0.12 * r) + box(x + len * 0.5, y - 0.55 * r, len * 0.5, 1.1 * r);
  }
  if (profile.pulse) {
    // A pulse engine's card: the ship's end, two absorber struts, and the plate standing off them.
    const k = Math.min((W - 24) / profile.length, (H - 8) / (2 * profile.maxRadius));
    const x = (W - profile.length * k) / 2;
    const y = H / 2;
    const box = (bx: number, by: number, bw: number, bh: number) => {
      const [l, t, rt, b] = [bx, by, bx + bw, by + bh].map((n) => n.toFixed(1));
      return `M${l} ${t}L${rt} ${t}L${rt} ${b}L${l} ${b}Z`;
    };
    const ship = profile.pulse.shipLen * k;
    const shipR = profile.pulse.shipRadius * k;
    const gap = (profile.pulse.plateX - profile.pulse.shipLen) * k;
    const plate = Math.max(2.5, (profile.length - profile.pulse.plateX) * k);
    return box(x, y - shipR, ship, 2 * shipR) + box(x + ship, y - 0.7 * shipR, gap, 1.5) + box(x + ship, y + 0.7 * shipR - 1.5, gap, 1.5)
      + box(x + ship + gap, y - profile.maxRadius * k, plate, 2 * profile.maxRadius * k);
  }
  if (profile.magPulse) {
    // A magnetic pulse engine's card: the ship's end, and its coils seen edge on, opening out aft.
    const k = Math.min((W - 24) / profile.length, (H - 8) / (2 * profile.maxRadius));
    const x = (W - profile.length * k) / 2;
    const y = H / 2;
    const box = (bx: number, by: number, bw: number, bh: number) => {
      const [l, t, rt, b] = [bx, by, bx + bw, by + bh].map((n) => n.toFixed(1));
      return `M${l} ${t}L${rt} ${t}L${rt} ${b}L${l} ${b}Z`;
    };
    const m = profile.magPulse;
    const coils = m.coils.map((c) => box(x + c.x * k - 1.5, y - c.r * k, 3, 3) + box(x + c.x * k - 1.5, y + c.r * k - 3, 3, 3)).join('');
    return box(x, y - m.shipRadius * k, m.shipLen * k, 2 * m.shipRadius * k) + box(x + m.shipLen * k, y - 0.75, (m.focusX - m.shipLen) * k * 0.6, 1.5) + coils;
  }
  const { points } = profile;
  const x0 = points[0].x;
  const length = points[points.length - 1].x - x0 || 1;
  const radius = Math.max(...points.map((p) => p.r)) || 1;
  const k = Math.min((W - 8) / length, (H - 6) / (2 * radius));
  const left = (W - length * k) / 2;
  const at = (x: number, r: number) => `${(left + (x - x0) * k).toFixed(1)} ${(H / 2 + r * k).toFixed(1)}`;
  const top = points.map((p) => at(p.x, -p.r));
  const bottom = [...points].reverse().map((p) => at(p.x, p.r));
  return `M${top.join('L')}L${bottom.join('L')}Z`;
}

/** The picker's groups, by what drives the engine, in the order they are listed. */
const GROUPS: { title: string; holds: (p: Preset) => boolean }[] = [
  { title: 'Liquid-fuelled', holds: (p) => p.config.energy === 'combustion' },
  { title: 'Solid', holds: (p) => p.config.energy === 'solid' },
  { title: 'Nuclear', holds: (p) => p.config.energy === 'reactor' || p.config.energy === 'saltwater' || isPulse(p.config.energy) || isMagPulse(p.config.energy) || p.config.energy === 'fragment' },
  { title: 'Electric', holds: (p) => isElectric(p.config.energy) && p.config.energy !== 'fragment' },
];

/** Every example, in its group, in the order the examples are listed within each. */
export function pickerGroups(): { title: string; presets: Preset[] }[] {
  return GROUPS.map((g) => ({ title: g.title, presets: PRESETS.filter(g.holds) })).filter((g) => g.presets.length > 0);
}

/**
 * The first sentence of a description, whole: a card shows that and no more, so nothing is cut
 * off mid-word. A full stop inside a figure (2.3 kW) is not the end of a sentence.
 */
export function firstSentence(text: string): string {
  return text.match(/^.*?[.!?](?=\s+[A-Z\u2018\u201C"']|$)/)?.[0] ?? text;
}

/**
 * A card's figure: its thrust and efficiency from the physics, where the engine is meant to run.
 * An engine made for the ground is given at the surface of the world the builder is on; one made
 * for space is the same in every vacuum.
 */
export function cardFigure(p: Preset, world?: WorldId): string {
  const space = p.published.atVacuum;
  const w = worldOf({ world });
  const r = simulate(p.config, { altitudeKm: space ? w.maxAltitudeKm : 0, throttle: 1, world });
  const where = space ? 'in vacuum' : w.surfaceName === 'Sea level' ? 'at sea level' : 'at the surface';
  if (r.failure === 'backpressure') return `Will not start ${where}`;
  const thrust = r.thrust >= 1000 ? `${Math.round(r.thrust / 1000).toLocaleString('en-US')} kN` : fmtThrust(r.thrust);
  return `${thrust}, ${Math.round(r.isp).toLocaleString('en-US')} s ${where}`;
}

export interface Picker {
  /** Mark the engine in use; an empty id is the user's own engine */
  setCurrent(id: string): void;
  /** Give the cards' figures for the world the builder is on */
  setWorld(world?: WorldId): void;
  open(): void;
  close(): void;
}

/** Builds the engine picker: every example with its outline, name and one line, plus a blank engine. */
export function createPicker(
  box: HTMLElement,
  list: HTMLElement,
  opener: HTMLButtonElement,
  closer: HTMLButtonElement,
  choose: (id: string) => void,
): Picker {
  const buttons = new Map<string, HTMLButtonElement>();
  const button = (id: string, className: string, html: string, parent: HTMLElement) => {
    const b = document.createElement('button');
    b.className = className;
    b.innerHTML = html;
    b.addEventListener('click', () => {
      choose(id);
      close();
    });
    parent.append(b);
    buttons.set(id, b);
    return b;
  };
  // Starting from nothing is its own action, ahead of the examples, not one more of them.
  const blank = button(
    NEW_ENGINE,
    'build-own',
    `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12M2 8h12" /></svg><span class="engine-name">Build your own</span><span class="engine-blurb"></span>`,
    list,
  );
  blank.querySelector('.engine-blurb')!.textContent = 'Start from a plain kerosene engine and change every part yourself.';
  for (const group of pickerGroups()) {
    const section = document.createElement('section');
    section.className = 'engine-group';
    const heading = document.createElement('h3');
    heading.textContent = group.title;
    const cards = document.createElement('div');
    cards.className = 'engine-cards';
    section.append(heading, cards);
    list.append(section);
    for (const p of group.presets) {
      const b = button(
        p.id,
        'engine-card',
        `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${silhouettePath(p.config)}" /></svg><span class="engine-name"></span><span class="engine-blurb"></span><span class="engine-figure"></span>`,
        cards,
      );
      b.querySelector('.engine-name')!.textContent = p.name;
      b.querySelector('.engine-blurb')!.textContent = firstSentence(p.blurb);
      b.querySelector('.engine-figure')!.textContent = cardFigure(p);
      // The whole description, for anyone who wants it before choosing.
      b.title = p.blurb;
    }
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  const onOutside = (e: PointerEvent) => {
    const t = e.target as Node;
    if (!box.contains(t) && !opener.contains(t)) close();
  };
  function open() {
    box.hidden = false;
    opener.setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onOutside);
    (list.querySelector<HTMLButtonElement>('[aria-current="true"]') ?? list.querySelector('button'))?.focus();
  }
  function close() {
    if (box.hidden) return;
    box.hidden = true;
    opener.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('pointerdown', onOutside);
    opener.focus();
  }
  opener.addEventListener('click', () => (box.hidden ? open() : close()));
  closer.addEventListener('click', close);

  let shownOn: WorldId | undefined | null = null;
  return {
    setWorld(world) {
      if (world === shownOn) return;
      shownOn = world;
      for (const p of PRESETS) {
        const figure = buttons.get(p.id)?.querySelector('.engine-figure');
        if (figure) figure.textContent = cardFigure(p, world);
      }
    },
    setCurrent(id) {
      for (const [key, b] of buttons) {
        if (key === id) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      }
    },
    open,
    close,
  };
}
