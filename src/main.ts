import { simulate } from './physics/engine';
import { isBeam, isBodiless, isMagPulse, isPulse } from './physics/parts';
import type { Failure } from './physics/types';
import { getPreset } from './physics/presets';
import type { FlowOverlay } from './render/engineView';
import { createRuntime, type FrameInfo, type PlumeMode } from './sim/runtime';
import { BLAST_MENU_TIP, BLAST_UNAFFORDABLE_NOTE, blastOffered, lightsWithFlash, noSimulationNote, plumeMenuLabel, climbStartLine, movedToVacuum, simulationOffered, spaceEngineLine, vacuumEngineLine, vacuumLine } from './sim/stageRules';
import { decodeState, encodeState } from './state/share';
import { createStore, defaultState, isModified } from './state/store';
import { createControls } from './ui/controls';
import { STATE_COPY, TIPS, failureCopy, restartLabel } from './ui/copy';
import { NEW_ENGINE, createPicker } from './ui/picker';
import { putBackLine } from './ui/putBack';
import { createReadouts, fmtThrust, glanceFor } from './ui/readouts';
import { climbLines, nextLive, readingsFor, restoreLine, spaceFires, standWords, worldLine, type LiveFrame } from './ui/runState';
import { worldOf } from './physics/worlds';
import { createStand } from './ui/stand';
import { createTestLog, stamp } from './ui/testlog';
import { createTips } from './ui/tips';
import { createTrace } from './ui/trace';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// A link opens the engine it carries; otherwise a famous engine is waiting on the stand.
const linked = decodeState(location.hash);
const store = createStore(linked ?? defaultState());
if (!linked) store.loadPreset('merlin-1d');

createTips($('tip'));
const log = createTestLog($('log'));
const trace = createTrace($('trace'));

// --- Header ---------------------------------------------------------------
const resetBtn = $<HTMLButtonElement>('reset');
const engineName = $('engine-name');
const blurb = $('blurb');
// Choosing a whole engine clears away the wreck of the last one. The store tells the runtime
// about the new engine, which becomes the one Rebuild goes back to.
const picker = createPicker($('picker'), $('picker-list'), $<HTMLButtonElement>('change-engine'), $<HTMLButtonElement>('picker-close'), (id) => {
  // A whole new engine goes on a stand that has been shut down: the test of the last one is over.
  runtime.shutDown();
  runtime.clearFailure();
  if (id === NEW_ENGINE) store.newEngine();
  else store.loadPreset(id);
  announceEngine();
});
resetBtn.addEventListener('click', () => {
  const id = store.get().config.presetId;
  if (!id) return;
  runtime.clearFailure();
  store.loadPreset(id);
});

// Deployable nozzle extension (RL10B-2): slides between its stowed and deployed sizes.
const deployBtn = $<HTMLButtonElement>('deploy');
deployBtn.title = TIPS.deploy;
// It travels slowly enough to watch the plume meet it on the way.
const DEPLOY_MS = 6000;
let deployAnim = 0;
let deployTarget: number | null = null;
deployBtn.addEventListener('click', () => {
  const cfg = store.get().config;
  if (!(cfg.extFixedDia > 0)) return;
  cancelAnimationFrame(deployAnim);
  // Reverse if already moving; otherwise head for the other end.
  const to = deployTarget !== null ? 1 - deployTarget : cfg.extDeploy > 0.5 ? 0 : 1;
  deployTarget = to;
  let last = performance.now();
  const tick = (now: number) => {
    const step = (now - last) / DEPLOY_MS;
    last = now;
    const at = store.get().config.extDeploy;
    const next = to > at ? Math.min(to, at + step) : Math.max(to, at - step);
    store.set({ config: { extDeploy: next } });
    if (next !== to && store.get().config.extFixedDia > 0) deployAnim = requestAnimationFrame(tick);
    else {
      deployTarget = null;
      syncHeader();
    }
  };
  deployAnim = requestAnimationFrame(tick);
});

const syncHeader = () => {
  const cfg = store.get().config;
  const preset = getPreset(cfg.presetId);
  const modified = preset ? isModified(cfg) : false;
  deployBtn.hidden = !(cfg.extFixedDia > 0);
  // While it is moving the button offers to send it back the other way.
  const heading = deployTarget ?? (cfg.extDeploy > 0.5 ? 1 : 0);
  deployBtn.textContent = heading === 1 ? 'Stow nozzle' : 'Deploy nozzle';
  picker.setCurrent(preset ? preset.id : '');
  picker.setWorld(store.get().flight.world);
  resetBtn.hidden = !modified;
  engineName.textContent = preset ? (modified ? `Modified ${preset.name}` : preset.name) : 'Your engine';
  blurb.textContent = preset ? preset.blurb : 'Your own engine. Pick its parts in the Build panel, or change to an example.';
};
/** The name the log calls the engine on the stand. */
const articleName = () => getPreset(store.get().config.presetId)?.name ?? 'Your engine';
const announceEngine = () => {
  log.reset();
  // The log starts afresh, so nothing it said about the last engine's run is carried over.
  Object.assign(seen, { firing: false, full: false, state: '', failure: null, altitude: store.get().flight.altitudeKm });
  lastLive = null;
  // The last engine's run is not this one's to be compared with.
  trace.reset();
  log.add(`${articleName()} on the stand. Ready to fire.`);
};
store.subscribe(syncHeader);
syncHeader();

// --- Controls, readouts, simulation --------------------------------------
createControls($('controls'), $('flight'), store);
const updateReadouts = createReadouts($('readouts'));

// The numbered marks on the engine follow the part pickers the Build panel shows, in its order.
const partIds = () =>
  [...document.querySelectorAll<HTMLSelectElement>('#controls .group.parts .row:not([hidden]) select')].map((el) => el.id);
const stand = createStand(document.getElementById('stand') as unknown as SVGSVGElement, $('callouts'), (id) => $(id).focus());
const partsBox = document.querySelector<HTMLElement>('#controls .group.parts')!;
const partOf = (t: EventTarget | null) => (t instanceof Element ? (t.closest('.row')?.querySelector('select')?.id ?? null) : null);
partsBox.addEventListener('pointerover', (e) => stand.highlight(partOf(e.target)));
partsBox.addEventListener('pointerleave', () => stand.highlight(null));
partsBox.addEventListener('focusin', (e) => stand.highlight(partOf(e.target)));
partsBox.addEventListener('focusout', () => stand.highlight(null));

const fireBtn = $<HTMLButtonElement>('fire');
const arm = $('arm');
// The skip link takes the keyboard straight to Fire. Done here, not by the link's own address:
// the page's address carries the engine, and must not be changed to "#fire".
document.querySelector<HTMLAnchorElement>('.skip')!.addEventListener('click', (e) => {
  e.preventDefault();
  fireBtn.focus();
});
const stage = $('stage');
const clock = $('clock');
const failureBox = $('failure');
const rebuildBtn = $<HTMLButtonElement>('rebuild');

// The two altitude sweeps. Each button shows a pause sign while its own sweep is running.
const sweeps = ([
  { id: 'ascent', direction: 1, label: 'Ascend', tip: TIPS.ascent },
  { id: 'descent', direction: -1, label: 'Descend', tip: TIPS.descent },
] as const).map((s) => {
  const button = $<HTMLButtonElement>(s.id);
  button.title = s.tip;
  return { ...s, button, labelEl: button.querySelector('.label')! };
});

// What the log has already said, so each moment of a test is written down once.
const seen: { firing: boolean; full: boolean; state: string; altitude: number; failure: Failure; soundAsked: boolean } =
  { firing: false, full: false, state: '', altitude: 0, failure: null, soundAsked: false };
/** Write down what changed since the last look: ignition, full power, the nozzle, the climb, the end. */
const record = (info: FrameInfo) => {
  const altitude = store.get().flight.altitudeKm;
  if (info.firing && !seen.firing) {
    log.ignite();
    // A beam thruster is switched on: nothing is lit.
    const beam = isBeam(store.get().config.energy);
    log.add(beam ? 'Switched on.' : isPulse(store.get().config.energy) ? 'First charge away.' : isMagPulse(store.get().config.energy) ? 'First pellet away.' : 'Ignition.', 'fire');
    // The trace begins with the run, named for what is running and where.
    trace.start(`${articleName()} on ${worldOf(store.get().flight).name}`);
    seen.full = false;
    seen.state = '';
    // The flash and the shake of the stand as it lights.
    stage.classList.remove('ignite');
    void stage.offsetWidth;
    if (lightsWithFlash(store.get().config.energy)) stage.classList.add('ignite');
    if (muted && !seen.soundAsked) {
      seen.soundAsked = true;
      showToast('Sound is off. Use the Sound button to hear the engine.');
    }
  }
  if (info.firing && info.fire >= 1 && !seen.full) {
    seen.full = true;
    log.add(`Full power: ${fmtThrust(info.result.thrust)}.`, 'fire');
    // On another world, what the exhaust does in the air there, once: it is part of what is seen.
    if (info.airNote && !info.airNote.startsWith('Nothing')) log.add(info.airNote);
  }
  if (info.firing && seen.full && info.result.state !== seen.state && !isBodiless(store.get().config.energy)) {
    seen.state = info.result.state;
    const calm = info.result.state === 'ideal' || info.result.state === 'compensating';
    log.add(`Nozzle: ${STATE_COPY[info.result.state].label.toLowerCase()}.`, calm ? 'note' : 'warn');
  }
  if (info.firing) {
    for (const line of climbLines(worldOf(store.get().flight))) {
      if (seen.altitude < line.km && altitude >= line.km) log.add(line.up);
      if (seen.altitude >= line.km && altitude < line.km) log.add(line.down);
    }
  }
  // The trace follows the thrust the readings show, run up with the engine as it lights.
  if (info.firing && !info.failure) trace.sample(log.elapsed() ?? 0, info.fire < 1 ? info.result.thrust * info.fire : info.result.thrust);
  if (info.failure && !seen.failure) {
    // The line ends where the engine did.
    if (seen.firing) trace.fail();
    log.add(`${failureCopy(info.failure, store.get().config.energy).title}.`, 'fail');
  }
  else if (!info.firing && seen.firing && !info.failure) log.add('Shutdown.');
  if (!info.failure && seen.failure) log.add(restoreLine(seen.failure, altitude, store.get().config.energy));
  seen.firing = info.firing;
  seen.failure = info.failure;
  seen.altitude = altitude;
};

const glanceThrust = document.querySelector<HTMLElement>('#glance [data-g="thrust"]')!;
const glanceIsp = document.querySelector<HTMLElement>('#glance [data-g="isp"]')!;
// The engine's last frame while lit, held so the readings can show the moment a failure came.
let lastLive: LiveFrame | null = null;
const runtime = createRuntime(store, stage, $<HTMLCanvasElement>('gl'), $<HTMLCanvasElement>('overlay-canvas'), (info) => {
  lastLive = nextLive(lastLive, info);
  const shown = readingsFor(info, lastLive);
  updateReadouts({ ...info, ...shown });
  // On a phone the readings column scrolls away under the picture; these two stay pinned with it.
  const glance = glanceFor(shown.result, shown.fire);
  if (glanceThrust.textContent !== glance.thrust) glanceThrust.textContent = glance.thrust;
  if (glanceIsp.textContent !== glance.isp) glanceIsp.textContent = glance.isp;
  record(info);
  const ids = partIds();
  stand.update(info.layout, store.get().flight.altitudeKm, ids, worldOf(store.get().flight));
  // The ignition flash comes from the nozzle exit, wherever this engine's is.
  stage.style.setProperty('--exit-x', `${info.layout.exitX.toFixed(0)}px`);
  stage.style.setProperty('--exit-y', `${info.layout.centreY.toFixed(0)}px`);
  const words = standWords(isBeam(info.energy));
  const clockText = info.failure ? 'Test ended' : info.firing ? `${words.clock} ${stamp(log.elapsed())}` : 'Standby';
  if (clock.textContent !== clockText) clock.textContent = clockText;
  clock.dataset.state = info.failure ? 'failed' : info.firing ? 'firing' : 'standby';
  for (const id of ids) {
    const name = document.getElementById(id)?.closest('.row')?.querySelector('.name')?.textContent ?? id;
    stand.label(id, `${name}: go to its picker`);
  }
  const fireText = info.firing ? words.stop : words.start;
  if (fireBtn.textContent !== fireText) fireBtn.textContent = fireText;
  fireBtn.classList.toggle('firing', info.firing);
  fireBtn.disabled = info.failure !== null;
  const armState = info.failure ? 'failed' : info.firing ? 'firing' : 'armed';
  const armText = armState === 'failed' ? 'Failed' : armState === 'firing' ? words.running : words.ready;
  if (arm.dataset.state !== armState) arm.dataset.state = armState;
  if (arm.textContent !== armText) arm.textContent = armText;
  for (const s of sweeps) {
    const running = info.sweep === s.direction;
    const label = running ? 'Pause' : s.label;
    if (s.labelEl.textContent !== label) {
      s.labelEl.textContent = label;
      // The word is hidden on a phone, where the button is only its arrow.
      s.button.setAttribute('aria-label', label);
    }
    s.button.classList.toggle('running', running);
    s.button.disabled = info.failure !== null;
  }
  if (info.failure) {
    const copy = failureCopy(info.failure, store.get().config.energy);
    failureBox.querySelector('h2')!.textContent = copy.title;
    failureBox.querySelector('p')!.textContent = copy.text;
    // A flame that went out leaves the engine whole: it only needs lighting again.
    // Nothing is lit in a reactor: it is started again, not relit.
    rebuildBtn.textContent = restartLabel(store.get().config.energy, info.failure);
  }
  // As the notice opens, the way out of it takes the keyboard's focus: but not out of a slider or
  // a menu in use, where the next key pressed would be meant for that and would dismiss the notice.
  const opening = failureBox.hidden && info.failure !== null;
  failureBox.hidden = info.failure === null;
  const busy = ['INPUT', 'SELECT'].includes(document.activeElement?.tagName ?? '');
  if (opening && !busy) rebuildBtn.focus({ preventScroll: true });
});
$('nogl').hidden = runtime.hasPlume;

fireBtn.addEventListener('click', () => runtime.toggleFire());
// Space fires or shuts down from anywhere that does not use Space itself. Say so.
fireBtn.setAttribute('aria-keyshortcuts', 'Space');
fireBtn.title = 'Fire the engine, or shut it down. Shortcut: Space.';
for (const s of sweeps) {
  s.button.addEventListener('click', () => {
    runtime.toggleSweep(s.direction);
    // A climb that had to start above the surface says so.
    const km = store.get().flight.altitudeKm;
    if (s.direction === 1 && km > 0 && km < 0.999 * worldOf(store.get().flight).maxAltitudeKm && !seen.firing) log.add(climbStartLine(km));
  });
}
rebuildBtn.addEventListener('click', () => {
  const before = store.get();
  runtime.rebuild();
  const after = store.get();
  // The log says what was put back, so nothing changes behind the user's back.
  const line = putBackLine(before, after);
  if (line) log.add(line);
  else if (simulate(after.config, after.flight).failure) log.add('Nothing was changed: it will not run here as it is.', 'warn');
  // The notice is gone, and Fire is the next thing to press.
  fireBtn.disabled = false;
  fireBtn.focus({ preventScroll: true });
});

// The Display menu closes when you click away from it.
const displayMenu = $<HTMLDetailsElement>('display-menu');
document.addEventListener('pointerdown', (e) => {
  if (displayMenu.open && !displayMenu.contains(e.target as Node)) displayMenu.open = false;
});
// And on Escape, which hands the keyboard back to its button.
displayMenu.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !displayMenu.open) return;
  displayMenu.open = false;
  displayMenu.querySelector('summary')?.focus();
});
$<HTMLSelectElement>('overlay').title = TIPS.overlay;
$<HTMLSelectElement>('overlay').addEventListener('change', (e) =>
  runtime.setOverlay((e.target as HTMLSelectElement).value as FlowOverlay),
);

const plumeMode = $<HTMLSelectElement>('plume-mode');
const applyPlumeMode = (mode: PlumeMode) => {
  plumeMode.value = mode;
  runtime.setPlumeMode(mode);
  // Real shock diamonds sit several nozzle widths apart, so the simulated plume needs a wider view.
  // A blast has none, and its figure depends on how closely the plate is seen, so its zoom is left.
  if (!blastOffered(store.get().config)) runtime.setZoom(mode === 'sim' ? 0.5 : 1);
};
if (runtime.hasSim) {
  // The simulated plume is the default wherever the browser can run it.
  applyPlumeMode('sim');
} else {
  applyPlumeMode('drawn');
  plumeMode.disabled = true;
  plumeMode.title = "This browser can't run the gas simulation, so the plume is drawn instead.";
}
plumeMode.addEventListener('change', () => applyPlumeMode(plumeMode.value as PlumeMode));

const engineGas = $<HTMLSelectElement>('engine-gas');
if (runtime.hasEngineSim) {
  // Simulated wherever the browser can run it, like the plume.
  engineGas.value = 'sim';
  runtime.setEngineGas('sim');
} else {
  engineGas.value = 'drawn';
  engineGas.disabled = true;
  engineGas.title = "This browser can't run the gas simulation, so the gas inside the engine is drawn instead.";
}
engineGas.addEventListener('change', () => runtime.setEngineGas(engineGas.value as PlumeMode));

// A beam thruster has no gas to simulate or to look inside, so those three menus stand idle
// while one is on the stand, and say why. They come back as they were with any other engine.
const overlayMenu = $<HTMLSelectElement>('overlay');
const gasMenus = [
  { el: engineGas, able: runtime.hasEngineSim, title: engineGas.title },
  { el: overlayMenu, able: true, title: overlayMenu.title },
];
// The first choice is the plume, or on a plate engine the blast, which has its own solver.
const plumeField = $('plume-field');
const plumeLabel = $('plume-label');
const plumeTitle = plumeField.title;
const plumeNoSim = plumeMode.title;
const syncGasMenus = () => {
  const cfg = store.get().config;
  const offered = simulationOffered(cfg);
  for (const m of gasMenus) {
    m.el.disabled = !offered || !m.able;
    m.el.title = offered ? m.title : noSimulationNote(cfg.energy);
  }
  // hasBlast builds the blast solver, so it is only read for an engine that has a blast.
  const blast = blastOffered(cfg);
  const plumeAble = blast ? runtime.hasBlast : offered && runtime.hasSim;
  plumeMode.disabled = !plumeAble;
  plumeLabel.textContent = plumeMenuLabel(cfg);
  plumeMode.title = plumeAble ? '' : blast ? "This browser can't run the gas simulation, so the blast is drawn instead." : offered ? plumeNoSim : noSimulationNote(cfg.energy);
  const tip = blast ? BLAST_MENU_TIP + (runtime.blastFallback ? ` ${BLAST_UNAFFORDABLE_NOTE}` : '') : plumeTitle;
  if (plumeField.title !== tip) plumeField.title = tip;
};
store.subscribe(syncGasMenus);
// A blast that cannot be afforded is found out while it runs, not when a setting changes.
setInterval(() => {
  if (blastOffered(store.get().config)) syncGasMenus();
}, 500);
syncGasMenus();

// Arriving on another world ends the test that was running, and the log says where the engine now is.
let onWorld = worldOf(store.get().flight).id;
store.subscribe((s) => {
  const world = worldOf(s.flight);
  if (world.id === onWorld) return;
  onWorld = world.id;
  runtime.shutDown();
  runtime.clearFailure();
  lastLive = null;
  seen.altitude = s.flight.altitudeKm;
  log.add(worldLine(world));
});

// Picking a beam thruster takes it to space, where it can run. The log says so, once.
let wasBeamAt = { beam: isBodiless(store.get().config.energy), altitude: store.get().flight.altitudeKm };
store.subscribe((s) => {
  const beam = isBodiless(s.config.energy);
  const world = worldOf(s.flight);
  if (movedToVacuum(wasBeamAt, { beam, altitude: s.flight.altitudeKm }, world)) {
    // Said once this change has been dealt with: picking an example starts the log afresh, and
    // the line belongs in the new log, not the one about to be cleared.
    const line = isPulse(s.config.energy) ? spaceEngineLine(world) : isMagPulse(s.config.energy) ? vacuumEngineLine(world) : vacuumLine(world);
    queueMicrotask(() => log.add(line));
  }
  wasBeamAt = { beam, altitude: s.flight.altitudeKm };
});

$('zoom-out').addEventListener('click', () => runtime.setZoom(runtime.getZoom() / 1.25));
$('zoom-in').addEventListener('click', () => runtime.setZoom(runtime.getZoom() * 1.25));
stage.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    runtime.setZoom(runtime.getZoom() * Math.exp(-e.deltaY * 0.0015));
  },
  { passive: false },
);

window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (e.code === 'Space' && spaceFires(tag)) {
    e.preventDefault();
    runtime.toggleFire();
  }
});

const soundBtn = $<HTMLButtonElement>('sound');
let muted = true;
soundBtn.addEventListener('click', () => {
  muted = !muted;
  runtime.setMuted(muted);
  soundBtn.textContent = muted ? 'Sound off' : 'Sound on';
  soundBtn.setAttribute('aria-pressed', String(!muted));
});

// --- Shareable URL --------------------------------------------------------
let urlTimer: number | undefined;
const writeUrl = () => history.replaceState(null, '', `#${encodeState(store.get())}`);
store.subscribe(() => {
  clearTimeout(urlTimer);
  urlTimer = window.setTimeout(writeUrl, 250);
});
window.addEventListener('hashchange', () => {
  const next = decodeState(location.hash);
  if (next && encodeState(next) !== encodeState(store.get())) {
    // A link is a whole engine too.
    runtime.shutDown();
    runtime.clearFailure();
    store.replace(next);
    announceEngine();
  }
});

const toast = $('toast');
let toastTimer: number | undefined;
const showToast = (text: string) => {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  // Long enough to read: a couple of seconds, and more for a longer line.
  toastTimer = window.setTimeout(() => (toast.hidden = true), 2000 + text.length * 45);
};
$('share').addEventListener('click', async () => {
  clearTimeout(urlTimer);
  writeUrl();
  try {
    await navigator.clipboard.writeText(location.href);
    showToast('Link copied. Anyone who opens it gets this exact engine.');
  } catch {
    showToast('Copy the address from the address bar to share this engine.');
  }
});

announceEngine();

// For screenshots while developing: open the page with ?fire to have the engine already lit.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('fire')) runtime.toggleFire();
