import './ui/style.css';
import { setButton, setRightBumper } from './input/layout';
import { SET_NAMES } from './sim/sets';
import { assign, isSupport, slotsOf, supportsOf, toolsOf, type ToolId } from './sim/tools';
import { pointed } from './ui/wheel';
import { WebGLRenderer } from 'three';
import { Sound } from './audio/Sound';
import { BOOT, DROP, FLYOVER, INTRO, LOCKED, REPORTS, TOUCHDOWN, arrival, orbit, rise, type Shot, overhead } from './gfx/cinema';
import { Filter, type Vision } from './gfx/Filter';
import { Gallery } from './gfx/Gallery';
import { Hangar } from './gfx/Hangar';
import { World, type UnitView } from './gfx/World';
import { setLanguage, t } from './i18n';
import { Btn } from './input/gamepad';
import { InputManager, type InputFrame } from './input/InputManager';
import { Battle, NO_INPUT, type BattleEvent, type PlayerInput, type Projectile } from './sim/battle';
import { ALL_MECHS, DIFFICULTIES, ownAll, parseSave, settle } from './sim/campaign';
import type { Checkpoint } from './sim/checkpoint';
import { CHASSIS, type ChassisId } from './sim/chassis';
import type { MechState } from './sim/mech';
import { challenge } from './sim/sparring';
import { defaultLoadout, type Loadout } from './sim/loadout';
import { BOMBS, SUPPORT_CHARGES, type SupportId } from './sim/abilities';
import { MISSIONS, createArena, type MissionId } from './sim/missions';
import { companions, deploy, going, pressure, usual } from './sim/squad';
import { along, bearing, distance2d, type Vec2 } from './sim/vec';
import { levelFor } from './sim/tactics';
import { alive, condition } from './sim/unit';
import { Benchmark, lines, verdicts, type Load } from './ui/Benchmark';
import { populate, sustain } from './sim/crowd';
import { chapters } from './sim/journal';
import { FrameStats } from './ui/FrameStats';
import { openLog, pressLog, type LogView } from './ui/MissionLog';
import { Hud } from './ui/Hud';
import { COMMAND_PACE, glide, openCommand, pressCommand, type CommandView, type Flight } from './ui/command';
import { Menus } from './ui/Menus';
import { Resolution } from './ui/Resolution';
import { SENSITIVITIES, parseSettings } from './ui/settings';
import { applyFullScreenHeight } from './ui/viewport';
import { VERSION } from './version';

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
const gallery = new Gallery(renderer);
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
if (ALL_MECHS) ownAll(save);
const settings = parseSettings(read(SETTINGS_KEY));

type Stage = 'menu' | 'loading' | 'intro' | 'fight' | 'outro';
interface Aim extends Flight {
  kind: SupportId;
  /** Where the line of bombs begins while it is being drawn */
  from: Vec2 | null;
}
/** The line of bombs: its middle and its direction. */
function run({ x, z, view, from }: Aim): { x: number; z: number; line: number } {
  if (!from) return { x, z, line: view };
  const line = distance2d(from, { x, z }) > 7 ? bearing(from, { x, z }) : view;
  const half = ((BOMBS.count - 1) / 2) * BOMBS.spacing;
  return { x: from.x - Math.sin(line) * half, z: from.z - Math.cos(line) * half, line };
}
interface Wheel {
  /** The tool that is pointed at */
  tool: ToolId;
}
interface Session {
  battle: Battle;
  world: World;
  mission: MissionId;
  stage: 'intro' | 'fight' | 'outro';
  paused: boolean;
  /** The tactical map is open; the battle waits meanwhile. */
  map: LogView | null;
  /** Support is being aimed with the picture of a drone. */
  aim: Aim | null;
  /** The lance is commanded from above; the battle almost stands still meanwhile. */
  command: CommandView | null;
  /** The tool wheel is open; the battle goes on slowly meanwhile. */
  wheel: Wheel | null;
  /** The triggers count again once they have been let go. */
  hush: boolean;
  /** Buttons that did something on the wheel; until they are let go they do nothing else. */
  spent: Set<number>;
  /** Seconds in the current stage. */
  clock: number;
  /** The performance test instead of a mission */
  test: Benchmark | null;
  /** Where it went on after a defeat */
  from: Checkpoint | null;
  /** What the test has put into the battle */
  burden: Load | null;
  /** States at the previous simulation step, for smooth motion between steps. */
  before: Map<number, MechState>;
}
let session: Session | null = null;
let stage: Stage = 'menu';
/** The last performance test. It is stored after every part, because a phone that runs out of memory closes the game. */
const TEST_KEY = 'iron-vanguard-test';
let tested = Benchmark.parse(localStorage.getItem(TEST_KEY));
/** Last results for the report. */
const history: string[] = [];

const menus = new Menus(ui, {
  save, settings,
  store() {
    write(SAVE_KEY, save);
    write(SETTINGS_KEY, settings);
    applySettings();
  },
  launch: (id, loadout, from) => void launch(id, loadout, null, from),
  resume,
  log() {
    if (!session) return;
    resume();
    session.map = openLog();
  },
  leave() {
    if (session) close(session.battle.phase === 'fighting');
  },
  click: (kind) => sound.click(kind),
  test: () => void examineOn(new Benchmark()),
  tested: () => (tested ? { results: tested.results, verdicts: verdicts(tested) } : null),
  resolution: () => `${renderer.domElement.width}×${renderer.domElement.height}`,
  sample: () => sound.sample(),
  mechPicture: (l) => gallery.mech(l),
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
  if (settings.quality !== 0) resolution.reset(1);
  needsResize = true;
}

let cruise: number | null = null;

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));

/** `trial` is a mech to try out instead of the chosen one; `test` measures the performance on the map of the mission. */
async function launch(id: MissionId, trial?: Loadout, test: Benchmark | null = null, from?: Checkpoint): Promise<void> {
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
  const place = test?.load ? TESTS[test.load.map] : null;
  const mission = place ? { ...MISSIONS[id], size: place.size } : MISSIONS[id];
  const loadout = trial ?? save.loadouts[save.current];
  const arena = createArena(mission);
  arena.climb(0, 0);
  // The training needs its own wingman for the last lesson.
  const squad = test ? [] : id === 'training' ? usual(mission) : companions(going(save.squad, mission));
  const battle = new Battle({
    arena, loadout: structuredClone(loadout), start: place?.at ?? from ?? mission.start, heading: from?.heading ?? mission.heading, from, script: test ? { start() {}, update() {} } : mission.script(),
    enemyPower: DIFFICULTIES[save.difficulty]!.power * (mission.ease ?? 1) * pressure(mission, squad), tactics: levelFor(DIFFICULTIES[save.difficulty]!.power), seed: test ? 1 : Date.now() % 1e9, assist: settings.assist, past: { ...save.choices },
  });
  deploy(battle, mission, squad);
  battle.bumper = settings.rightBumper;
  if (id !== 'training') battle.slots = slotsOf(battle.player, save.slots?.[loadout.chassis]);
  hud.equip(loadout.chassis);
  const world = new World(renderer, arena, mission, loadout, filter, hud.screens);
  session = { battle, world, mission: id, from: from ?? null, stage: settings.intro && !from && id !== 'range' && !(id === 'proving' && trial) && !test ? 'intro' : 'fight', paused: false, map: null, aim: null, command: null, wheel: null, hush: false, spent: new Set(), clock: 0, test, burden: null, before: new Map() };
  if (from) world.ruin();
  world.resize(renderer.domElement.clientWidth / Math.max(1, renderer.domElement.clientHeight));
  hud.reset();
  await world.prepare({ unit: battle.player, mech: battle.player.mech });
  stage = session.stage;
  if (stage === 'fight') begin(session);
  resolution.reset();
  needsResize = true;
  menus.open('none');
  sound.setMusic('battle');
  stats.reset();
  fight = new FrameStats(Infinity);
  settled.reset();
  cruise = null;
  if (session.test) prepare(session, session.test);
}

function begin(s: Session): void {
  s.stage = stage = 'fight';
  s.clock = 0;
  s.world.setDropship(null);
  if (!s.test && !s.from) Object.assign(s.battle.player.mech, MISSIONS[s.mission].start);
  if (!s.from) s.battle.player.mech.y = s.battle.arena.terrain.height(s.battle.player.mech.x, s.battle.player.mech.z);
  s.battle.player.mech.airborne = false;
  s.battle.player.mech.torsoPitch = 0;
}

function pause(): void {
  if (!session || session.paused || stage === 'loading') return;
  session.paused = true;
  session.wheel = null;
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
  if (s.mission === 'range' || s.mission === 'proving' || s.test) {
    // Nothing is paid or repaired; straight back to where it was started.
    s.world.dispose();
    session = null;
    stage = 'menu';
    hud.clear();
    sound.silence();
    sound.setMusic('menu');
    if (s.test) {
      tested = s.test;
      tested.running = false;
      localStorage.setItem(TEST_KEY, tested.toString());
      needsResize = true;
      menus.open('test');
    } else if (s.mission === 'proving') menus.open('brief');
    else menus.backFromRange(battle.weaponReport());
    return;
  }
  if (abandoned) battle.finish('lost');
  const mission = MISSIONS[s.mission];
  const settlement = settle(save, mission, battle);
  write(SAVE_KEY, save);
  const time = `${Math.floor(battle.time / 60)}:${String(Math.floor(battle.time % 60)).padStart(2, '0')}`;
  const line = t('{0}, {1}, {2} kills, {5} infantry, mech condition {3} %, {4} shutdowns', t(abandoned ? 'abandoned' : settlement.won ? 'victory' : 'defeat'), time, battle.record.kills, Math.round(condition(battle.player) * 100), battle.record.shutdowns, battle.record.infantry);
  const { fatal } = battle.record;
  const end = fatal ? `${t('Destroyed')}: ${t(fatal.part)} (${t(fatal.by)}, ${t(fatal.weapon)})` : '';
  history.push(`${mission.name} (${DIFFICULTIES[save.difficulty]!.name}, ${CHASSIS[battle.player.chassis.id as keyof typeof CHASSIS].name}${mission.wingman && !battle.units.some((u) => u.team === 0 && !u.player) ? ', solo' : ''}): ${line}${end ? `; ${end}` : ''}; ${battle.accuracy()}`);
  s.world.dispose();
  session = null;
  stage = 'menu';
  hud.clear();
  sound.silence();
  sound.setMusic(settlement.won ? 'won' : 'lost');
  menus.showResult(settlement, end ? `<strong>${end}</strong><br>${line}` : line, battle.weaponReport(), chapters(battle).map((c) => (c.state === 'active' ? { ...c, state: 'failed' } : c)), settlement.won ? null : battle.checkpoint);
}

let frameInfo = { fps: 0, low: 0, seconds: 0 };
function report(): string {
  const { pad } = input;
  const canvas = renderer.domElement;
  const whole = fight.summary();
  const steady = settled.summary();
  return [
    `Iron Vanguard: ${VERSION.join(', ')}`,
    `UA: ${navigator.userAgent}`,
    `Home screen app: ${matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone ? 'yes' : 'no'}`,
    `Last battle: ${whole.fps.toFixed(1)} fps, 1% low ${whole.low.toFixed(1)} (${whole.seconds.toFixed(0)} s), lowest resolution ${Math.round(resolution.lowest * 100)} %${resolution.helped === null ? '' : resolution.helped ? ', fewer pixels helped' : ', fewer pixels did not help'}`,
    `Steady: ${steady.fps.toFixed(1)} fps, 1% low ${steady.low.toFixed(1)} (last ${steady.seconds.toFixed(0)} s at ${Math.round(share() * 100)} %)`,
    `Scene: ${drawn.calls} draw calls, ${drawn.triangles} triangles, ${canvas.width}×${canvas.height}${settings.crt ? ', CRT' : ''}`,
    `Screen: ${screen.width}×${screen.height}, window ${innerWidth}×${innerHeight}`,
    `Controller: ${pad ? `${pad.id}, mapping ${pad.mapping || 'non-standard'}, ${pad.buttons.length} buttons, axes ${pad.axes.map((v) => v.toFixed(1)).join(' ')}` : 'not connected'}, pressed so far: ${[...input.seen].sort((x, y) => x - y).join(' ') || 'none'}`,
    ...(tested ? ['Performance test:', ...lines(tested)] : []),
    `Sound: ${sound.running ? 'running' : 'not running'}`,
    ...(history.length ? history.slice(-8) : ['No finished mission yet']),
  ].join('\n');
}

// ---- Resolution --------------------------------------------------------------------------------

let needsResize = true;
const resolution = new Resolution();
/** Share of the full resolution */
const share = () => session?.test?.load?.scale ?? (settings.quality === 2 ? 0.7 : settings.quality === 1 ? 1 : resolution.scale);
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
  menus.resize(ui.clientWidth, ui.clientHeight);
}

function adapt(elapsed: number): void {
  if (settings.quality !== 0 || stage !== 'fight' || !session || session.paused || session.map || session.test || elapsed > 1000) return;
  if (!resolution.add(elapsed)) return;
  settled.reset();
  needsResize = true;
}

// ---- Performance test --------------------------------------------------------------------------

/** Where the test takes place: a crossroads in the forest, on a map four times as large as in the mission, and a street in the city */
const TESTS = {
  forest: { mission: 'timber', at: { x: 60, z: -20 }, size: 4032 },
  city: { mission: 'harbor', at: { x: 30, z: 90 }, size: 2016 },
  wild: { mission: 'wildfire', at: { x: 60, z: -20 }, size: 2016 },
} as const;

const examineOn = (test: Benchmark) => launch(TESTS[test.load!.map].mission, defaultLoadout('kondor'), test);

/** Turns the player once around during each part, so that every part shows the same view. */
function examine(s: Session, test: Benchmark, elapsed: number): void {
  const { battle, world } = s;
  const map = test.load?.map;
  if (test.add(elapsed, work, drawn)) {
    if (!test.load) return close(false);
    if (test.load.map !== map) return void examineOn(test);
    prepare(s, test);
  }
  sustain(battle);
  if (test.load) battle.arena.woods?.hold(test.load.fires ?? 0, TESTS[test.load.map].at);
  battle.player.mech.heading = test.part * Math.PI * 2;
  world.zoom = 0;
}

function prepare(s: Session, test: Benchmark): void {
  const { load, index } = test;
  if (!load) return;
  localStorage.setItem(TEST_KEY, test.toString());
  const { battle, world, burden } = s;
  const { at } = TESTS[load.map];
  if (load.trees !== (burden?.trees ?? 1) || load.shadows !== (burden?.shadows ?? true)) world.burden(load.trees, load.shadows, at);
  if (load.units !== (burden?.units ?? 0) || load.soldiers !== (burden?.soldiers ?? 0)) populate(battle, at, load.units, load.soldiers);
  s.burden = load;
  battle.objectives = [];
  battle.addObjective({ id: 'test', text: t('Performance test {0}: {1}', index + 1, t(load.name)) });
  needsResize = true;
}

// ---- Frame -------------------------------------------------------------------------------------

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function interpolate(a: MechState, b: MechState, t: number): MechState {
  const m = { ...b };
  for (const k of ['x', 'y', 'z', 'heading', 'torsoYaw', 'torsoPitch', 'speed', 'cycle'] as const) m[k] = mix(a[k], b[k], t);
  return m;
}

/** Stands for the button of the wheel among the spent ones */
const WHEEL = -1;

function buttons({ pressed, tapped, held, wheel, move, player }: InputFrame): void {
  const s = session;
  for (const b of s?.spent ?? []) {
    tapped.delete(b);
    held.delete(b);
    if (b === WHEEL ? !wheel : !input.down.has(b)) s!.spent.delete(b);
  }
  if (stage === 'loading') return;
  if ((!s || s.paused) && menus.page === 'controls') {
    // Every other button only lights up on the picture.
    menus.lightUp(input.down, input.pad?.axes ?? []);
    if (pressed.has(Btn.Menu)) menus.back();
    return;
  }
  if ((!s || s.paused) && menus.mapping) {
    // The next button that fires gets the weapon.
    if (move === 'left' || move === 'right' || pressed.has(Btn.RB)) menus.otherSet();
    else for (const b of pressed) menus.map(b);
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
  if (s.map) {
    if (pressed.has(Btn.View) || pressed.has(Btn.B) || pressed.has(Btn.A) || pressed.has(Btn.Menu)) s.map = null;
    else if (pressLog(s.map, s.battle, move, pressed.has(Btn.LB) || pressed.has(Btn.RB))) sound.click('move');
    return;
  }
  if (pressed.has(Btn.Menu)) {
    pause();
    return;
  }
  if (s.test) return;
  if (stage === 'intro') {
    if (pressed.has(Btn.A)) skip();
    return;
  }
  if (stage === 'outro') {
    if (pressed.has(Btn.A) && s.clock > 2) close(false);
    return;
  }
  const { battle } = s;
  if (s.command) {
    const answer = pressCommand(s.command, battle, pressed, input.down);
    if (answer) sound.click(answer === 'close' ? 'ok' : answer);
    if (answer === 'close') {
      s.command = null;
      s.hush = true;
    }
    return;
  }
  if (s.aim) {
    const { aim } = s;
    const kinds = supportsOf(battle.player);
    const step = Number(pressed.has(Btn.Right)) - Number(pressed.has(Btn.Left));
    if (step) {
      aim.kind = kinds[(kinds.indexOf(aim.kind) + step + kinds.length) % kinds.length]!;
      sound.click('move');
    }
    if (pressed.has(Btn.X)) {
      // From one known enemy to the next
      const near = battle.contacts.list.filter((c) => distance2d(c, battle.player.mech) < SUPPORT_CHARGES.range).sort((a, b) => a.unit.id - b.unit.id);
      const next = near[(near.findIndex((c) => distance2d(c, aim) < 4) + 1) % near.length];
      if (next) Object.assign(aim, { x: next.x, z: next.z });
      sound.click(next ? 'move' : 'no');
    }
    const drawing = aim.kind === 'strike';
    if (drawing && pressed.has(Btn.RT)) aim.from = { x: aim.x, z: aim.z };
    const drawn = aim.from !== null && !input.down.has(Btn.RT);
    const call = pressed.has(Btn.A) || drawn || (!drawing && pressed.has(Btn.RT));
    const at = run(aim);
    if (call ? battle.callSupport(aim.kind, at, at.line) : pressed.has(Btn.B) || pressed.has(Btn.Down) || pressed.has(Btn.Y)) {
      s.aim = null;
      s.hush = true;
    } else if (call) aim.from = null;
    return;
  }
  if (s.wheel) {
    const { tool } = s.wheel;
    for (const b of pressed) s.spent.add(b);
    // Where Y opens the wheel, what Y does otherwise is found on it, and only one button is free.
    if (setButton() === Btn.Y && pressed.has(Btn.View)) switchView(battle);
    const to = pressed.has(Btn.Down) ? 'down' : setButton() !== Btn.Y && pressed.has(Btn.Y) ? 'y' : null;
    if (to) {
      const slots = assign(battle.slots, tool, to);
      sound.click(slots ? 'ok' : 'no');
      if (slots) {
        battle.slots = slots;
        if (s.mission !== 'training') {
          (save.slots ??= {})[battle.player.chassis.id as ChassisId] = slots;
          write(SAVE_KEY, save);
        }
      }
    }
    const use = pressed.has(Btn.A);
    if (use || !wheel) {
      s.wheel = null;
      s.hush = true;
      if (wheel) s.spent.add(WHEEL);
    }
    if (use) useTool(s, tool);
    return;
  }
  if (held.has(setButton()) || (wheel && !input.pad && !s.spent.has(WHEEL))) {
    s.wheel = { tool: battle.slots.down };
    sound.click('ok');
    return;
  }
  if (tapped.has(setButton())) {
    battle.switchSet();
    sound.click('ok');
    hud.remark(SET_NAMES[battle.set]!);
  }
  if (held.has(Btn.View)) {
    s.map = openLog();
    sound.click('ok');
    return;
  }
  if (setButton() !== Btn.Y) {
    if (tapped.has(Btn.Y)) switchView(battle);
    if (held.has(Btn.Y)) {
      if (battle.slots.y) useTool(s, battle.slots.y);
      else sound.click('no');
    }
  }
  if (tapped.has(Btn.X)) battle.selectTarget();
  if (held.has(Btn.X)) battle.selectAimed();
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
  // In the sniper mode the right stick button switches between following the target and free aim.
  if (s.world.zoom && pressed.has(Btn.R3)) {
    battle.tracking = !battle.tracking;
    sound.click('ok');
  }
  if (tapped.has(Btn.Up)) battle.mark();
  if (held.has(Btn.Up)) battle.scan();
  // The cable always lies on a long press, and while it holds, a tap lets go.
  if (held.has(Btn.Down) || (tapped.has(Btn.Down) && battle.hook.work)) battle.hook.use(battle);
  else if (tapped.has(Btn.Down)) useTool(s, battle.slots.down);
  // A long press releases coolant.
  if (tapped.has(Btn.Left)) {
    if (!battle.sparring) {
      if (battle.crewFirst) battle.orderNext();
      else if ((s.command = openCommand(battle))) {
        s.world.zoom = 0;
        sound.click('ok');
      } else sound.click('no');
    } else {
      const on = challenge(battle);
      sound.click(on === null ? 'no' : 'ok');
      hud.remark(on === null ? 'SELECT A TARGET WITH X' : on ? 'IT FIGHTS YOU' : 'IT CEASES FIRE');
    }
  }
  if (tapped.has(Btn.Right)) battle.flare();
  if (held.has(Btn.Right)) battle.special();
}

const switchView = (battle: Battle) => {
  battle.cameraMode = battle.cameraMode === 'chase' ? 'cockpit' : 'chase';
};

/** Point at a tool with the right stick. */
function turnWheel({ battle }: Session, wheel: Wheel, pad: PlayerInput, look: readonly [number, number]): void {
  const [x, y] = input.pad ? look : [pad.controls.torsoYaw, -pad.controls.torsoPitch];
  if (Math.hypot(x, y) <= 0.5) return;
  // The choice stays when the thumb leaves the stick.
  const tools = toolsOf(battle.player);
  const tool = tools[pointed(x, y, tools.length)]!;
  if (tool !== wheel.tool) sound.click('move');
  wheel.tool = tool;
}

function useTool(s: Session, tool: ToolId): void {
  const { battle } = s;
  if (tool === 'sneak') battle.toggleSilent();
  else if (tool === 'lamp') battle.toggleLamp();
  else if (tool === 'hook') battle.hook.use(battle);
  else if (tool === 'ammo') battle.reload();
  else if (isSupport(tool)) openSupport(s, tool);
  else battle.activate(tool);
}

/** Look down from the sky at the target, or at the ground ahead. */
function openSupport(s: Session, kind: SupportId): void {
  const { battle, world } = s;
  const { player } = battle;
  if (battle.phase !== 'fighting' || player.shutdown || !alive(player)) return;
  const view = player.mech.heading + player.mech.torsoYaw;
  const { target } = player;
  const near = target && battle.contacts.live(target) && distance2d(target.mech, player.mech) < SUPPORT_CHARGES.range;
  const at = near ? target.mech : { x: player.mech.x - Math.sin(view) * 130, z: player.mech.z - Math.cos(view) * 130 };
  world.zoom = 0;
  s.aim = { x: at.x, z: at.z, kind, view, near: 0.35, open: 0, from: null };
  sound.click('ok');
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
  mech.torsoPitch = rise(time - FLYOVER - DROP);
  const ground = battle.arena.terrain.height(mission.start.x, mission.start.z);
  if (time < FLYOVER + DROP) {
    if (time < FLYOVER) landed = false;
    const scene = arrival(battle.arena, mission, chassis.height, battle.objectives[0]?.marker ?? null, time);
    // Out of sight until the dropship brings it
    Object.assign(mech, scene.mech ? { x: scene.mech.x, y: ground + scene.mech.y, z: scene.mech.z } : { y: -500 });
    mech.airborne = !scene.mech || scene.mech.y > 0.05;
    mech.vy = mech.airborne ? -9 : 0;
    mech.thrusting = scene.burn;
    if (scene.held) mech.heading = scene.ship!.yaw;
    else if (scene.mech) mech.heading = mission.heading;
    world.setDropship(scene.ship, dt, scene.held);
    if (!landed && time - FLYOVER > TOUCHDOWN) {
      landed = true;
      world.touchdown({ x: mission.start.x, y: ground + 0.5, z: mission.start.z });
      sound.impact();
    }
    return scene;
  }
  world.setDropship(null);
  Object.assign(mech, { x: mission.start.x, y: ground, z: mission.start.z, heading: mission.heading });
  mech.airborne = mech.thrusting = false;
  return null;
}

const drawn = { calls: 0, triangles: 0 };
/** Milliseconds that our own code took for the last frame */
let work = 0;
let last = performance.now();
let accumulator = 0;
let lastText = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const started = performance.now();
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
  if (session?.test && stage === 'fight' && !session.paused && elapsed < 3000) examine(session, session.test, elapsed);
  if (session && stage !== 'loading') play(session, player, polled.look, dt);
  else {
    if (stage === 'menu') {
      const { clientWidth: w, clientHeight: h } = renderer.domElement;
      const { left, top } = menus.root.getBoundingClientRect();
      // Pictures for the menus are drawn on the same canvas, so they come before the hangar.
      if (gallery.work()) menus.paint();
      hangar.show(menus.view(w, h, left, top));
      hangar.turn(polled.look[0] * dt * 2.6 + menus.drag.x * 0.011, polled.look[1] * dt * 1.4 + menus.drag.y * 0.006);
      menus.drag.x = menus.drag.y = 0;
      hangar.render(dt, w / Math.max(1, h));
    }
    sound.update(null, false, 0, dt);
  }
  adapt(elapsed);
  drawn.calls = renderer.info.render.calls;
  drawn.triangles = renderer.info.render.triangles;
  work = performance.now() - started;
}

function play(s: Session, pad: PlayerInput, look: readonly [number, number], dt: number): void {
  const { battle, world } = s;
  const running = !s.paused && !s.map;
  // Time runs slowly while support is being aimed or a tool chosen.
  const step = running ? dt * (s.command ? COMMAND_PACE : s.aim ? 0.3 : s.wheel ? 0.2 : 1) : 0;
  s.clock += step;
  let control = NO_INPUT;
  if (s.stage === 'fight' && !s.test) {
    // Aim more slowly while zoomed in.
    const slowed = world.zoom ? 1.28 / world.zoom : 1;
    // A clear pull against the direction of travel, or a full push, ends the cruise control.
    const { throttle } = pad.controls;
    // From above the same stick moves the picture.
    if (cruise !== null && !s.aim && !s.command && (throttle * cruise < -0.09 || Math.abs(throttle) > 0.97)) cruise = null;
    control = { ...pad, controls: { ...pad.controls, throttle: cruise ?? throttle, centerTorso: pad.controls.centerTorso && !world.zoom, torsoYaw: pad.controls.torsoYaw * slowed, torsoPitch: pad.controls.torsoPitch * slowed } };
  }

  if (s.wheel && running) {
    turnWheel(s, s.wheel, pad, look);
    if (battle.phase !== 'fighting' || !alive(battle.player)) s.wheel = null;
    control = { ...control, controls: { ...control.controls, torsoYaw: 0, torsoPitch: 0, centerTorso: false } };
  }
  if (s.spent.has(Btn.A)) control = { ...control, controls: { ...control.controls, jets: false } };
  if (s.hush && !pad.fire.some(Number)) s.hush = false;
  if (s.hush || s.aim || s.command || s.wheel) control = { ...control, fire: NO_INPUT.fire };
  if (s.aim && running) {
    const { aim } = s;
    control = { ...control, controls: NO_INPUT.controls };
    glide(aim, pad, dt, 135 - aim.near * 70, input.invert);
    let { x, z } = aim;
    // Within reach and on the map
    const { mech } = battle.player;
    const far = Math.max(1, Math.hypot(x - mech.x, z - mech.z) / SUPPORT_CHARGES.range);
    [x, z] = [mech.x + (x - mech.x) / far, mech.z + (z - mech.z) / far];
    const edge = battle.arena.edge - 4;
    aim.x = Math.max(-edge, Math.min(edge, x));
    aim.z = Math.max(-edge, Math.min(edge, z));
    if (battle.phase !== 'fighting' || battle.player.shutdown) s.aim = null;
  }
  if (s.command && running) {
    const { command } = s;
    // The mech walks on if the cruise control is on, and nothing else happens to it.
    control = { ...control, controls: { ...NO_INPUT.controls, throttle: cruise ?? 0 }, flush: false };
    glide(command, pad, dt, 320 - command.near * 220, input.invert);
    const edge = battle.arena.edge - 4;
    command.x = Math.max(-edge, Math.min(edge, command.x));
    command.z = Math.max(-edge, Math.min(edge, command.z));
    if (battle.phase !== 'fighting' || !alive(battle.player)) s.command = null;
  }

  battle.precise = world.zoom > 0;
  const events: BattleEvent[] = [];
  if (running && s.stage !== 'intro') accumulator += step;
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
    [...REPORTS, LOCKED].forEach((at, i) => {
      if (before >= FLYOVER + DROP + at || s.clock < FLYOVER + DROP + at) return;
      sound.boot(i);
      if (i === 0 || i === 5) world.shudder(i ? 0.22 : 0.4);
    });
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

  if (s.aim && s.stage === 'fight') shot = overhead(battle.arena, s.aim, s.aim.view, s.aim.near, s.aim.open);
  if (s.command && s.stage === 'fight') shot = overhead(battle.arena, s.command, s.command.view, s.command.near, s.command.open, true);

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
    hot: player.heat > player.heatCap * 0.8 || player.shutdown, missiles: battle.incoming !== null, power, waking: intro ? s.clock - FLYOVER - DROP : null,
  }, shot, step);
  const inside = !shot && battle.cameraMode === 'cockpit';
  world.picture(!shot && player.target && alive(player.target) ? player.target : null, player, hud.picture, inside);

  sound.handle(events, player.mech);
  if (running) shake(events, battle);
  const engines = intro && world.flying && s.clock < FLYOVER + DROP ? Math.max(0.15, 1 - Math.max(0, s.clock - FLYOVER - TOUCHDOWN) / 3.5) : 0;
  sound.update(battle, running && s.stage === 'fight', running ? engines : 0, dt);
  hud.handle(events, player);
  hud.draw({
    battle, mission: MISSIONS[s.mission], shape: (u) => world.shape(u), project: (p, lens) => world.project(p, lens), intro: intro ? s.clock : null, outro: s.stage === 'outro' ? s.clock : null,
    power, inside, zoom: world.zoomed ? world.zoom : 0, vision: world.vision, cruise: cruise !== null, paused: s.paused, hints: settings.hints, ownReticle: settings.ownReticle, map: s.stage === 'fight' ? s.map : null, aim: s.stage === 'fight' && s.aim ? { ...run(s.aim), kind: s.aim.kind, drawing: s.aim.from !== null, cursor: s.aim, view: s.aim.view } : null, command: s.stage === 'fight' ? s.command : null, supports: supportsOf(battle.player), wheel: s.stage === 'fight' ? s.wheel : null,
    speed: settings.fps ? { fps: shownFps, scale: share() } : null,
    // Whoever gives orders reads the messages at the usual pace.
  }, s.command && running ? dt : step);
  world.refresh(hud.fresh);
}

/** Vibration of the controller. */
function shake(events: readonly BattleEvent[], { player }: Battle): void {
  for (const e of events) {
    if (e.type === 'impact' && e.target === player) input.rumble(0.25 + e.spec.damage * 0.04, 130);
    else if (e.type === 'fire' && e.unit === player) input.rumble(e.spec.flow ? 0.12 + 0.35 * (e.spec.level ?? 1) : e.spec.variable ? 0.2 + 0.5 * (e.spec.level ?? 1) : e.spec.shot === 'shell' || e.spec.shot === 'slug' ? 0.2 + e.spec.damage * 0.03 : e.spec.shot === 'bullet' ? 0.15 : 0.25, 80);
    else if (e.type === 'land' && e.unit === player) input.rumble(Math.min(1, e.speed * 0.08), 220);
    else if (e.type === 'hook' && e.what === 'tight') input.rumble(0.15 + e.force * 0.4, 160);
    else if (e.type === 'hook' && e.what === 'slam') input.rumble(Math.min(1, 0.4 + e.force * 0.6), 260);
    else if (e.type === 'claw' && e.unit === player) input.rumble(0.12 + player.chassis.tons * 0.003, 70);
    else if (e.type === 'step' && e.unit === player) input.rumble(0.04 + player.chassis.tons * 0.0012, 45);
    else if (e.type === 'disabled') input.rumble(0.25, 200);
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
