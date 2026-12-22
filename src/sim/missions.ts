import { usesRightBumper } from '../input/layout';
import { t } from '../i18n';
import { Arena, type BuildingKind, type BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import { VEHICLES, type ChassisId, type VehicleId } from './chassis';
import type { Unit } from './unit';
import { defaultGroup, defaultLoadout, type Loadout } from './loadout';
import { Terrain, type BiomeId, type Flat, type Road } from './terrain';
import { createRandom, distance2d, type Vec2 } from './vec';
import type { WeaponId } from './weapons';

export type MissionId = 'canyon' | 'icefield' | 'harbor' | 'arena' | 'training' | 'valley' | 'range';

export interface MissionDef {
  id: MissionId;
  name: string;
  place: string;
  type: string;
  biome: BiomeId;
  /** Rough difficulty, 1 to 4. */
  threat: number;
  pay: number;
  brief: string;
  goals: string[];
  start: Vec2;
  heading: number;
  wingman: ChassisId | null;
  seed: number;
  /** Length of a side of the map in metres; must be divisible by 144. */
  size?: number;
  flats: Flat[];
  roads: Road[];
  buildings: BuildingSpec[];
  script(): MissionScript;
}

function variant(chassis: ChassisId, weapons: Record<string, WeaponId | null> = {}, armor = 1): Loadout {
  const l = defaultLoadout(chassis);
  // Others fight from farther away than the player's own Jackal.
  if (chassis === 'sakal') Object.assign(l.weapons, { ra1: null, rt1: null, lt1: 'guided10' });
  Object.assign(l.weapons, weapons);
  for (const [slot, id] of Object.entries(l.weapons)) if (id) l.groups[slot] = defaultGroup(id);
  l.armor *= armor;
  return l;
}

const near = (b: Battle, p: Vec2, r: number) => distance2d(b.player.mech, p) < r;
const at = (kind: BuildingKind, x: number, z: number, o: Omit<BuildingSpec, 'kind' | 'x' | 'z'> = {}): BuildingSpec => ({ kind, x, z, ...o });

// ---- Desert: raid ---------------------------------------------------------------------------

const BASE = { x: 90, z: -400 };
const PICKUP = { x: -330, z: -120 };

function canyon(): MissionScript {
  let reinforced = false;
  return {
    start(b) {
      b.addObjective({ id: 'raid', text: 'Destroy the fuel tanks and generators', marker: BASE });
      b.addObjective({ id: 'comms', text: 'Destroy the comms tower', marker: { x: 150, z: -455 }, bonus: true });
      b.addVehicle(1, 'turret', { x: 40, z: -318 });
      b.addVehicle(1, 'flak', { x: 170, z: -330 });
      b.addVehicle(1, 'scout', { x: -20, z: 40 }, { sight: 330 });
      b.addVehicle(1, 'truck', { x: 140, z: -400 });
      b.addVehicle(1, 'tank', { x: 60, z: -350 });
      b.addVehicle(1, 'tank', { x: 130, z: -360 });
      b.addVehicle(1, 'heli', { x: 40, z: -200 }, { sight: 300 });
      b.addMech(1, variant('rys'), { x: 20, z: -60 }, { skill: 0.3 });
      b.addMech(1, variant('sakal', { la1: 'laserM' }), { x: 100, z: -380 }, { skill: 0.35 });
      b.radio('The base is to the north. That fuel has to burn.');
    },
    update(b) {
      const raid = b.arena.buildings.filter((x) => x.tag === 'raid');
      const left = raid.filter((x) => !x.dead).length;
      b.objective('raid').progress = `${raid.length - left}/${raid.length}`;
      if (b.arena.buildings.some((x) => x.tag === 'comms' && x.dead)) b.settle('comms', 'done');
      if (!reinforced && left <= 2) {
        reinforced = true;
        b.addVehicle(1, 'heli', { x: 380, z: -340 }, { sight: 2000 });
        const jammed = b.objective('comms').state === 'done';
        b.radio(jammed ? 'Without the tower they only reached one. Coming in from the east.' : 'Heads up, reinforcements from the east!');
        b.addMech(1, variant('sakal', { lt1: null, ra1: 'cannonL' }), { x: 420, z: -300 }, { skill: 0.45, sight: 2000 });
        if (!jammed) b.addMech(1, variant('rys'), { x: 440, z: -260 }, { skill: 0.4, sight: 2000 });
      }
      if (left === 0 && b.objective('raid').state === 'active') {
        b.settle('raid', 'done');
        if (b.objective('comms').state === 'active') b.objective('comms').marker = null;
        b.addObjective({ id: 'leave', text: 'Get to the extraction point', marker: PICKUP });
        b.radio('Good work. The dropship is waiting in the west.');
      }
      if (b.objectives.some((o) => o.id === 'leave') && near(b, PICKUP, 40)) {
        b.settle('leave', 'done');
        b.finish('won');
      }
    },
  };
}

// ---- Arctic: defence ------------------------------------------------------------------------

const WAVES: { delay: number; text: string; spawn(b: Battle): void }[] = [
  {
    delay: 14, text: 'Tanks from the north, two units.',
    spawn(b) {
      siege(b, b.addVehicle(1, 'tank', { x: -40, z: -420 }));
      siege(b, b.addVehicle(1, 'tank', { x: 40, z: -430 }));
      b.addMech(1, variant('rys'), { x: 0, z: -460 }, { skill: 0.45, sight: 2000 });
      b.addVehicle(1, 'scout', { x: 20, z: -470 }, { sight: 2000 });
    },
  },
  {
    delay: 12, text: 'Second wave coming from the northeast.',
    spawn(b) {
      siege(b, b.addMech(1, variant('sakal', { ra1: 'cannonL', rt1: null }), { x: 330, z: -330 }, { skill: 0.5 }));
      b.addMech(1, variant('sakal'), { x: 345, z: -350 }, { skill: 0.35, sight: 2000 });
      b.addMech(1, variant('rys', { rt1: null, ct1: 'gun' }), { x: 360, z: -290 }, { skill: 0.4, sight: 2000 });
      b.addVehicle(1, 'heli', { x: 300, z: -350 }, { sight: 2000 });
      b.addVehicle(1, 'heli', { x: 320, z: -370 }, { sight: 2000 });
    },
  },
  {
    delay: 14, text: 'Final wave! A heavy mech is leading it.',
    spawn(b) {
      siege(b, b.addMech(1, variant('kondor'), { x: -340, z: -300 }, { skill: 0.55 }));
      b.addMech(1, variant('sakal', { lt1: 'rockets6' }), { x: -300, z: -340 }, { skill: 0.5, sight: 2000 });
      b.addMech(1, variant('rys'), { x: -320, z: -320 }, { skill: 0.5, sight: 2000 });
      siege(b, b.addVehicle(1, 'truck', { x: -260, z: -360 }));
    },
  },
];

/** Send a unit against the nearest building of the defended base. */
function siege(b: Battle, u: ReturnType<Battle['addMech']>): void {
  u.tag = 'siege';
  u.ai!.sight = 230;
  retarget(b, u);
}
function retarget(b: Battle, u: ReturnType<Battle['addMech']>): void {
  const goals = b.arena.buildings.filter((x) => x.tag === 'defend' && !x.dead);
  u.ai!.siege = goals.sort((p, q) => distance2d(p, u.mech) - distance2d(q, u.mech))[0] ?? null;
}

function icefield(): MissionScript {
  let wave = 0;
  let timer = WAVES[0]!.delay;
  return {
    start(b) {
      b.addObjective({ id: 'defend', text: 'Protect the reactor', marker: { x: 0, z: 0 } });
      b.addObjective({ id: 'intact', text: 'Save all generators', bonus: true });
      b.addObjective({ id: 'waves', text: 'Repel the attack waves' });
      b.addVehicle(0, 'turret', { x: -60, z: -75 });
      b.addVehicle(0, 'flak', { x: 65, z: -70 });
      b.radio('Seismic sensors show movement. Take up defence.');
    },
    update(b, dt) {
      const defended = b.arena.buildings.filter((x) => x.tag === 'defend');
      const reactor = defended.find((x) => x.kind === 'reactor')!;
      b.objective('defend').progress = `${Math.ceil((reactor.hp / reactor.maxHp) * 100)} %`;
      if (defended.some((x) => x.kind === 'generator' && x.dead)) b.settle('intact', 'failed');
      if (reactor.dead) {
        b.settle('defend', 'failed');
        b.radio('The reactor is gone. Mission failed.');
        b.finish('lost');
        return;
      }
      for (const u of b.hostiles('siege')) if (!u.ai!.siege || u.ai!.siege.dead) retarget(b, u);
      b.objective('waves').progress = `${wave}/${WAVES.length}`;
      if (b.hostiles().length > 0) return;
      if (wave === WAVES.length) {
        for (const id of ['defend', 'waves', 'intact']) b.settle(id, 'done');
        b.finish('won');
        return;
      }
      timer -= dt;
      if (timer > 0) return;
      const w = WAVES[wave++]!;
      b.radio(w.text);
      w.spawn(b);
      timer = WAVES[wave]?.delay ?? 0;
    },
  };
}

// ---- City at night: assassination -----------------------------------------------------------

const PLAZA = { x: 0, z: -330 };
const DOCKS = { x: 330, z: 60 };

function harbor(): MissionScript {
  let warned = false;
  return {
    start(b) {
      b.addObjective({ id: 'kill', text: 'Destroy the garrison commander', marker: PLAZA });
      b.addObjective({ id: 'escort', text: 'Destroy the whole garrison', bonus: true });
      const boss = b.addMech(1, variant('kolos', { la2: null, ra2: null }, 0.75), PLAZA, { skill: 0.35, tag: 'boss', name: 'Commander Colossus', sight: 300 });
      boss.ai!.post = PLAZA;
      b.addMech(1, variant('sakal'), { x: 60, z: -290 }, { skill: 0.3, sight: 280 });
      b.addMech(1, variant('rys'), { x: -130, z: 30 }, { skill: 0.35, sight: 300 });
      b.addVehicle(1, 'tank', { x: 0, z: -60 }, { sight: 300 });
      b.addVehicle(1, 'tank', { x: 130, z: -130 }, { sight: 260 });
      b.addVehicle(1, 'flak', { x: -33, z: -262 });
      b.addVehicle(1, 'scout', { x: -66, z: 130 }, { sight: 300 });
      b.radio('The commander is in the square to the north. Use the buildings for cover.');
    },
    update(b) {
      const boss = b.hostiles('boss')[0];
      if (boss) {
        // The marker follows the commander once he has been found.
        if (!warned && distance2d(boss.mech, b.player.mech) < 260) {
          warned = true;
          b.radio('That\'s him. Get around him, he turns slowly.');
        }
        if (warned) b.objective('kill').marker = { x: boss.mech.x, z: boss.mech.z };
      } else if (b.objective('kill').state === 'active') {
        b.settle('kill', 'done');
        b.addObjective({ id: 'leave', text: 'Withdraw to the harbour', marker: DOCKS });
        b.radio('Commander down! Withdraw to the harbour.');
      }
      if (b.hostiles().length === 0) b.settle('escort', 'done');
      if (b.objectives.some((o) => o.id === 'leave') && near(b, DOCKS, 40)) {
        b.settle('leave', 'done');
        b.settle('escort', b.hostiles().length === 0 ? 'done' : 'failed');
        b.finish('won');
      }
    },
  };
}

function cityBlocks(): BuildingSpec[] {
  const random = createRandom(4711);
  const sizes = createRandom(77);
  const list: BuildingSpec[] = [
    at('crane', 372, 25, { tall: 1.1 }), at('crane', 372, 95, { tall: 0.9, turned: true }), at('bunker', 372, 60, { turned: true }),
    at('stack', -392, -70, { tall: 1.3 }), at('stack', -392, -100), at('stack', -392, -130, { tall: 1.5 }),
  ];
  const kinds: BuildingKind[] = ['towerA', 'towerB', 'blockA', 'blockB', 'blockA', 'blockB', 'factory'];
  for (let j = -6; j <= 5; j++) {
    for (let i = -5; i <= 5; i++) {
      const x = i * 66;
      const z = j * 66 - 33;
      if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < 60 || Math.hypot(x - DOCKS.x, z - DOCKS.z) < 60 || Math.hypot(x, z - 330) < 50) continue;
      if (random() < 0.13) {
        list.push(at('crates', x - 8, z, { turned: random() < 0.5 }), at('crates', x + 10, z + 8, { turned: random() < 0.5 }));
        if (sizes() < 0.4) list.push(at('crane', x + 2, z - 18, { tall: 0.8 + sizes() * 0.5 }));
        continue;
      }
      // Tall buildings stand in the middle of the city.
      const tall = Math.hypot(x, z + 60) < 190;
      const kind = kinds[Math.floor(random() * (tall ? 4 : 5)) + (tall ? 0 : 2)]!;
      const size = { wide: 0.82 + sizes() * 0.24, tall: kind === 'factory' ? 0.9 + sizes() * 0.5 : 0.6 + sizes() ** 1.4 * 1.05 };
      list.push(at(kind, x + (random() - 0.5) * 5, z + (random() - 0.5) * 5, { turned: random() < 0.5, ...size }));
    }
  }
  return list;
}

// ---- Moon: endless arena --------------------------------------------------------------------

function moonArena(): MissionScript {
  let wave = 0;
  let timer = 5;
  return {
    start(b) {
      b.addObjective({ id: 'survive', text: 'Survive as many waves as you can', marker: null });
      b.radio('Welcome to the arena. Low gravity, no rules.');
    },
    update(b, dt) {
      b.objective('survive').progress = t('wave {0}', wave);
      if (b.hostiles().length > 0) return;
      timer -= dt;
      if (timer > 0) return;
      wave++;
      timer = 8;
      const p = b.player;
      if (wave > 1) {
        for (const s of Object.values(p.sections)) if (s.core > 0) s.armor = Math.min(s.maxArmor, s.armor + s.maxArmor * 0.35);
        p.coolant = Math.min(p.modules.includes('coolant') ? 2 : 1, p.coolant + 0.5);
      }
      b.radio(wave > 1 ? t('Wave {0}. Armor partly repaired.', wave) : 'The first opponent is entering the arena.');
      const order: ChassisId[] = ['rys', 'sakal', 'kondor', 'kolos'];
      let budget = 30 + wave * 32;
      for (let i = 0; budget >= 30 && i < 5; i++) {
        const size = Math.min(3, Math.floor(wave / 2), budget >= 95 ? 3 : budget >= 70 ? 2 : budget >= 50 ? 1 : 0);
        const chassis = order[Math.max(0, size - (i % 2))]!;
        budget -= [30, 50, 70, 95][order.indexOf(chassis)]!;
        const angle = b.random() * 6.28;
        const spot = { x: p.mech.x + Math.cos(angle) * 300, z: p.mech.z + Math.sin(angle) * 300 };
        const limit = (v: number) => Math.max(-680, Math.min(680, v));
        b.addMech(1, variant(chassis), { x: limit(spot.x), z: limit(spot.z) }, { skill: Math.min(0.8, 0.3 + wave * 0.05), sight: 3000 });
      }
    },
  };
}

// ---- Training -------------------------------------------------------------------------------

interface Lesson {
  text: string;
  say: string;
  /** Lessons that this mech cannot do are left out. */
  needs?(b: Battle): boolean;
  begin?(b: Battle): void;
  done(b: Battle): boolean;
  marker?: Vec2;
}

function dummy(b: Battle, at: Vec2, kind: 'tank' | 'truck' = 'tank'): void {
  // Without sight it never shoots back.
  b.addVehicle(1, kind, at, { sight: 0 });
}

function lessons(): Lesson[] {
  const gate = { x: 0, z: 190 };
  let memory = 0;
  let ordered: string | undefined;
  return [
    { text: 'Left stick: walk to the marker', say: 'Welcome to the range. The left stick walks and turns the legs.', marker: gate, done: (b) => near(b, gate, 22) },
    {
      text: 'Right stick: twist the torso to the side', say: 'The torso turns independently. The yellow mark on the compass shows where the legs point.',
      done: (b) => Math.abs(b.player.mech.torsoYaw) > 0.7,
    },
    { text: 'R3: centre the torso', say: 'Press the right stick and the torso lines up with the legs.', done: (b) => Math.abs(b.player.mech.torsoYaw) < 0.05 },
    { text: 'X: select a target', say: 'There are targets ahead. Select one with X.', begin: (b) => [-30, 0, 30].forEach((x) => dummy(b, { x, z: 60 })), done: (b) => b.player.target !== null },
    { text: 'Fire your weapon groups: destroy two targets', say: 'Each trigger fires its own weapon group. You set up the groups in the hangar.', done: (b) => b.record.kills >= 2 },
    {
      text: usesRightBumper() ? 'B: hold to flush coolant' : 'D-pad ←: hold to flush coolant', say: 'Firing heats the reactor. At full heat the mech shuts down. Coolant prevents it.',
      begin(b) {
        b.player.heat = Math.max(b.player.heat, b.player.heatCap * 0.72);
        memory = b.player.coolant;
      },
      done: (b) => b.player.coolant < memory - 0.15,
    },
    { text: 'A: hold to jump', say: 'Jump jets carry the mech while they have fuel. The left stick steers the flight.', needs: (b) => b.player.mobility.jetTime > 0, done: (b) => b.player.mech.airborne && b.player.mech.y - b.arena.terrain.height(b.player.mech.x, b.player.mech.z) > 8 },
    { text: 'Y: switch the view', say: 'The Y button switches between cockpit and outside view.', begin: (b) => { memory = b.cameraMode === 'cockpit' ? 0 : 1; }, done: (b) => (b.cameraMode === 'cockpit' ? 0 : 1) !== memory },
    { text: 'D-pad ↑: mark an enemy in your sights', say: 'Aim at an enemy and press D-pad up to mark it. Marked enemies never leave your radar.', begin: (b) => { dummy(b, { x: 60, z: 20 }, 'truck'); dummy(b, { x: 90, z: 30 }); }, done: (b) => b.contacts.list.some((c) => c.marked) },
    { text: 'D-pad ↓: sneak', say: 'D-pad down makes the mech crouch and walk quietly. Press it again to stand up.', done: (b) => b.player.silent },
    { text: 'D-pad →: drop flares', say: 'D-pad right drops flares against missiles. Hold it for the special ability of your mech.', done: (b) => b.kit.flaring > 0 },
    { text: 'D-pad ←: give your wingman an order', say: 'D-pad left commands your wingman. Each press gives the order that the display shows.', needs: (b) => b.wingmen.length > 0, begin: (b) => { ordered = b.wingmen[0]?.ai!.order; }, done: (b) => b.wingmen[0]?.ai!.order !== ordered },
    { text: 'Destroy the remaining targets', say: 'Hold X to target the nearest enemy, hold L3 for cruise control. Now finish the exercise.', done: (b) => b.hostiles().length === 0 },
  ];
}

function training(): MissionScript {
  let list = lessons();
  let index = -1;
  let wait = 1.5;
  return {
    start() {},
    update(b, dt) {
      if (index < 0) list = lessons().filter((l) => !l.needs || l.needs(b));
      const current = list[index];
      if (current && b.objective(`l${index}`).state === 'active') {
        if (!current.done(b)) return;
        b.settle(`l${index}`, 'done');
        wait = 1.2;
      }
      wait -= dt;
      if (wait > 0) return;
      index++;
      const next = list[index];
      if (!next) {
        b.finish('won');
        return;
      }
      // Only the last finished lesson stays on the list.
      b.objectives = b.objectives.slice(-1);
      b.addObjective({ id: `l${index}`, text: next.text, marker: next.marker ?? null });
      next.begin?.(b);
      b.radio(next.say);
    },
  };
}

// ---- Infiltration ---------------------------------------------------------------------------

const CAMP = { x: 0, z: -640 };
const POWER = { x: -620, z: -300 };
const RIDGE = { x: 430, z: -230 };
const HOME = { x: -860, z: 640 };
const DATA = { x: -72, z: -610 };

function valley(): MissionScript {
  let copied = 0;
  let sent = 0;
  let calm = true;
  const guard = (b: Battle, kind: VehicleId, patrol: Vec2[], sight: number, pace = 0.3) => {
    const u = b.addVehicle(1, kind, patrol[0]!, { sight });
    if (patrol.length > 1) Object.assign(u.ai!, { patrol, leg: 1, pace });
    return u;
  };
  return {
    start(b) {
      b.guarded = true;
      b.addObjective({ id: 'kill', text: 'Destroy the command vehicle', marker: CAMP });
      b.addObjective({ id: 'data', text: 'Copy the data at the bunker', marker: DATA, bonus: true });
      b.addObjective({ id: 'power', text: 'Cut the power for the radars', marker: POWER, bonus: true });
      b.addObjective({ id: 'ghost', text: 'Do not raise the alarm', bonus: true });
      b.radars = b.arena.buildings.filter((x) => x.tag === 'radar').map((building) => ({ building, range: 460, notice: 0 }));
      const officer = b.addVehicle(1, 'scout', { x: 10, z: -640 }, { tag: 'officer', name: 'Command vehicle', sight: 200 });
      Object.assign(officer.ai!, { patrol: [{ x: 10, z: -640 }, { x: 40, z: -610 }, { x: -25, z: -660 }], pace: 0.09 });
      Object.assign(officer.sections.ct!, { armor: 16, maxArmor: 16, core: 10, maxCore: 10 });
      // The middle valley is the shortest and the best guarded one.
      guard(b, 'scout', [{ x: 0, z: 400 }, { x: -60, z: -170 }, { x: -10, z: -440 }, { x: -60, z: -170 }], 380);
      guard(b, 'tank', [{ x: -60, z: -180 }], 360);
      const lynx = b.addMech(1, variant('rys'), { x: -590, z: 60 }, { skill: 0.35, sight: 400 });
      Object.assign(lynx.ai!, { patrol: [{ x: -590, z: -220 }, { x: -560, z: 430 }], pace: 0.25 });
      guard(b, 'tank', [{ x: -590, z: -270 }], 340);
      guard(b, 'scout', [{ x: 600, z: 380 }, { x: 680, z: -140 }], 360, 0.25);
      guard(b, 'tank', [{ x: 520, z: -330 }], 340);
      guard(b, 'heli', [{ x: -350, z: 60 }, { x: 40, z: 330 }, { x: 420, z: 60 }, { x: 60, z: -400 }], 300, 0.22);
      const jackal = b.addMech(1, variant('sakal'), { x: 60, z: -540 }, { skill: 0.4, sight: 420 });
      Object.assign(jackal.ai!, { patrol: [{ x: 70, z: -530 }, { x: -10, z: -530 }, { x: 15, z: -600 }, { x: 60, z: -680 }], pace: 0.22 });
      b.addVehicle(1, 'turret', { x: -30, z: -505 }, { sight: 440 });
      b.addVehicle(1, 'turret', { x: 118, z: -625 }, { sight: 440 });
      // Not at the bunker itself: whoever sneaks in there must have a chance.
      guard(b, 'tank', [{ x: 75, z: -590 }], 340);
      b.radio('Nobody knows you are here. Keep to the valleys and stay out of their sight.');
    },
    update(b, dt) {
      const officer = b.hostiles('officer')[0];
      const kill = b.objective('kill');
      if (officer) {
        if (distance2d(officer.mech, b.player.mech) < 700) kill.marker = { x: officer.mech.x, z: officer.mech.z };
      } else if (kill.state === 'active') {
        b.settle('kill', 'done');
        b.addObjective({ id: 'leave', text: 'Get to the extraction point', marker: HOME });
        b.radio('Command vehicle destroyed. Now get out of there.');
      }
      const power = b.arena.buildings.find((x) => x.tag === 'power')!;
      if (b.radars.length && (power.dead || b.radars.every((r) => r.building.dead))) {
        b.radars = [];
        b.settle('power', 'done');
        b.radio('The radars are blind. That opens the way.');
      }
      const data = b.objective('data');
      if (data.state === 'active') {
        copied = near(b, DATA, 24) ? copied + dt : Math.max(0, copied - dt);
        data.progress = copied > 0 ? `${Math.round((copied / 8) * 100)} %` : '';
        if (copied >= 8) {
          b.settle('data', 'done');
          b.radio('We have the data. Good work.');
        }
      }
      if (b.alarms > sent) {
        sent = b.alarms;
        calm = false;
        b.settle('ghost', 'failed');
        b.radio('They have raised the alarm. Reinforcements are coming from the east!');
        if (sent <= 3) {
          const { mech } = b.player;
          const send = [b.addVehicle(1, 'heli', { x: 860, z: -420 }, { sight: 480 }), b.addMech(1, variant(sent === 1 ? 'rys' : 'sakal'), { x: 700, z: -160 }, { skill: 0.4, sight: 480 })];
          for (const u of send) Object.assign(u.ai!, { seen: { x: mech.x, z: mech.z }, search: 90, post: { x: 40, z: -560 } });
        }
      }
      if (!calm && b.alarm <= 0) {
        calm = true;
        b.radio('They have lost you. Keep it that way.');
      }
      if (b.objectives.some((o) => o.id === 'leave') && near(b, HOME, 42)) {
        b.settle('leave', 'done');
        b.settle('ghost', 'done');
        for (const id of ['data', 'power']) b.settle(id, 'failed');
        b.finish('won');
      }
    },
  };
}

// ---- Test range -----------------------------------------------------------------------------

interface Mark {
  kind: VehicleId | ChassisId;
  x: number;
  /** Metres in front of the start */
  far: number;
  /** Walks this far to both sides */
  roam?: number;
  live?: boolean;
}
const MARKS: Mark[] = [
  { kind: 'tank', x: -28, far: 100 }, { kind: 'sakal', x: 26, far: 150 }, { kind: 'truck', x: -60, far: 230 }, { kind: 'scout', x: 0, far: 300, roam: 75 },
  { kind: 'kondor', x: 40, far: 400 }, { kind: 'tank', x: -95, far: 415 }, { kind: 'heli', x: 60, far: 340, roam: 60 }, { kind: 'rys', x: 0, far: 520, roam: 90 },
  { kind: 'turret', x: -50, far: 650 }, { kind: 'tank', x: 40, far: 800 }, { kind: 'kolos', x: -20, far: 1000 }, { kind: 'turret', x: 60, far: 1130 },
  // Fires at whoever it notices, for trying flares, shield, cloak and silent running
  { kind: 'truck', x: 165, far: 190, live: true },
];
const isVehicle = (kind: Mark['kind']): kind is VehicleId => kind in VEHICLES;

function range(): MissionScript {
  const units: Unit[] = [];
  const history: [time: number, damage: number][] = [];
  const place = (b: Battle, m: Mark): Unit => {
    const z = 620 - m.far;
    const u = isVehicle(m.kind) ? b.addVehicle(1, m.kind, { x: m.x, z }, { sight: m.live ? 330 : 0 }) : b.addMech(1, variant(m.kind), { x: m.x, z }, { sight: 0 });
    if (m.roam) Object.assign(u.ai!, { patrol: [{ x: m.x - m.roam, z }, { x: m.x + m.roam, z }], pace: 0.4 });
    if (m.live) u.power = 0.1;
    return u;
  };
  return {
    start(b) {
      b.guarded = true;
      for (const m of MARKS) units.push(place(b, m));
      b.addObjective({ id: 'damage', text: 'Damage in the last 5 s:' });
      b.addObjective({ id: 'live', text: 'The missile carrier on the right shoots back when it notices you', bonus: true });
      b.addObjective({ id: 'back', text: 'Menu: back to the hangar', bonus: true });
    },
    update(b, dt) {
      units.forEach((u, i) => {
        if ((u.deadFor ?? 0) < 2.5) return;
        // Past the time after which wrecks are cleared away
        u.deadFor = 999;
        units[i] = place(b, MARKS[i]!);
      });
      const total = Object.values(b.record.damage).reduce((sum, d) => sum + d, 0);
      history.push([b.time, total]);
      while (b.time - history[0]![0] > 5) history.shift();
      b.objective('damage').progress = `${Math.round(total - history[0]![1])}`;
      const p = b.player;
      for (const s of Object.values(p.sections)) {
        s.armor = Math.min(s.maxArmor, s.armor + s.maxArmor * dt * 0.15);
        s.core = s.maxCore;
      }
      p.coolant = Math.min(p.modules.includes('coolant') ? 2 : 1, p.coolant + dt * 0.1);
      if (p.active <= 0) p.charge = Math.min(1, p.charge + dt * 0.15);
    },
  };
}

export const MISSIONS: Record<MissionId, MissionDef> = {
  training: {
    id: 'training', name: 'Training', place: 'Desert range', type: 'Training', biome: 'desert', threat: 0, pay: 250_000,
    brief: 'A short exercise that walks you through all the controls. The targets do not shoot back.',
    goals: ['Try movement, aiming and weapons', 'Try jumping, coolant and orders'],
    start: { x: 0, z: 290 }, heading: 0, wingman: 'rys', seed: 21,
    flats: [{ x: 0, z: 200, radius: 130 }, { x: 0, z: 50, radius: 110 }], roads: [[0, 1]],
    buildings: [at('hangar', 90, 270), at('barracks', -80, 290, { turned: true }), at('comms', 105, 220), at('crates', -50, 120), at('crates', 55, 130, { turned: true }), at('barracks', -90, 60)],
    script: training,
  },
  range: {
    id: 'range', name: 'Test range', place: 'Desert range', type: 'Training', biome: 'desert', threat: 0, pay: 0,
    brief: 'Targets from 100 to 1150 metres that never run out. Nothing here costs anything.',
    goals: ['Try your mech and its weapons'],
    start: { x: 0, z: 620 }, heading: 0, wingman: null, seed: 21,
    flats: [{ x: 0, z: 560, radius: 190, level: 12 }, { x: 0, z: 200, radius: 220, level: 12 }, { x: 0, z: -180, radius: 220, level: 12 }, { x: 0, z: -500, radius: 170, level: 12 }], roads: [],
    buildings: [
      at('hangar', 85, 655), at('hangar', -85, 655), at('comms', 125, 610), at('crates', -48, 520), at('crates', 50, 522, { turned: true }), at('shed', -110, 560),
      at('bunker', -95, 235, { wide: 0.8, tall: 1.5 }), at('ruin', 130, 80, { turned: true, wide: 0.8 }), at('towerB', -150, -60, { tall: 0.8 }), at('stack', 150, -330), at('fuel', 95, 250), at('fuel', 112, 262), at('crates', 80, 330),
    ],
    script: range,
  },
  valley: {
    id: 'valley', name: 'Silent Valley', place: 'Desert mesas, night', type: 'Infiltration', biome: 'mesa', threat: 3, pay: 4_800_000,
    brief: 'The enemy commander directs his troops from a command vehicle in a guarded base. Three valleys lead there. Radars and patrols watch them, but not through hills. You can get close, or shoot from the ridge in the east. If they raise the alarm, reinforcements come.',
    goals: ['Destroy the command vehicle', 'Reach the extraction point', 'Bonus: copy data, cut the power, raise no alarm'],
    start: { x: 0, z: 940 }, heading: 0, wingman: null, seed: 8, size: 2304,
    flats: [
      { ...CAMP, radius: 125, level: 10 }, { x: 0, z: 940, radius: 50, level: 8 }, { x: 0, z: 430, radius: 45, level: 8 }, { x: 130, z: 110, radius: 26, level: 34 },
      { x: -560, z: 430, radius: 38, level: 8 }, { ...POWER, radius: 62, level: 12 }, { x: 600, z: 430, radius: 38, level: 8 }, { x: 680, z: -140, radius: 38, level: 14 },
      { ...RIDGE, radius: 30, level: 40 }, { ...HOME, radius: 42, level: 8 }, { x: -60, z: -180, radius: 42, level: 10 },
    ],
    roads: [[1, 2], [2, 10], [10, 0], [1, 4], [4, 5], [5, 0], [1, 6], [6, 7], [7, 0], [7, 8], [4, 9], [10, 5]],
    buildings: [
      at('comms', 130, 110, { team: 1, tag: 'radar', tall: 1.15 }), at('comms', -105, -690, { team: 1, tag: 'radar', tall: 1.25 }),
      at('generator', POWER.x, POWER.z, { team: 1, tag: 'power' }), at('shed', POWER.x + 28, POWER.z + 18, { team: 1 }), at('crates', POWER.x - 26, POWER.z + 14, { team: 1, turned: true }), at('stack', POWER.x - 18, POWER.z - 26, { team: 1, tall: 0.7 }),
      at('bunker', DATA.x, DATA.z - 22, { team: 1, wide: 0.8, tall: 1.1 }), at('hangar', 85, -700, { team: 1 }), at('hangar', 85, -664, { team: 1 }), at('barracks', -35, -712, { team: 1 }), at('barracks', -5, -712, { team: 1 }),
      at('barracks', 28, -712, { team: 1 }), at('fuel', 110, -590, { team: 1 }), at('fuel', 110, -572, { team: 1 }), at('crates', 45, -560, { team: 1 }), at('crates', 52, -572, { team: 1, turned: true }),
      at('gantry', -112, -560, { team: 1, tall: 0.9 }), at('crane', 60, -760, { team: 1, tall: 0.7 }), at('shed', -60, -540, { team: 1 }), at('ruin', -40, 330, { turned: true, wide: 0.7 }), at('ruin', 640, 60, { wide: 0.7 }),
      at('ruin', -600, 120, { turned: true, wide: 0.6 }), at('shed', 585, 470), at('shed', -575, 470, { turned: true }), at('stack', -700, 60, { tall: 0.8 }),
    ],
    script: valley,
  },
  canyon: {
    id: 'canyon', name: 'Dry Gulch', place: 'Desert canyon, noon', type: 'Raid', biome: 'desert', threat: 2, pay: 2_600_000,
    brief: 'The enemy has built a supply base in the canyon. Fight past the guards, destroy the fuel and generators and get to the extraction point. The heat slows your cooling.',
    goals: ['Destroy 5 supply structures', 'Reach the extraction point', 'Bonus: destroy the comms tower'],
    start: { x: -60, z: 330 }, heading: 0, wingman: 'sakal', seed: 21,
    flats: [{ ...BASE, radius: 105 }, { x: -60, z: 330, radius: 45 }, { ...PICKUP, radius: 40 }, { x: 420, z: -300, radius: 35 }],
    roads: [[1, 0], [0, 2], [3, 0], [1, 2]],
    buildings: [
      at('fuel', 40, -420, { team: 1, tag: 'raid' }), at('fuel', 62, -440, { team: 1, tag: 'raid' }), at('fuel', 40, -462, { team: 1, tag: 'raid' }),
      at('generator', 110, -430, { team: 1, tag: 'raid' }), at('generator', 110, -462, { team: 1, tag: 'raid' }),
      at('comms', 150, -455, { team: 1, tag: 'comms' }), at('hangar', 165, -395, { team: 1, turned: true }),
      at('barracks', 20, -375, { team: 1 }), at('barracks', 20, -392, { team: 1 }), at('crates', 85, -375, { team: 1 }), at('crates', 92, -384, { team: 1, turned: true }),
      at('gantry', 192, -448, { team: 1, tall: 1.1 }), at('stack', -30, -438, { team: 1, tall: 0.85 }), at('stack', -14, -450, { team: 1, tall: 1.05 }),
      at('bunker', -22, -478, { team: 1 }), at('crane', 82, -478, { team: 1, tall: 0.75 }), at('shed', -18, -392, { team: 1 }), at('shed', -18, -404, { team: 1, turned: true }), at('shed', 150, -352, { team: 1, wide: 1.3 }),
      // Left over from an older settlement along the way
      at('ruin', 160, -30, { turned: true }), at('ruin', 158, 30, { wide: 0.6, tall: 0.7 }), at('shed', 135, 0), at('ruin', -290, -160, { tall: 1.25 }), at('stack', -250, -130, { tall: 0.7 }),
      at('shed', -100, 352, { turned: true }), at('shed', -92, 305, { wide: 1.3 }), at('crates', -20, 358), at('gantry', 360, -600, { tall: 1.4 }), at('gantry', -320, -600, { tall: 1.2 }), at('stack', 520, -100, { tall: 1.4 }),
    ],
    script: canyon,
  },
  icefield: {
    id: 'icefield', name: 'White Line', place: 'Polar station, dawn', type: 'Defence', biome: 'arctic', threat: 3, pay: 3_200_000,
    brief: 'The polar station powers the whole region. Hold the reactor until you have beaten three attack waves. The frost cools your mech, so you can fire more.',
    goals: ['Protect the reactor building', 'Beat three waves', 'Bonus: save all generators'],
    start: { x: 0, z: 70 }, heading: 0, wingman: 'sakal', seed: 34,
    flats: [{ x: 0, z: 0, radius: 130 }, { x: -340, z: -300, radius: 40 }, { x: 330, z: -330, radius: 40 }, { x: 0, z: -430, radius: 40 }],
    roads: [[1, 0], [2, 0], [3, 0]],
    buildings: [
      at('reactor', 0, 0, { team: 0, tag: 'defend' }), at('generator', -55, -25, { team: 0, tag: 'defend' }),
      at('generator', 55, -25, { team: 0, tag: 'defend' }), at('generator', 0, -58, { team: 0, tag: 'defend' }),
      at('hangar', 75, 50, { team: 0 }), at('barracks', -70, 45, { team: 0, turned: true }), at('barracks', -88, 45, { team: 0, turned: true }),
      at('comms', -45, 80, { team: 0 }), at('fuel', 45, 88, { team: 0 }), at('crates', -30, 40, { team: 0 }),
      at('gantry', 262, -62), at('gantry', 306, -62, { tall: 1.12 }), at('gantry', 350, -62), at('bunker', 310, 30, { wide: 0.9, tall: 1.2 }),
      at('ruin', -300, -45, { tall: 1.35 }), at('ruin', -248, -78, { wide: 0.55, tall: 1.7 }), at('ruin', -262, 20, { wide: 0.7, tall: 0.6, turned: true }),
      at('stack', 118, 8, { team: 0, tall: 0.9 }), at('stack', 118, 26, { team: 0, tall: 1.05 }), at('crane', -108, 8, { team: 0, tall: 0.7 }), at('stack', 392, 10, { tall: 1.5 }), at('stack', 410, 26, { tall: 1.3 }),
      at('shed', -62, 72, { team: 0 }), at('shed', -76, 72, { team: 0, wide: 1.2 }), at('shed', 22, 92, { team: 0, turned: true }), at('bunker', 108, -88, { team: 0, wide: 0.7 }),
    ],
    script: icefield,
  },
  harbor: {
    id: 'harbor', name: 'Night Shift', place: 'Industrial city, night', type: 'Assassination', biome: 'city', threat: 4, pay: 4_400_000,
    brief: 'A garrison led by the pilot of a Colossus holds the city. Go through the streets, find him in the square and destroy him. Jump jets will take you onto the roofs.',
    goals: ['Destroy the commander', 'Withdraw to the harbour area', 'Bonus: destroy the whole garrison'],
    start: { x: 0, z: 330 }, heading: 0, wingman: 'kondor', seed: 5,
    flats: [], roads: [], buildings: cityBlocks(), script: harbor,
  },
  arena: {
    id: 'arena', name: 'Crater', place: 'Lunar arena', type: 'Survival', biome: 'moon', threat: 1, pay: 450_000,
    brief: 'Endless waves of opponents in low gravity, where jump jets carry you much further. The pay grows with every mech destroyed. No wingman.',
    goals: ['Survive as many waves as you can'],
    start: { x: 0, z: 0 }, heading: 0, wingman: null, seed: 12,
    flats: [{ x: 0, z: 0, radius: 70 }], roads: [], buildings: [], script: moonArena,
  },
};
/** Missions with pay; the training stands apart. */
export const MISSION_IDS: MissionId[] = ['canyon', 'icefield', 'harbor', 'valley', 'arena'];

export const createArena = (m: MissionDef) => new Arena(new Terrain(m.biome, m.seed, m.flats, m.roads, m.size), m.buildings);

export function wingmanLoadout(m: MissionDef): Loadout | null {
  return m.wingman ? { ...variant(m.wingman), paint: 1 } : null;
}
