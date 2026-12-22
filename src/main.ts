import './ui/style.css';
import { World } from './gfx/World';
import { InputManager, type Action } from './input/InputManager';
import { NO_CONTROLS, createMech, stepMech, type MechControls, type MechState } from './sim/mech';
import { Terrain } from './sim/terrain';
import { FrameStats } from './ui/FrameStats';
import { Hud } from './ui/Hud';
import { applyFullScreenHeight } from './ui/viewport';

const STEP = 1 / 60;
const MAX_MECHS = 24;

applyFullScreenHeight();
const terrain = new Terrain();
const world = new World(document.querySelector<HTMLCanvasElement>('#view')!, terrain);
const input = new InputManager();
const stats = new FrameStats();
const mechs: MechState[] = [createMech(terrain)];
/** Copies from the previous simulation step, for smooth motion between steps. */
let before: MechState[] = [];

function setMechCount(count: number): void {
  const target = Math.max(1, Math.min(MAX_MECHS, count));
  while (mechs.length > target) mechs.pop();
  while (mechs.length < target) {
    const angle = mechs.length * 2.4;
    const radius = 14 + mechs.length * 1.6;
    mechs.push(createMech(terrain, Math.sin(angle) * radius, -20 + Math.cos(angle) * radius, angle));
  }
  before = mechs.map((m) => ({ ...m }));
  stats.reset();
}

function toggleCamera(): void {
  world.cameraMode = world.cameraMode === 'chase' ? 'cockpit' : 'chase';
}

const hud = new Hud(document.querySelector<HTMLElement>('#ui')!, {
  onMechs: (delta) => setMechCount(mechs.length + delta),
  onCamera: toggleCamera,
});

const actions: Record<Action, () => void> = {
  camera: toggleCamera,
  diagnostics: () => hud.toggle(),
  moreMechs: () => setMechCount(mechs.length + 1),
  fewerMechs: () => setMechCount(mechs.length - 1),
};

/** Extra mechs walk in circles so that the load test includes animation. */
const patrol: MechControls = { ...NO_CONTROLS, throttle: 0.5, turn: 0.4 };

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function interpolate(a: MechState, b: MechState, t: number): MechState {
  return {
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    z: mix(a.z, b.z, t),
    heading: mix(a.heading, b.heading, t),
    torsoYaw: mix(a.torsoYaw, b.torsoYaw, t),
    torsoPitch: mix(a.torsoPitch, b.torsoPitch, t),
    speed: mix(a.speed, b.speed, t),
    walked: mix(a.walked, b.walked, t),
  };
}

let last = performance.now();
let accumulator = 0;
let lastText = 0;
let needsResize = false;
let summary = stats.summary();

function frame(now: number): void {
  requestAnimationFrame(frame);
  const elapsed = Math.max(0, now - last);
  last = now;
  // A long gap means the app was in the background, not that rendering was slow.
  if (elapsed > 1000) stats.reset();
  else if (elapsed > 0) stats.add(elapsed);
  accumulator += Math.min(elapsed / 1000, 0.1);

  const { controls, actions: pressed } = input.poll();
  for (const action of pressed) actions[action]();

  while (accumulator >= STEP) {
    before = mechs.map((m) => ({ ...m }));
    mechs.forEach((m, i) => stepMech(m, i === 0 ? controls : patrol, terrain, STEP));
    accumulator -= STEP;
  }
  // Resizing clears the canvas, so do it right before drawing.
  if (needsResize) {
    needsResize = false;
    world.resize();
  }
  const t = accumulator / STEP;
  world.render(mechs.map((m, i) => interpolate(before[i]!, m, t)));

  const refreshText = now - lastText > 250;
  if (refreshText) {
    lastText = now;
    summary = stats.summary();
    // Polled, because iOS does not reliably announce the final size after a rotation.
    applyFullScreenHeight();
  }
  const { render } = world.renderer.info;
  const canvas = world.renderer.domElement;
  hud.update({
    input,
    player: mechs[0]!,
    mechCount: mechs.length,
    frame: summary,
    drawCalls: render.calls,
    triangles: render.triangles,
    resolution: `${canvas.width}×${canvas.height}`,
  }, refreshText);
}

// Four mechs is the size of a player lance and a sensible first load.
setMechCount(4);
requestAnimationFrame(frame);

new ResizeObserver(() => (needsResize = true)).observe(world.renderer.domElement);

async function keepAwake(): Promise<void> {
  try {
    await navigator.wakeLock?.request('screen');
  } catch {
    // Refused in Low Power Mode or before the first interaction; the next call retries.
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void keepAwake();
});
window.addEventListener('gamepadconnected', () => void keepAwake());
window.addEventListener('pointerup', () => void keepAwake(), { once: true });

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker:', e));
}
