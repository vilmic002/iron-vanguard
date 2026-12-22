import { usesRightTrigger } from '../input/layout';
import { t } from '../i18n';
import { Arena, type BuildingKind, type BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import type { ChassisId } from './chassis';
import { defaultGroup, defaultLoadout, type Loadout } from './loadout';
import { Terrain, type BiomeId, type Flat, type Road } from './terrain';
import { createRandom, distance2d, type Vec2 } from './vec';
import type { WeaponId } from './weapons';

export type MissionId = 'canyon' | 'icefield' | 'harbor' | 'arena' | 'training';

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
      text: usesRightTrigger() ? 'B: hold to flush coolant' : 'D-pad ←: hold to flush coolant', say: 'Firing heats the reactor. At full heat the mech shuts down. Coolant prevents it.',
      begin(b) {
        b.player.heat = Math.max(b.player.heat, b.player.heatCap * 0.72);
        memory = b.player.coolant;
      },
      done: (b) => b.player.coolant < memory - 0.15,
    },
    { text: 'A: hold to jump', say: 'Jump jets carry the mech while they have fuel. The left stick steers the flight.', needs: (b) => b.player.mobility.jetTime > 0, done: (b) => b.player.mech.airborne && b.player.mech.y - b.arena.terrain.height(b.player.mech.x, b.player.mech.z) > 8 },
    { text: 'Y: switch the view', say: 'The Y button switches between cockpit and outside view.', begin: (b) => { memory = b.cameraMode === 'cockpit' ? 0 : 1; }, done: (b) => (b.cameraMode === 'cockpit' ? 0 : 1) !== memory },
    { text: 'D-pad ↑: send your wingman at the target', say: 'The D-pad commands your wingman. Up attacks your target, down follows you.', begin: (b) => { dummy(b, { x: 60, z: 20 }, 'truck'); dummy(b, { x: 90, z: 30 }); }, needs: (b) => b.wingmen.length > 0, done: (b) => b.wingmen.some((w) => w.ai!.order === 'attack') || b.wingmen.length === 0 },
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
export const MISSION_IDS: MissionId[] = ['canyon', 'icefield', 'harbor', 'arena'];

export const createArena = (m: MissionDef) => new Arena(new Terrain(m.biome, m.seed, m.flats, m.roads), m.buildings);

export function wingmanLoadout(m: MissionDef): Loadout | null {
  return m.wingman ? { ...variant(m.wingman), paint: 1 } : null;
}
