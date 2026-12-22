declare const __VERSION__: string;
import './ui/style.css';
import { setRightBumper, usesRightBumper } from './input/layout';
import { WebGLRenderer } from 'three';
import { Sound } from './audio/Sound';
import { BOOT, DROP, FLYOVER, INTRO, TOUCHDOWN, drop, flyover, orbit, type Shot } from './gfx/cinema';
import { Filter, type Vision } from './gfx/Filter';
import { Hangar } from './gfx/Hangar';
import { World, type UnitView } from './gfx/World';
import { setLanguage, t } from './i18n';
import { Btn } from './input/gamepad';
import { InputManager, type InputFrame } from './input/InputManager';
import { Battle, NO_INPUT, type BattleEvent, type PlayerInput, type Projectile } from './sim/battle';
import { DIFFICULTIES, parseSave, settle } from './sim/campaign';
import { CHASSIS } from './sim/chassis';
import type { MechState } from './sim/mech';
import type { Loadout } from './sim/loadout';
import { MISSIONS, createArena, wingmanLoadout, type MissionId } from './sim/missions';
import { along } from './sim/vec';
import { alive, condition } from './sim/unit';
import { FrameStats } from './ui/FrameStats';
import { Hud } from './ui/Hud';
import { Menus } from './ui/Menus';
import { SENSITIVITIES, parseSettings } from './ui/settings';
import { applyFullScreenHeight } from './ui/viewport';

const STEP = 1 / 60;
/** Time after the end of a battle before the result appears. */
const OUTRO = 7;
const SAVE_KEY = 'iron-vanguard-save';
const SETTINGS_KEY = 'iron-vanguard-settings';

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing: the game still works, progress is just not kept.
  }
};

applyFullScreenHeight();
const app = document.querySelector<HTMLElement>('#app')!;
const ui = document.querySelector<HTMLElement>('#ui')!;
const renderer = new WebGLRenderer({ canvas: document.querySelector<HTMLCanvasElement>('#view')!, antialias: true, powerPreference: 'high-performance' });
renderer.info.autoReset = false;
const filter = new Filter();
const hangar = new Hangar(renderer, filter);
const input = new InputManager();
const sound = new Sound();
const stats = new FrameStats();
/** The last second, for the display */
const recent = new FrameStats(1000);
let shownFps = 0;
/** The last battle since the resolution last changed */
const settled = new FrameStats(60_000);
/** The whole of the last battle */
let fight = new FrameStats(Infinity);
const hud = new Hud(app);
app.append(ui);

const save = parseSave(read(SAVE_KEY));
const settings = parseSettings(read(SETTINGS_KEY));

type Stage = 'menu' | 'loading' | 'intro' | 'fight' | 'outro';
interface Session {
  battle: Battle;
  world: World;
  mission: MissionId;
  stage: 'intro' | 'fight' | 'outro';
  paused: boolean;
  /** Seconds in the current stage. */
  clock: number;
  /** States at the previous simulation step, for smooth motion between steps. */
  before: Map<number, MechState>;
}
let session: Session | null = null;
let stage: Stage = 'menu';
let diagnostics = false;
/** Last results for the report. */
const history: string[] = [];

const menus = new Menus(ui, {
  save, settings,
  store() {
    write(SAVE_KEY, save);
    write(SETTINGS_KEY, settings);
    applySettings();
  },
  launch: (id, loadout) => void launch(id, loadout),
  resume,
  leave() {
    if (session) close(session.battle.phase === 'fighting');
  },
  click: (kind) => sound.click(kind),
  resolution: () => `${renderer.domElement.width}×${renderer.domElement.height}`,
  sample: () => sound.sample(),
  report,
});

function applySettings(): void {
  setLanguage(settings.language);
  document.documentElement.lang = settings.language;
  input.sensitivity = SENSITIVITIES[settings.sensitivity]!;
  input.invert = settings.invert;
  setRightBumper(settings.rightBumper);
  input.vibration = settings.vibration;
  if (session) session.battle.assist = settings.assist;
  sound.musicOn = settings.music;
  sound.voiceOn = settings.voice;
  sound.computerVoice = settings.computer;
  filter.crt = settings.crt;
  app.classList.toggle('crt', settings.crt);
  if (settings.quality !== 0) scale = 1;
  needsResize = true;
  needsResize = true;
}

let cruise: number | null = null;

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));

/** `trial` is a mech to try out instead of the chosen one. */
async function launch(id: MissionId, trial?: Loadout): Promise<void> {
  if (stage === 'loading') return;
  session?.world.dispose();
  session = null;
  stage = 'loading';
  hud.clear();
  menus.open('loading');
  sound.silence();
  sound.setMusic('off');
  // Let the loading screen appear before the heavy work.
  await nextFrame();
  await nextFrame();
  const mission = MISSIONS[id];
  const loadout = trial ?? save.loadouts[save.current];
  const arena = createArena(mission);
  const battle = new Battle({
    arena, loadout: structuredClone(loadout), start: mission.start, heading: mission.heading, script: mission.script(),
    enemyPower: DIFFICULTIES[save.difficulty]!.power, seed: Date.now() % 1e9, assist: settings.assist,
  });
  const wing = settings.wingman || id === 'training' ? wingmanLoadout(mission) : null;
  if (wing) {
    const u = battle.addMech(0, wing, { x: mission.start.x + 18, z: mission.start.z + 14 }, { skill: 0.5, name: 'Wingman' });
    u.ai!.leader = battle.player;
    u.mech.heading = mission.heading;
  }
  const world = new World(renderer, arena, mission, loadout.chassis, filter);
  session = { battle, world, mission: id, stage: settings.intro && id !== 'range' ? 'intro' : 'fight', paused: false, clock: 0, before: new Map() };
  world.resize(renderer.domElement.clientWidth / Math.max(1, renderer.domElement.clientHeight));
  hud.reset();
  await world.prepare();
  stage = session.stage;
  if (stage === 'fight') begin(session);
  menus.open('none');
  sound.setMusic('battle');
  stats.reset();
  fight = new FrameStats(Infinity);
  settled.reset();
  slow = 0;
  cruise = null;
}

function begin(s: Session): void {
  s.stage = stage = 'fight';
  s.clock = 0;
  s.world.setDropship(null);
  Object.assign(s.battle.player.mech, MISSIONS[s.mission].start);
  s.battle.player.mech.y = s.battle.arena.terrain.height(s.battle.player.mech.x, s.battle.player.mech.z);
  s.battle.player.mech.airborne = false;
}

function pause(): void {
  if (!session || session.paused || stage === 'loading') return;
  session.paused = true;
  menus.open('pause');
}
function resume(): void {
  if (!session) return;
  session.paused = false;
  menus.open('none');
}

function close(abandoned: boolean): void {
  const s = session!;
  const { battle } = s;
  if (s.mission === 'range') {
    // Nothing is paid or repaired; straight back to where the mech was built.
    s.world.dispose();
    session = null;
    stage = 'menu';
    hud.clear();
    sound.silence();
    sound.setMusic('menu');
    menus.backFromRange(battle.weaponReport());
    return;
  }
  if (abandoned) battle.finish('lost');
  const mission = MISSIONS[s.mission];
  const settlement = settle(save, mission, battle);
  write(SAVE_KEY, save);
  const time = `${Math.floor(battle.time / 60)}:${String(Math.floor(battle.time % 60)).padStart(2, '0')}`;
  const line = t('{0}, {1}, {2} kills, mech condition {3} %, {4} shutdowns', t(abandoned ? 'abandoned' : settlement.won ? 'victory' : 'defeat'), time, battle.record.kills, Math.round(condition(battle.player) * 100), battle.record.shutdowns);
  history.push(`${mission.name} (${DIFFICULTIES[save.difficulty]!.name}, ${CHASSIS[battle.player.chassis.id as keyof typeof CHASSIS].name}${mission.wingman && !battle.units.some((u) => u.team === 0 && !u.player) ? ', solo' : ''}): ${line}; ${battle.accuracy()}`);
  s.world.dispose();
  session = null;
  stage = 'menu';
  hud.clear();
  sound.silence();
  sound.setMusic(settlement.won ? 'won' : 'lost');
  menus.showResult(settlement, line, battle.weaponReport());
}

let frameInfo = { fps: 0, low: 0, seconds: 0 };
function report(): string {
  const { pad } = input;
  const canvas = renderer.domElement;
  const whole = fight.summary();
  const steady = settled.summary();
  return [
    `Iron Vanguard ${__VERSION__}`,
    `UA: ${navigator.userAgent}`,
    `Home screen app: ${matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone ? 'yes' : 'no'}`,
    `Last battle: ${whole.fps.toFixed(1)} fps, 1% low ${whole.low.toFixed(1)} (${whole.seconds.toFixed(0)} s), lowest resolution ${Math.round(lowest * 100)} %`,
    `Steady: ${steady.fps.toFixed(1)} fps, 1% low ${steady.low.toFixed(1)} (last ${steady.seconds.toFixed(0)} s at ${Math.round(share() * 100)} %)`,
    `Scene: ${drawn.calls} draw calls, ${drawn.triangles} triangles, ${canvas.width}×${canvas.height}${settings.crt ? ', CRT' : ''}`,
    `Screen: ${screen.width}×${screen.height}, window ${innerWidth}×${innerHeight}`,
    `Controller: ${pad ? `${pad.id}, mapping ${pad.mapping || 'non-standard'}, ${pad.buttons.length} buttons, axes ${pad.axes.map((v) => v.toFixed(1)).join(' ')}` : 'not connected'}, pressed so far: ${[...input.seen].sort((x, y) => x - y).join(' ') || 'none'}`,
    `Sound: ${sound.running ? 'running' : 'not running'}`,
    ...(history.length ? history.slice(-8) : ['No finished mission yet']),
  ].join('\n');
}

// ---- Resolution --------------------------------------------------------------------------------

let needsResize = true;
/** Share of the full resolution; lowered automatically when the device cannot keep up. */
let scale = 1;
const share = () => (settings.quality === 2 ? 0.7 : scale);
let lowest = 1;
let slow = 0;
let insets = { left: 0, right: 0, top: 0, bottom: 0 };

function resize(): void {
  const { clientWidth: w, clientHeight: h } = renderer.domElement;
  if (w === 0 || h === 0) return;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * share());
  renderer.setSize(w, h, false);
  session?.world.resize(w / h);
  const style = getComputedStyle(ui);
  const px = (v: string) => Number.parseFloat(v) || 0;
  insets = { left: px(style.left), right: px(style.right), top: px(style.top), bottom: px(style.bottom) };
  hud.resize(insets);
}

function adapt(dt: number, elapsed: number): void {
  if (settings.quality !== 0 || stage !== 'fight' || session?.paused) return;
  // Count time spent below about 50 frames per second.
  slow = Math.max(0, slow + (elapsed > 20 ? dt : -dt * 0.4));
  if (slow < 2.5 || scale <= 0.6) return;
  slow = 0;
  scale = Math.max(0.6, scale - 0.1);
  lowest = Math.min(lowest, scale);
  settled.reset();
  needsResize = true;
}

// ---- Frame -------------------------------------------------------------------------------------

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function interpolate(a: MechState, b: MechState, t: number): MechState {
  const m = { ...b };
  for (const k of ['x', 'y', 'z', 'heading', 'torsoYaw', 'torsoPitch', 'speed', 'cycle'] as const) m[k] = mix(a[k], b[k], t);
  return m;
}

function buttons({ pressed, tapped, held, move, player }: InputFrame): void {
  const s = session;
  if (stage === 'loading') return;
  if ((!s || s.paused) && menus.page === 'controls') {
    // Every other button only lights up on the picture.
    menus.lightUp(input.down, input.pad?.axes ?? []);
    if (pressed.has(Btn.Menu)) menus.back();
    return;
  }
  if (!s || s.paused) {
    if (move) menus.move(move);
    if (pressed.has(Btn.A)) menus.confirm();
    else if (pressed.has(Btn.LT) || pressed.has(Btn.LB)) menus.shoulder(-1);
    else if (pressed.has(Btn.RT) || pressed.has(Btn.RB)) menus.shoulder(1);
    else if (pressed.has(Btn.Menu) && s) resume();
    else for (const b of pressed) menus.other(b);
    return;
  }
  if (pressed.has(Btn.Menu)) {
    pause();
    return;
  }
  if (held.has(Btn.View)) diagnostics = !diagnostics;
  if (stage === 'intro') {
    if (pressed.has(Btn.A)) skip();
    return;
  }
  if (stage === 'outro') {
    if (pressed.has(Btn.A) && s.clock > 2) close(false);
    return;
  }
  const { battle } = s;
  if (tapped.has(Btn.Y)) battle.cameraMode = battle.cameraMode === 'chase' ? 'cockpit' : 'chase';
  if (held.has(Btn.Y)) battle.activate();
  if (tapped.has(Btn.X)) battle.selectTarget();
  if (held.has(Btn.X)) battle.selectNearest();
  if (tapped.has(Btn.L3)) {
    s.world.nextZoom();
    sound.click('ok');
  }
  if (held.has(Btn.L3)) {
    cruise = cruise === null ? player.controls.throttle || battle.player.mech.speed / (battle.player.mobility.maxSpeed || 1) : null;
    sound.click('ok');
  }
  if (tapped.has(Btn.View)) {
    s.world.vision = ((s.world.vision + 1) % 3) as Vision;
    sound.click('ok');
  }
  if (pressed.has(Btn.Up)) battle.command('attack');
  if (pressed.has(Btn.Down)) battle.command('follow');
  // Without the right bumper a long press releases coolant.
  if ((usesRightBumper() ? pressed : tapped).has(Btn.Left)) battle.command('hold');
  if (tapped.has(Btn.Right)) battle.command('free');
  if (held.has(Btn.Right)) battle.toggleSilent();
}

/** Jump over the camera shots straight into the cockpit. */
function skip(): void {
  if (session?.stage === 'intro' && session.clock < FLYOVER + DROP) session.clock = FLYOVER + DROP;
}

let landed = false;
/** Camera of the opening; also moves the mech and the dropship. */
function direct(s: Session, dt: number): Shot | null {
  const { battle, world } = s;
  const mission = MISSIONS[s.mission];
  const { mech, chassis } = battle.player;
  const time = s.clock;
  if (time < FLYOVER) {
    landed = false;
    // Out of sight until the dropship brings it.
    mech.y = -500;
    return flyover(battle.arena, mission, battle.objectives[0]?.marker ?? null, time);
  }
  const ground = battle.arena.terrain.height(mission.start.x, mission.start.z);
  if (time < FLYOVER + DROP) {
    const shot = drop(battle.arena, mission, chassis.height, time - FLYOVER);
    Object.assign(mech, { x: shot.mech.x, y: ground + shot.mech.y, z: shot.mech.z });
    mech.airborne = shot.mech.y > 0.05;
    mech.vy = mech.airborne ? -9 : 0;
    world.setDropship(shot.ship, mission.heading, dt);
    if (!landed && time - FLYOVER > TOUCHDOWN) {
      landed = true;
      world.touchdown({ x: mission.start.x, y: ground + 0.5, z: mission.start.z });
      sound.impact();
    }
    return shot;
  }
  world.setDropship(null);
  Object.assign(mech, { x: mission.start.x, y: ground, z: mission.start.z });
  mech.airborne = false;
  return null;
}

const drawn = { calls: 0, triangles: 0 };
let last = performance.now();
let accumulator = 0;
let lastText = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const elapsed = Math.max(0, now - last);
  last = now;
  // A long gap means the app was in the background, not that rendering was slow.
  if (elapsed > 1000) {
    stats.reset();
    recent.reset();
  }
  else if (elapsed > 0) {
    stats.add(elapsed);
    recent.add(elapsed);
    if (stage === 'fight' && !session?.paused) {
      fight.add(elapsed);
      settled.add(elapsed);
    }
  }
  const dt = Math.min(elapsed / 1000, 0.1);

  const polled = input.poll(now);
  const { player } = polled;
  buttons(polled);
  if (now - lastText > 200) {
    lastText = now;
    frameInfo = stats.summary();
    shownFps = recent.summary().fps;
    // Polled, because iOS does not reliably announce the final size after a rotation.
    applyFullScreenHeight();
  }
  // Resizing clears the canvas, so do it right before drawing.
  if (needsResize) {
    needsResize = false;
    resize();
  }
  renderer.info.reset();
  if (session && stage !== 'loading') play(session, player, dt);
  else {
    if (stage === 'menu') {
      hangar.show(menus.shown);
      hangar.turn((polled.look[0] + menus.turning * 0.7) * dt * 2.6 + menus.drag.x * 0.011, polled.look[1] * dt * 1.4 + menus.drag.y * 0.006);
      menus.drag.x = menus.drag.y = 0;
      const { clientWidth: w, clientHeight: h } = renderer.domElement;
      hangar.render(dt, w / Math.max(1, h), menus.workshop ? (insets.left + (w - insets.left - insets.right) * 0.178) / Math.max(1, w) : null);
    }
    sound.update(null, false, 0, dt);
  }
  adapt(dt, elapsed);
  drawn.calls = renderer.info.render.calls;
  drawn.triangles = renderer.info.render.triangles;
}

function play(s: Session, pad: PlayerInput, dt: number): void {
  const { battle, world } = s;
  const running = !s.paused;
  const step = running ? dt : 0;
  s.clock += step;
  let control = NO_INPUT;
  if (s.stage === 'fight') {
    // Aim more slowly while zoomed in.
    const slowed = world.zoom ? 1.28 / world.zoom : 1;
    // A clear pull against the direction of travel, or a full push, ends the cruise control.
    const { throttle } = pad.controls;
    if (cruise !== null && (throttle * cruise < -0.09 || Math.abs(throttle) > 0.97)) cruise = null;
    control = { ...pad, controls: { ...pad.controls, throttle: cruise ?? throttle, torsoYaw: pad.controls.torsoYaw * slowed, torsoPitch: pad.controls.torsoPitch * slowed } };
  }

  battle.precise = world.zoom > 0;
  const events: BattleEvent[] = [];
  if (running && s.stage !== 'intro') accumulator += dt;
  while (accumulator >= STEP) {
    s.before = new Map(battle.units.map((u) => [u.id, { ...u.mech }]));
    battle.step(control, STEP);
    events.push(...battle.takeEvents());
    accumulator -= STEP;
  }
  let shot: Shot | null = null;
  if (s.stage === 'intro') {
    const before = s.clock - step;
    shot = direct(s, step);
    if (before < FLYOVER + DROP && s.clock >= FLYOVER + DROP) {
      sound.power();
      sound.say('Reactor online. Sensors online. Weapons online. All systems nominal.');
    }
    if (s.clock >= INTRO) begin(s);
  } else if (s.stage === 'fight' && battle.phase !== 'fighting') {
    s.stage = stage = 'outro';
    s.clock = 0;
    world.zoom = 0;
    sound.setMusic(battle.phase === 'won' ? 'won' : 'lost');
    sound.say(battle.phase === 'won' ? 'Mission complete' : 'Critical damage', 'computer', true);
  }
  if (s.stage === 'outro') {
    if (s.clock > 1.5 || !alive(battle.player)) shot = orbit(battle.arena, battle.player, s.clock);
    if (s.clock > OUTRO) {
      close(false);
      return;
    }
  }

  const part = accumulator / STEP;
  const intro = s.stage === 'intro';
  const views: UnitView[] = battle.units.map((unit) => ({ unit, mech: intro ? unit.mech : interpolate(s.before.get(unit.id) ?? unit.mech, unit.mech, part) }));
  const projectiles: Projectile[] = battle.projectiles.map((p) => ({ ...p, ...along(p, p.dir, -p.spec.speed * STEP * (1 - part)) }));
  world.handle(events, battle.player);
  const { player } = battle;
  const booted = intro ? Math.min(1, Math.max(0, (s.clock - FLYOVER - DROP) / (BOOT * 0.6))) : 1;
  const power = booted * (player.shutdown ? 0.25 : 1);
  world.render(battle, views, projectiles, battle.cameraMode, {
    throttle: control.controls.throttle, turn: control.controls.turn + control.controls.torsoYaw, pitch: control.controls.torsoPitch,
    hot: player.heat > player.heatCap * 0.8 || player.shutdown, power,
  }, shot, step);
  const cabin = !shot && battle.cameraMode === 'cockpit' ? world.cabin : { x: 0, y: 0, angle: 0 };
  hud.cabin = cabin;
  if (hud.picture && !shot && player.target && alive(player.target)) world.picture(player.target, player, hud.swayed(hud.picture));

  sound.handle(events, player.mech);
  if (running) shake(events, battle);
  const engines = intro && s.clock > FLYOVER && s.clock < FLYOVER + DROP ? Math.max(0.15, 1 - Math.max(0, s.clock - FLYOVER - TOUCHDOWN) / 3.5) : 0;
  sound.update(battle, running && s.stage === 'fight', running ? engines : 0, dt);
  hud.handle(events, player);
  hud.draw({
    battle, mission: MISSIONS[s.mission], project: (p, lens) => world.project(p, lens), intro: intro ? s.clock : null, outro: s.stage === 'outro' ? s.clock : null,
    power, zoom: world.zoomed ? world.zoom : 0, vision: world.vision, cruise: cruise !== null, paused: s.paused,
    speed: settings.fps ? { fps: shownFps, scale: share() } : null,
    diagnostics: diagnostics ? [`${frameInfo.fps.toFixed(1)} fps, 1 % min ${frameInfo.low.toFixed(1)}`, `${drawn.calls} calls, ${drawn.triangles} △`, `${renderer.domElement.width}×${renderer.domElement.height}`] : null,
  }, step);
}

/** Vibration of the controller. */
function shake(events: readonly BattleEvent[], { player }: Battle): void {
  for (const e of events) {
    if (e.type === 'impact' && e.target === player) input.rumble(0.25 + e.spec.damage * 0.04, 130);
    else if (e.type === 'fire' && e.unit === player) input.rumble(e.spec.shot === 'shell' || e.spec.shot === 'slug' ? 0.2 + e.spec.damage * 0.03 : e.spec.shot === 'bullet' ? 0.15 : 0.25, 80);
    else if (e.type === 'land' && e.unit === player) input.rumble(Math.min(1, e.speed * 0.08), 220);
    else if (e.type === 'step' && e.unit === player) input.rumble(0.04 + player.chassis.tons * 0.0012, 45);
    else if (e.type === 'destroyed') input.rumble(e.unit === player ? 1 : 0.4, 350);
  }
}

applySettings();
menus.open('title');
sound.setMusic('menu');
requestAnimationFrame(frame);
new ResizeObserver(() => (needsResize = true)).observe(renderer.domElement);

async function keepAwake(): Promise<void> {
  try {
    await navigator.wakeLock?.request('screen');
  } catch {
    // Refused in Low Power Mode or before the first interaction; the next call retries.
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void keepAwake();
  else pause();
});
window.addEventListener('gamepadconnected', () => void keepAwake());
window.addEventListener('gamepaddisconnected', pause);
app.addEventListener('click', skip);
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
if (import.meta.env.MODE === 'e2e') Object.assign(window, { game: () => ({ hud, session, stage, save, settings, menus, sound, frameInfo }) });
