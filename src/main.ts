import './ui/style.css';
import { WebGLRenderer } from 'three';
import { Sound } from './audio/Sound';
import { BOOT, DROP, FLYOVER, INTRO, TOUCHDOWN, drop, flyover, orbit, type Shot } from './gfx/cinema';
import { Crt } from './gfx/Crt';
import { Hangar } from './gfx/Hangar';
import { World, type UnitView } from './gfx/World';
import { Btn } from './input/gamepad';
import { InputManager } from './input/InputManager';
import { Battle, NO_INPUT, type BattleEvent, type PlayerInput, type Projectile } from './sim/battle';
import { DIFFICULTIES, parseSave, settle } from './sim/campaign';
import { CHASSIS } from './sim/chassis';
import type { MechState } from './sim/mech';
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
const crt = new Crt();
const hangar = new Hangar(renderer, crt);
const input = new InputManager();
const sound = new Sound();
const stats = new FrameStats();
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
  launch: (id) => void launch(id),
  resume,
  leave() {
    if (session) close(session.battle.phase === 'fighting');
  },
  click: (kind) => sound.click(kind),
  report,
});

function applySettings(): void {
  input.sensitivity = SENSITIVITIES[settings.sensitivity]!;
  input.invert = settings.invert;
  sound.musicOn = settings.music;
  sound.voiceOn = settings.voice;
  crt.on = settings.crt;
  app.classList.toggle('crt', settings.crt);
  if (settings.quality !== 0) scale = 1;
  needsResize = true;
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));

async function launch(id: MissionId): Promise<void> {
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
  const loadout = save.loadouts[save.current];
  const arena = createArena(mission);
  const battle = new Battle({
    arena, loadout: structuredClone(loadout), start: mission.start, heading: mission.heading, script: mission.script(),
    enemyPower: DIFFICULTIES[save.difficulty]!.power, seed: Date.now() % 1e9,
  });
  const wing = wingmanLoadout(mission);
  if (wing) {
    const u = battle.addMech(0, wing, { x: mission.start.x + 18, z: mission.start.z + 14 }, { skill: 0.5, name: 'Wingman' });
    u.ai!.leader = battle.player;
    u.mech.heading = mission.heading;
  }
  const world = new World(renderer, arena, mission, save.current, crt);
  session = { battle, world, mission: id, stage: settings.intro ? 'intro' : 'fight', paused: false, clock: 0, before: new Map() };
  world.resize(renderer.domElement.clientWidth / Math.max(1, renderer.domElement.clientHeight));
  hud.reset();
  await world.prepare();
  stage = session.stage;
  if (stage === 'fight') begin(session);
  menus.open('none');
  sound.setMusic('battle');
  stats.reset();
  slow = 0;
}

function begin(s: Session): void {
  s.stage = stage = 'fight';
  s.clock = 0;
  s.world.setDropship(null);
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
  if (abandoned) battle.finish('lost');
  const mission = MISSIONS[s.mission];
  const settlement = settle(save, mission, battle);
  write(SAVE_KEY, save);
  const time = `${Math.floor(battle.time / 60)}:${String(Math.floor(battle.time % 60)).padStart(2, '0')}`;
  const line = `${abandoned ? 'ukončená' : settlement.won ? 'výhra' : 'prehra'}, ${time}, zničení ${battle.record.kills}, stav mecha ${Math.round(condition(battle.player) * 100)} %, vypnutia ${battle.record.shutdowns}`;
  history.push(`${mission.name} (${DIFFICULTIES[save.difficulty]!.name}, ${CHASSIS[battle.player.chassis.id as keyof typeof CHASSIS].name}): ${line}; ${battle.accuracy()}`);
  s.world.dispose();
  session = null;
  stage = 'menu';
  hud.clear();
  sound.silence();
  sound.setMusic(settlement.won ? 'won' : 'lost');
  menus.showResult(settlement, line);
}

let frameInfo = { fps: 0, low: 0, seconds: 0 };
function report(): string {
  const { pad } = input;
  const canvas = renderer.domElement;
  return [
    'Iron Vanguard, fáza 2',
    `UA: ${navigator.userAgent}`,
    `Z plochy: ${matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone ? 'áno' : 'nie'}`,
    `Výkon: ${frameInfo.fps.toFixed(1)} fps, 1 % min ${frameInfo.low.toFixed(1)} (${frameInfo.seconds.toFixed(0)} s), najnižšia ostrosť ${Math.round(lowest * 100)} %`,
    `Scéna: ${drawn.calls} draw calls, ${drawn.triangles} trojuholníkov, ${canvas.width}×${canvas.height}${settings.crt ? ', CRT' : ''}`,
    `Displej: ${screen.width}×${screen.height}, okno ${innerWidth}×${innerHeight}`,
    `Ovládač: ${pad ? `${pad.id}, mapovanie ${pad.mapping || 'neštandardné'}` : 'nepripojený'}`,
    `Zvuk: ${sound.running ? 'beží' : 'nebeží'}`,
    ...(history.length ? history.slice(-8) : ['Zatiaľ žiadna dohraná misia']),
  ].join('\n');
}

// ---- Resolution --------------------------------------------------------------------------------

let needsResize = true;
/** Share of the full resolution; lowered automatically when the device cannot keep up. */
let scale = 1;
let lowest = 1;
let slow = 0;
let insets = { left: 0, right: 0, top: 0, bottom: 0 };

function resize(): void {
  const { clientWidth: w, clientHeight: h } = renderer.domElement;
  if (w === 0 || h === 0) return;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * (settings.quality === 2 ? 0.7 : scale));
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
  needsResize = true;
}

// ---- Frame -------------------------------------------------------------------------------------

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function interpolate(a: MechState, b: MechState, t: number): MechState {
  const m = { ...b };
  for (const k of ['x', 'y', 'z', 'heading', 'torsoYaw', 'torsoPitch', 'speed', 'cycle'] as const) m[k] = mix(a[k], b[k], t);
  return m;
}

function buttons(pressed: Set<number>, move: ReturnType<InputManager['poll']>['move']): void {
  const s = session;
  if (stage === 'loading') return;
  if (!s || s.paused) {
    if (move) menus.move(move);
    if (pressed.has(Btn.A)) menus.confirm();
    else if (pressed.has(Btn.B)) menus.back();
    else if (pressed.has(Btn.X)) menus.extra();
    else if (pressed.has(Btn.LB)) menus.shoulder(-1);
    else if (pressed.has(Btn.RB)) menus.shoulder(1);
    else if (pressed.has(Btn.Menu) && s) resume();
    return;
  }
  if (pressed.has(Btn.Menu)) {
    pause();
    return;
  }
  if (pressed.has(Btn.View)) diagnostics = !diagnostics;
  if (stage === 'intro') {
    if (pressed.has(Btn.A)) skip();
    return;
  }
  if (stage === 'outro') {
    if (pressed.has(Btn.A) && s.clock > 2) close(false);
    return;
  }
  const { battle } = s;
  if (pressed.has(Btn.Y)) battle.cameraMode = battle.cameraMode === 'chase' ? 'cockpit' : 'chase';
  if (pressed.has(Btn.X)) battle.selectTarget();
  if (pressed.has(Btn.L3)) s.world.zoom = !s.world.zoom;
  if (pressed.has(Btn.Up)) battle.command('attack');
  if (pressed.has(Btn.Down)) battle.command('follow');
  if (pressed.has(Btn.Left)) battle.command('hold');
  if (pressed.has(Btn.Right)) battle.command('free');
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
  const t = s.clock;
  if (t < FLYOVER) {
    landed = false;
    mech.y = battle.arena.terrain.height(mission.start.x, mission.start.z) + 300;
    return flyover(battle.arena, mission, battle.objectives[0]?.marker ?? null, t);
  }
  const ground = battle.arena.terrain.height(mission.start.x, mission.start.z);
  if (t < FLYOVER + DROP) {
    const shot = drop(battle.arena, mission, chassis.height, t - FLYOVER);
    mech.y = ground + shot.mech;
    mech.airborne = shot.mech > 0.05;
    mech.vy = mech.airborne ? -9 : 0;
    world.setDropship(shot.ship, mission.heading, dt);
    if (!landed && t - FLYOVER > TOUCHDOWN) {
      landed = true;
      world.touchdown({ x: mission.start.x, y: ground + 0.5, z: mission.start.z });
      sound.impact();
    }
    return shot;
  }
  world.setDropship(null);
  mech.y = ground;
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
  if (elapsed > 1000) stats.reset();
  else if (elapsed > 0) stats.add(elapsed);
  const dt = Math.min(elapsed / 1000, 0.1);

  const { player, pressed, move } = input.poll(now);
  buttons(pressed, move);
  if (now - lastText > 200) {
    lastText = now;
    frameInfo = stats.summary();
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
      hangar.show(menus.loadout);
      const { clientWidth: w, clientHeight: h } = renderer.domElement;
      hangar.render(dt, w / Math.max(1, h), menus.workshop);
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
    const slowed = world.zoom ? 0.4 : 1;
    control = { ...pad, controls: { ...pad.controls, torsoYaw: pad.controls.torsoYaw * slowed, torsoPitch: pad.controls.torsoPitch * slowed } };
  }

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
      sound.say('Reaktor beží. Senzory aktívne. Zbrane nabité. Všetky systémy pripravené.', true);
    }
    if (s.clock >= INTRO) begin(s);
  } else if (s.stage === 'fight' && battle.phase !== 'fighting') {
    s.stage = stage = 'outro';
    s.clock = 0;
    world.zoom = false;
    sound.setMusic(battle.phase === 'won' ? 'won' : 'lost');
    sound.say(battle.phase === 'won' ? 'Misia splnená' : 'Kritické poškodenie');
  }
  if (s.stage === 'outro') {
    if (s.clock > 1.5 || !alive(battle.player)) shot = orbit(battle.arena, battle.player, s.clock);
    if (s.clock > OUTRO) {
      close(false);
      return;
    }
  }

  const t = accumulator / STEP;
  const intro = s.stage === 'intro';
  const views: UnitView[] = battle.units.map((unit) => ({ unit, mech: intro ? unit.mech : interpolate(s.before.get(unit.id) ?? unit.mech, unit.mech, t) }));
  const projectiles: Projectile[] = battle.projectiles.map((p) => ({ ...p, ...along(p, p.dir, -p.spec.speed * STEP * (1 - t)) }));
  world.handle(events, battle.player);
  const { player } = battle;
  const booted = intro ? Math.min(1, Math.max(0, (s.clock - FLYOVER - DROP) / (BOOT * 0.6))) : 1;
  const power = booted * (player.shutdown ? 0.25 : 1);
  world.render(battle, views, projectiles, battle.cameraMode, {
    throttle: control.controls.throttle, turn: control.controls.turn + control.controls.torsoYaw, pitch: control.controls.torsoPitch,
    hot: player.heat > player.heatCap * 0.8 || player.shutdown, power,
  }, shot, step);

  sound.handle(events, player.mech);
  const engines = intro && s.clock > FLYOVER && s.clock < FLYOVER + DROP ? Math.max(0.15, 1 - Math.max(0, s.clock - FLYOVER - TOUCHDOWN) / 3.5) : 0;
  sound.update(battle, running && s.stage === 'fight', running ? engines : 0, dt);
  hud.handle(events, player);
  hud.draw({
    battle, mission: MISSIONS[s.mission], project: (p) => world.project(p), intro: intro ? s.clock : null, outro: s.stage === 'outro' ? s.clock : null,
    power, zoom: world.zoom, paused: s.paused,
    diagnostics: diagnostics ? [`${frameInfo.fps.toFixed(1)} fps, 1 % min ${frameInfo.low.toFixed(1)}`, `${drawn.calls} volaní, ${drawn.triangles} △`, `${renderer.domElement.width}×${renderer.domElement.height}`] : null,
  }, step);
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
if (import.meta.env.MODE === 'e2e') Object.assign(window, { game: () => ({ session, stage, save, settings, menus, frameInfo }) });
