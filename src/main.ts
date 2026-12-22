import './ui/style.css';
import { Sound } from './audio/Sound';
import { World, type UnitView } from './gfx/World';
import { InputManager, type Action } from './input/InputManager';
import { Battle, NO_INPUT, type BattleEvent, type Projectile } from './sim/battle';
import { along } from './sim/geometry';
import type { MechState } from './sim/mech';
import { Terrain } from './sim/terrain';
import { WEAPONS } from './sim/weapons';
import { FrameStats } from './ui/FrameStats';
import { Hud, type Screen } from './ui/Hud';
import { applyFullScreenHeight } from './ui/viewport';

const STEP = 1 / 60;
/** Time to watch the last explosion before the result appears. */
const END_DELAY = 2.5;

applyFullScreenHeight();
const terrain = new Terrain();
const world = new World(document.querySelector<HTMLCanvasElement>('#view')!, terrain);
const input = new InputManager();
const sound = new Sound();
const stats = new FrameStats();
const hud = new Hud(document.querySelector<HTMLElement>('#ui')!);

let battle = new Battle(terrain, Date.now());
let screenState: Screen = 'title';
let endTimer = 0;
/** Mech states at the previous simulation step, for smooth motion between steps. */
let before = new Map<number, MechState>();

function newBattle(): void {
  const { cameraMode } = battle;
  battle = new Battle(terrain, Date.now());
  battle.cameraMode = cameraMode;
  before = new Map();
  endTimer = 0;
  screenState = 'playing';
  stats.reset();
}

const actions: Record<Action, () => void> = {
  camera: () => (battle.cameraMode = battle.cameraMode === 'chase' ? 'cockpit' : 'chase'),
  diagnostics: () => hud.toggleDiagnostics(),
  pause: () => {
    if (screenState === 'playing') screenState = 'paused';
    else if (screenState === 'paused') screenState = 'playing';
  },
  confirm: () => {
    if (screenState === 'paused') screenState = 'playing';
    else if (screenState !== 'playing') newBattle();
  },
};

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
  const dt = Math.min(elapsed / 1000, 0.1);

  const { player, actions: pressed } = input.poll();
  for (const action of pressed) actions[action]();

  // The world stands still behind the title and pause screens.
  const running = screenState === 'playing' || screenState === 'ended';
  const events: BattleEvent[] = [];
  if (running) accumulator += dt;
  while (accumulator >= STEP) {
    before = new Map(battle.units.map((u) => [u.id, { ...u.mech }]));
    battle.step(screenState === 'playing' ? player : NO_INPUT, STEP);
    events.push(...battle.takeEvents());
    accumulator -= STEP;
  }
  if (screenState === 'playing' && battle.phase !== 'fighting') {
    endTimer += dt;
    if (endTimer > END_DELAY) screenState = 'ended';
  }

  // Resizing clears the canvas, so do it right before drawing.
  if (needsResize) {
    needsResize = false;
    world.resize();
  }
  const t = accumulator / STEP;
  const units: UnitView[] = battle.units.map((u) => ({
    id: u.id,
    player: u.player,
    mech: interpolate(before.get(u.id) ?? u.mech, u.mech, t),
    deadFor: u.deadFor,
  }));
  const projectiles: Projectile[] = battle.projectiles.map((p) => ({
    ...p,
    position: along(p.position, p.dir, -WEAPONS[p.weapon].speed * STEP * (1 - t)),
  }));
  world.handle(events, battle.player.mech);
  // A destroyed player is always shown from outside.
  const view = battle.player.deadFor === null ? battle.cameraMode : 'chase';
  world.render(units, projectiles, view, running ? dt : 0);
  sound.handle(events, battle.player.mech);
  sound.update(battle, screenState === 'playing', dt);

  const refreshText = now - lastText > 200;
  if (refreshText) {
    lastText = now;
    summary = stats.summary();
    // Polled, because iOS does not reliably announce the final size after a rotation.
    applyFullScreenHeight();
  }
  const { render } = world.renderer.info;
  const canvas = world.renderer.domElement;
  hud.handle(events, battle);
  hud.update({
    battle,
    input,
    screen: screenState,
    soundOn: sound.running,
    frame: summary,
    drawCalls: render.calls,
    triangles: render.triangles,
    resolution: `${canvas.width}×${canvas.height}`,
  }, dt, refreshText);
}
requestAnimationFrame(frame);

new ResizeObserver(() => (needsResize = true)).observe(world.renderer.domElement);

async function keepAwake(): Promise<void> {
  try {
    await navigator.wakeLock?.request('screen');
  } catch {
    // Refused in Low Power Mode or before the first interaction; the next call retries.
  }
}

const pauseIfPlaying = () => {
  if (screenState === 'playing') screenState = 'paused';
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void keepAwake();
  else pauseIfPlaying();
});
window.addEventListener('gamepadconnected', () => void keepAwake());
window.addEventListener('gamepaddisconnected', pauseIfPlaying);
// Any touch or key may start or resume audio; iOS suspends it after calls and app switches.
for (const type of ['pointerup', 'touchend', 'keydown'] as const) {
  window.addEventListener(type, () => {
    sound.unlock();
    void keepAwake();
  });
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker:', e));
}
if (import.meta.env.MODE === 'e2e') Object.assign(window, { battle: () => battle });
