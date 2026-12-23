import { t } from '../i18n';
import { Arena, type BuildingKind, type BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import { VEHICLES, type ChassisId, type VehicleId } from './chassis';
import type { Unit } from './unit';
import { awake, rouse } from './sparring';
import { defaultLoadout, type Loadout } from './loadout';
import { cityBlocks } from './city';
import { standing } from './infantry';
import { Terrain, type BiomeId, type Flat, type Road } from './terrain';
import { distance2d, type Vec2 } from './vec';
import { BRIDGE, CORE, CROSSING, DATA as RECORDS, DOOR, HALL, VAULT, VAULT_BUILDINGS, YARD } from './vault';
import type { WeaponId } from './weapons';
import type { WoodsSpec } from './woods';
import type { Works } from './works';

export type MissionId = 'canyon' | 'icefield' | 'harbor' | 'arena' | 'training' | 'valley' | 'range' | 'timber' | 'vault' | 'wildfire';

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
  /** Where the first goals are, for the map in the briefing. */
  route?: Vec2[];
  start: Vec2;
  heading: number;
  wingman: ChassisId | null;
  seed: number;
  /** Length of a side of the map in metres; must be divisible by 144. */
  size?: number;
  flats: Flat[];
  roads: Road[];
  buildings: BuildingSpec[];
  /** A chasm, or rooms under the ground */
  works?: Works;
  /** Trees that hide, fall and burn; see docs/zivy-les.md. Without it they are only scenery. */
  woods?: WoodsSpec;
  script(): MissionScript;
}

function variant(chassis: ChassisId, weapons: Record<string, WeaponId | null> = {}, armor = 1): Loadout {
  const l = defaultLoadout(chassis);
  // Others fight from farther away than the player's own Jackal.
  if (chassis === 'sakal') Object.assign(l.weapons, { ra1: null, rt1: null, lt1: 'guided10' });
  Object.assign(l.weapons, weapons);
  l.armor *= armor;
  return l;
}

const near = (b: Battle, p: Vec2, r: number) => distance2d(b.player.mech, p) < r;
const at = (kind: BuildingKind, x: number, z: number, o: Omit<BuildingSpec, 'kind' | 'x' | 'z'> = {}): BuildingSpec => ({ kind, x, z, ...o });

// ---- Stages ---------------------------------------------------------------------------------

/** A mission is a row of stages; there is always exactly one main goal. */
interface Stage {
  text: string;
  /** Radio message at its beginning */
  say?: string;
  marker?: Vec2 | ((b: Battle) => Vec2 | null);
  /** Seconds of rest before it begins */
  delay?: number;
  begin?(b: Battle): void;
  update?(b: Battle, dt: number): void;
  progress?(b: Battle): string;
  done(b: Battle): boolean;
  /** The chance is gone, and the mission goes on without it. */
  missed?(b: Battle): boolean;
  /** Runs once when it is over. */
  after?(b: Battle): void;
}

function staged(list: Stage[], also: { start?(b: Battle): void; update?(b: Battle, dt: number, stage: number): void } = {}): MissionScript {
  let index = 0;
  let open = false;
  let wait = 0;
  const id = () => `s${index}`;
  const begin = (b: Battle) => {
    const s = list[index]!;
    open = true;
    s.begin?.(b);
    b.addObjective({ id: id(), text: s.text, marker: typeof s.marker === 'function' ? s.marker(b) : (s.marker ?? null), step: index + 1, steps: list.length });
    if (s.say) b.radio(s.say);
  };
  return {
    start(b) {
      begin(b);
      also.start?.(b);
    },
    update(b, dt) {
      also.update?.(b, dt, index);
      if (b.phase !== 'fighting') return;
      const s = list[index]!;
      if (!open) {
        wait -= dt;
        if (wait <= 0) begin(b);
        return;
      }
      s.update?.(b, dt);
      const o = b.objective(id());
      if (typeof s.marker === 'function') o.marker = s.marker(b);
      if (s.progress) o.progress = s.progress(b);
      const done = s.done(b);
      if (!done && !s.missed?.(b)) return;
      b.settle(id(), done ? 'done' : 'failed');
      s.after?.(b);
      index++;
      open = false;
      if (index === list.length) {
        index--;
        open = true;
        b.finish('won');
      } else wait = list[index]!.delay ?? 2;
    },
  };
}

/** Machines and squads with a tag that still fight; a squad with one or two people left has given up. */
const left = (b: Battle, tag: string) => b.hostiles(tag).length + b.infantry.of(1, tag).filter((s) => standing(s) > 2).length;
const count = (tag: string) => (b: Battle) => t('{0} left', left(b, tag));
/** Whoever with this tag is nearest to the player */
const nearest = (tag: string, otherwise: Vec2 | null = null) => (b: Battle): Vec2 | null => {
  const list = [...b.hostiles(tag).map((u) => u.mech), ...b.infantry.of(1, tag).filter((s) => standing(s) > 2)];
  const p = list.sort((x, y) => distance2d(x, b.player.mech) - distance2d(y, b.player.mech))[0];
  return p ? { x: p.x, z: p.z } : otherwise;
};
/** A place to hold; once only stragglers are left, wherever the nearest of them is. */
const around = (tag: string, place: Vec2) => (b: Battle): Vec2 => (left(b, tag) > 0 && left(b, tag) <= 2 ? nearest(tag, place)(b)! : place);
/** Ordinary machines that go with the player's mech. */
function escort(b: Battle, kinds: VehicleId[], at: Vec2): void {
  kinds.forEach((kind, i) => {
    b.addVehicle(0, kind, { x: at.x + (i - kinds.length / 2) * 16, z: at.z }, { tag: 'company' }).ai!.leader = b.player;
  });
}
/** Send the squads of the company on. */
function advance(b: Battle, way: Vec2[]): void {
  b.infantry.of(0, 'company').forEach((s, i) => {
    s.route = way.map((p) => ({ x: p.x + ((i % 3) - 1) * 9, z: p.z + (i >> 1) * 8 }));
  });
}
const drive = (u: Unit, way: Vec2[], pace: number) => Object.assign(u.ai!, { patrol: way, leg: 0, pace });

// ---- Desert: raid ---------------------------------------------------------------------------

const BASE = { x: 90, z: -400 };
const PICKUP = { x: -330, z: -120 };
const GATE = { x: -60, z: 330 };
const CROSS = { x: -20, z: 60 };
const EAST = { x: 640, z: -60 };

function canyon(): MissionScript {
  let reinforced = false;
  const raid = (b: Battle) => b.arena.buildings.filter((x) => x.tag === 'raid');
  const arrived = (b: Battle) => b.hostiles('convoy').some((u) => distance2d(u.mech, BASE) < 70);
  return staged([
    {
      text: 'Break through the checkpoint', say: 'A checkpoint blocks the gorge. Clear the way for the tanks.', marker: around('gate', GATE), progress: count('gate'),
      begin(b) {
        b.addVehicle(1, 'turret', { x: -92, z: 300 }, { tag: 'gate' });
        b.addVehicle(1, 'tank', { x: -40, z: 305 }, { tag: 'gate' });
        b.addVehicle(1, 'scout', { x: -60, z: 350 }, { tag: 'gate', sight: 330 });
        b.addSquad(1, { x: -78, z: 345 }, { tag: 'gate' });
        b.addSquad(1, { x: -36, z: 335 }, { tag: 'gate' });
      },
      done: (b) => left(b, 'gate') === 0,
    },
    {
      text: 'Stop the supply convoy', say: 'A convoy is coming from the east. Stop it before it reaches the base.', marker: nearest('convoy', CROSS), progress: count('convoy'),
      begin(b) {
        (['scout', 'apc', 'truck', 'apc', 'tank'] as const).forEach((kind, i) => {
          const u = b.addVehicle(1, kind, { x: EAST.x + i * 15, z: EAST.z - i * 9 }, { tag: 'convoy', sight: 210 });
          drive(u, [CROSS, BASE], kind === 'scout' ? 0.45 : kind === 'tank' ? 0.8 : kind === 'apc' ? 0.6 : 0.9);
        });
      },
      done: (b) => left(b, 'convoy') === 0, missed: arrived,
    },
    {
      text: 'Destroy the fuel tanks and generators', say: 'The base is to the north. That fuel has to burn.', marker: BASE,
      progress: (b) => `${raid(b).filter((x) => x.dead).length}/${raid(b).length}`,
      update(b) {
        if (reinforced || raid(b).filter((x) => !x.dead).length > 2) return;
        reinforced = true;
        b.addVehicle(1, 'heli', { x: 380, z: -340 }, { sight: 2000 });
        const jammed = b.objective('comms').state === 'done';
        b.radio(jammed ? 'Without the tower they only reached one. Coming in from the east.' : 'Heads up, reinforcements from the east!');
        b.addMech(1, variant('sakal', { lt1: null, ra1: 'cannonL' }), { x: 420, z: -300 }, { skill: 0.45, sight: 2000 });
        if (!jammed) b.addMech(1, variant('sakal', { ra1: 'saw', la1: 'laserM' }), { x: 440, z: -260 }, { skill: 0.4, sight: 2000 });
      },
      done: (b) => raid(b).every((x) => x.dead),
      after(b) {
        if (b.objective('comms').state === 'active') b.objective('comms').marker = null;
      },
    },
    { text: 'Get to the extraction point', say: 'Good work. The dropship is waiting in the west.', marker: PICKUP, done: (b) => near(b, PICKUP, 40) },
  ], {
    start(b) {
      b.addObjective({ id: 'comms', text: 'Destroy the comms tower', marker: { x: 150, z: -455 }, bonus: true });
      escort(b, ['tank', 'tank', 'apc'], { x: -60, z: 655 });
      b.addVehicle(1, 'turret', { x: 40, z: -318 });
      b.addVehicle(1, 'flak', { x: 170, z: -330 });
      b.addVehicle(1, 'tank', { x: 60, z: -350 });
      b.addVehicle(1, 'tank', { x: 130, z: -360 });
      b.addVehicle(1, 'heli', { x: 40, z: -200 }, { sight: 300 });
      for (const [x, z] of [[60, -335], [120, -345], [30, -410], [140, -420]] as const) b.addSquad(1, { x, z });
      b.addMech(1, variant('sakal', { la1: 'laserM' }, 1.15), { x: 100, z: -380 }, { skill: 0.35 });
    },
    update(b) {
      if (b.arena.buildings.some((x) => x.tag === 'comms' && x.dead)) b.settle('comms', 'done');
    },
  });
}

// ---- Arctic: defence ------------------------------------------------------------------------

const NORTH = { x: 0, z: -600 };
const PASS = { x: 470, z: -420 };
const WEST = { x: -560, z: -250 };

/** Send a unit against the nearest building of the defended base. */
function siege(b: Battle, u: Unit, tag = u.tag): void {
  u.tag = tag;
  u.ai!.sight = 230;
  retarget(b, u);
}
function retarget(b: Battle, u: Unit): void {
  const goals = b.arena.buildings.filter((x) => x.tag === 'defend' && !x.dead);
  u.ai!.siege = goals.sort((p, q) => distance2d(p, u.mech) - distance2d(q, u.mech))[0] ?? null;
}

function icefield(): MissionScript {
  const column = (b: Battle, from: Vec2, kinds: VehicleId[]) => kinds.forEach((kind, i) => {
    const u = b.addVehicle(1, kind, { x: from.x + (i % 3) * 16 - 16, z: from.z - Math.floor(i / 3) * 18 }, { tag: 'wave', sight: 2000 });
    if (kind === 'tank' || kind === 'truck') siege(b, u);
    else if (kind === 'apc') u.ai!.post = { x: from.x * 0.2, z: from.z * 0.2 };
  });
  const troops = (b: Battle, from: Vec2, n: number) => {
    for (let i = 0; i < n; i++) b.addSquad(1, { x: from.x + (i - n / 2) * 22, z: from.z + 40 }, { tag: 'wave', route: [{ x: from.x * 0.25 + (i - n / 2) * 20, z: from.z * 0.25 }] });
  };
  const beaten = (b: Battle) => left(b, 'wave') === 0;
  return staged([
    {
      text: 'Stop the armoured column from the north', say: 'Armoured column from the north. Tanks and troop carriers.', marker: nearest('wave', NORTH), progress: count('wave'), done: beaten,
      begin(b) {
        column(b, NORTH, ['tank', 'tank', 'scout', 'tank', 'apc', 'apc']);
      },
    },
    {
      text: 'Throw back the attack from the northeast', say: 'Second wave coming from the northeast.', marker: nearest('wave', PASS), progress: count('wave'), done: beaten, delay: 11,
      begin(b) {
        siege(b, b.addMech(1, variant('sakal', { ra1: 'cannonL', rt1: null }, 1.15), PASS, { skill: 0.5 }), 'wave');
        b.addMech(1, variant('sakal'), { x: PASS.x + 25, z: PASS.z - 20 }, { skill: 0.35, sight: 2000, tag: 'wave' });
        column(b, PASS, ['heli', 'heli', 'apc']);
        troops(b, PASS, 3);
      },
    },
    {
      text: 'Stop the landing in the west', say: 'They are landing infantry in the west. Do not let them into the station.', marker: nearest('wave', WEST), progress: count('wave'), done: beaten, delay: 11,
      begin(b) {
        column(b, WEST, ['tank', 'apc', 'apc', 'tank', 'apc', 'scout']);
        troops(b, WEST, 4);
      },
    },
    {
      text: 'Destroy the heavy mech and its escort', say: 'Final wave! A heavy mech is leading it.', marker: nearest('wave', NORTH), progress: count('wave'), done: beaten, delay: 13,
      begin(b) {
        siege(b, b.addMech(1, variant('kondor', {}, 1.1), { x: -340, z: -300 }, { skill: 0.55 }), 'wave');
        b.addMech(1, variant('sakal', { lt1: 'rockets6' }), { x: -300, z: -340 }, { skill: 0.5, sight: 2000, tag: 'wave' });
        column(b, { x: -330, z: -360 }, ['tank', 'truck', 'tank']);
        troops(b, NORTH, 2);
      },
      after(b) {
        for (const id of ['defend', 'intact']) b.settle(id, 'done');
      },
    },
  ], {
    start(b) {
      b.addObjective({ id: 'defend', text: 'Protect the reactor' });
      b.addObjective({ id: 'intact', text: 'Save all generators', bonus: true });
      b.addVehicle(0, 'turret', { x: -60, z: -75 });
      b.addVehicle(0, 'turret', { x: -95, z: 0 });
      b.addVehicle(0, 'flak', { x: 65, z: -70 });
      for (const [x, z] of [[-30, -100], [40, -95]] as const) b.addVehicle(0, 'tank', { x, z }).ai!.post = { x, z };
      for (const [x, z] of [[-15, -115], [80, -85], [-105, -30], [-110, 40]] as const) b.addSquad(0, { x, z });
    },
    update(b) {
      const defended = b.arena.buildings.filter((x) => x.tag === 'defend');
      const reactor = defended.find((x) => x.kind === 'reactor')!;
      b.objective('defend').progress = `${Math.ceil((reactor.hp / reactor.maxHp) * 100)} %`;
      if (defended.some((x) => x.kind === 'generator' && x.dead)) b.settle('intact', 'failed');
      for (const u of b.hostiles()) if (u.ai!.siege?.dead) retarget(b, u);
      if (!reactor.dead) return;
      b.settle('defend', 'failed');
      b.radio('The reactor is gone. Mission failed.');
      b.finish('lost');
    },
  });
}

// ---- City at night: assassination -----------------------------------------------------------

const PLAZA = { x: -80, z: -330 };
const DOCKS = { x: 655, z: 40 };
const BLOCKADE = { x: -14, z: 396 };
const TOWERS = [{ x: 450, z: -45 }, { x: -380, z: -300 }] as const;
/** From the southern gate over the bridge into the old town */
const MAIN = [{ x: 55, z: 640 }, { x: -12, z: 410 }, { x: 25, z: 230 }, { x: 30, z: 90 }, { x: -20, z: -60 }, { x: -62, z: -190 }];

function harbor(): MissionScript {
  let warned = false;
  return staged([
    {
      text: 'Clear the roadblock', say: 'Infantry and tanks hold the main street. One rocket is enough for a whole squad.', marker: around('block', BLOCKADE), progress: count('block'),
      begin(b) {
        b.addVehicle(1, 'tank', { x: -20, z: 385 }, { tag: 'block', sight: 330 });
        b.addVehicle(1, 'scout', { x: 0, z: 430 }, { tag: 'block', sight: 330 });
        for (const [x, z] of [[-8, 415], [-24, 392], [2, 440], [-6, 372]] as const) b.addSquad(1, { x, z }, { tag: 'block' });
      },
      done: (b) => left(b, 'block') === 0,
    },
    {
      text: 'Destroy both AA towers', say: 'Two anti-aircraft towers keep our gunships away. Take them out.', marker: nearest('tower'), progress: (b) => `${2 - b.hostiles('tower').length}/2`,
      done: (b) => b.hostiles('tower').length === 0,
      after(b) {
        b.radio('The sky is clear. Two gunships are joining you.');
        for (const x of [-20, 20]) b.addVehicle(0, 'heli', { x: b.player.mech.x + x, z: Math.min(800, b.player.mech.z + 200) }).ai!.leader = b.player;
      },
    },
    {
      text: 'Destroy the garrison commander', say: 'The commander is in the square on the hill. Use the buildings for cover.', marker: (b) => (warned ? nearest('boss')(b) : PLAZA), delay: 5,
      update(b) {
        const boss = b.hostiles('boss')[0];
        if (warned || !boss || distance2d(boss.mech, b.player.mech) > 260) return;
        warned = true;
        b.radio('That\'s him. Get around him, he turns slowly.');
      },
      done: (b) => b.hostiles('boss').length === 0,
    },
    {
      text: 'Withdraw to the harbour', say: 'Commander down! Withdraw to the harbour.', marker: DOCKS, done: (b) => near(b, DOCKS, 40),
      begin(b) {
        b.addSquad(1, { x: 330, z: -150 });
        b.addSquad(1, { x: 598, z: 20 });
        b.addVehicle(1, 'apc', { x: 540, z: -10 }, { sight: 500 });
        b.addVehicle(1, 'tank', { x: 600, z: -40 }, { sight: 400 });
      },
      after(b) {
        b.settle('escort', b.hostiles().length === 0 ? 'done' : 'failed');
      },
    },
  ], {
    start(b) {
      b.addObjective({ id: 'escort', text: 'Destroy all machines of the garrison', bonus: true });
      const boss = b.addMech(1, variant('kolos', { la2: null, ra2: null }, 0.85), PLAZA, { skill: 0.35, tag: 'boss', name: 'Commander Colossus', sight: 300 });
      boss.ai!.post = PLAZA;
      b.addMech(1, variant('sakal'), { x: -20, z: -300 }, { skill: 0.3, sight: 280 });
      for (const p of TOWERS) {
        b.addVehicle(1, 'flak', p, { tag: 'tower' });
        for (const k of [-1, 1]) b.addSquad(1, { x: p.x + 14 * k, z: p.z + 12 });
      }
      const patrol = (kind: VehicleId, way: Vec2[], sight = 270) => drive(b.addVehicle(1, kind, way[0]!, { sight }), way, kind === 'scout' ? 0.45 : 0.5);
      patrol('scout', [{ x: 330, z: -150 }, { x: 598, z: 20 }]);
      patrol('tank', [{ x: 30, z: 90 }, { x: 25, z: 230 }]);
      patrol('apc', [{ x: 282, z: 60 }, { x: 286, z: 215 }]);
      patrol('tank', [{ x: 200, z: -200 }, { x: 440, z: -50 }]);
      patrol('apc', [{ x: -380, z: -280 }, { x: -520, z: -270 }]);
      patrol('tank', [{ x: -62, z: -190 }, { x: -20, z: -60 }], 300);
      b.addVehicle(1, 'heli', { x: 300, z: 300 }, { sight: 300 });
      for (const [x, z] of [[27, 250], [30, 100], [-20, -60], [-60, -185], [200, -205], [420, -70], [-300, -125], [-100, -300], [-55, -345], [-110, -350], [310, 160], [-330, -400]] as const) b.addSquad(1, { x, z });
      escort(b, ['tank', 'tank', 'apc'], { x: 66, z: 800 });
      MAIN.slice(0, 3).forEach((_, i) => b.addSquad(0, { x: 52 + i * 9, z: 705 + i * 6 }, { tag: 'company', route: MAIN.map((p) => ({ x: p.x + i * 8 - 8, z: p.z + i * 7 })) }));
    },
  });
}

// ---- Forest: assault with the whole company -------------------------------------------------

const VILLAGE = { x: -60, z: 330 };
const FORK = { x: 60, z: -60 };
const GUNS_WEST = { x: -420, z: -180 };
const GUNS_EAST = { x: 430, z: -140 };
const HQ = { x: 40, z: -620 };

function timber(): MissionScript {
  let shells = 9;
  let second = false;
  const hq = (b: Battle) => b.arena.buildings.filter((x) => x.tag === 'hq');
  return staged([
    {
      text: 'Take the village', say: 'The whole company is moving out. You are the spearhead. Take the village.', marker: around('village', VILLAGE), progress: count('village'),
      begin(b) {
        b.addVehicle(1, 'tank', { x: -45, z: 300 }, { tag: 'village' });
        b.addVehicle(1, 'tank', { x: -95, z: 285 }, { tag: 'village' });
        b.addVehicle(1, 'apc', { x: -30, z: 260 }, { tag: 'village', sight: 260 });
        for (const [x, z] of [[-60, 375], [-100, 345], [-15, 340], [-60, 300]] as const) b.addSquad(1, { x, z }, { tag: 'village' });
      },
      done: (b) => left(b, 'village') === 0,
      after: (b) => advance(b, [VILLAGE, FORK]),
    },
    {
      text: 'Silence both gun batteries', say: 'Artillery in the woods has our range. Find both batteries and keep moving.', marker: nearest('guns'), progress: count('guns'),
      update(b, dt) {
        shells -= dt;
        const guns = b.hostiles('guns').filter((u) => u.chassis.id === 'truck');
        if (shells > 0 || !guns.length) return;
        // Shells fall around the place where the player will be, so that whoever keeps moving is safe.
        shells = 9 + b.random() * 5;
        const { x, z } = b.player.mech;
        for (let i = 0; i < 5; i++) b.bombard({ x: x + (b.random() - 0.5) * 60, z: z + (b.random() - 0.5) * 60 }, guns[0]!, 90 + i * 45);
      },
      done: (b) => b.hostiles('guns').length === 0,
    },
    {
      text: 'Hold the crossroads', say: 'Good. Now they will want the crossroads back. Hold it.', marker: around('counter', FORK), delay: 4, progress: count('counter'),
      begin(b) {
        for (const [i, kind] of (['tank', 'scout', 'tank', 'apc', 'apc'] as const).entries()) {
          const u = b.addVehicle(1, kind, { x: 40 + (i % 2) * 16, z: -400 - i * 16 }, { tag: 'counter', sight: 500 });
          u.ai!.post = { x: FORK.x + i * 9 - 18, z: FORK.z - 25 };
        }
        for (const x of [20, 60]) b.addSquad(1, { x, z: -330 }, { tag: 'counter', route: [{ x: FORK.x + (x - 40) / 2, z: FORK.z - 20 }] });
      },
      update(b) {
        if (second || left(b, 'counter') > 2) return;
        second = true;
        b.radio('A second group is coming, two mechs with it.');
        b.addMech(1, variant('sakal', { la1: 'laserM' }, 1.1), { x: 45, z: -420 }, { skill: 0.45, sight: 2000, tag: 'counter' });
        b.addMech(1, variant('rys', { rt1: null, ct1: 'gun' }), { x: 380, z: -170 }, { skill: 0.45, sight: 2000, tag: 'counter' });
        b.addVehicle(1, 'heli', { x: 60, z: -480 }, { sight: 2000, tag: 'counter' });
      },
      done: (b) => second && left(b, 'counter') === 0,
      after: (b) => advance(b, [FORK, { x: 45, z: -400 }, { x: 40, z: -560 }]),
    },
    {
      text: 'Destroy the headquarters', say: 'The headquarters is up the road. A Colossus guards it. Finish this.', marker: HQ, delay: 5,
      progress: (b) => `${hq(b).filter((x) => x.dead).length}/${hq(b).length}`,
      done: (b) => hq(b).every((x) => x.dead),
    },
  ], {
    start(b) {
      b.addObjective({ id: 'guard', text: 'Destroy the Colossus', bonus: true });
      escort(b, ['tank', 'apc', 'tank'], { x: -120, z: 830 });
      for (const [x, z] of [[-140, 745], [-100, 745], [-120, 765]] as const) b.addSquad(0, { x, z }, { tag: 'company', route: [{ x: -90, z: 560 }, { x: VILLAGE.x, z: VILLAGE.z + 70 }] });
      for (const p of [GUNS_WEST, GUNS_EAST]) {
        for (const dx of [-14, 14]) b.addVehicle(1, 'truck', { x: p.x + dx, z: p.z - 8 }, { tag: 'guns', sight: 330 });
        b.addVehicle(1, 'turret', { x: p.x, z: p.z + 24 });
        for (const dx of [-18, 18]) b.addSquad(1, { x: p.x + dx, z: p.z + 12 });
      }
      b.addVehicle(1, 'scout', { x: 40, z: 60 }, { sight: 300 });
      b.addSquad(1, FORK);
      const boss = b.addMech(1, variant('kolos', { la2: null }, 0.9), { x: HQ.x, z: HQ.z + 40 }, { skill: 0.4, tag: 'boss', sight: 330 });
      boss.ai!.post = { x: HQ.x, z: HQ.z + 40 };
      b.addVehicle(1, 'turret', { x: HQ.x - 45, z: HQ.z + 65 });
      b.addVehicle(1, 'flak', { x: HQ.x + 50, z: HQ.z + 55 });
      b.addVehicle(1, 'tank', { x: HQ.x + 25, z: HQ.z + 70 });
      for (const [x, z] of [[-30, 60], [30, 75], [0, 20], [55, 10]] as const) b.addSquad(1, { x: HQ.x + x, z: HQ.z + z });
    },
    update(b) {
      if (b.hostiles('boss').length === 0) b.settle('guard', 'done');
    },
  });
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
  let set = 0;
  return [
    { text: 'Left stick: walk to the marker', say: 'Welcome to the range. The left stick walks and turns the legs.', marker: gate, done: (b) => near(b, gate, 22) },
    {
      text: 'Right stick: twist the torso to the side', say: 'The torso turns independently. The yellow mark on the compass shows where the legs point.',
      done: (b) => Math.abs(b.player.mech.torsoYaw) > 0.7,
    },
    { text: 'R3: centre the torso', say: 'Press the right stick and the torso lines up with the legs.', done: (b) => Math.abs(b.player.mech.torsoYaw) < 0.05 },
    { text: 'X: select a target', say: 'There are targets ahead. Select one with X.', begin: (b) => [-30, 0, 30].forEach((x) => dummy(b, { x, z: 60 })), done: (b) => b.player.target !== null },
    { text: 'RT, LT, LB, B: destroy two targets', say: 'Each button fires one weapon. Red ones do not reach the target.', done: (b) => b.record.kills >= 2 },
    ...[true, false].map((bumper): Lesson => ({
      text: bumper ? 'RB: switch to the other weapon set' : 'Y: switch to the other weapon set',
      say: 'You carry two sets of weapons, for close combat and for long range. Each has its own weapons on the buttons.',
      needs: (b) => b.bumper === bumper, begin: (b) => { set = b.set; }, done: (b) => b.set !== set,
    })),
    {
      text: 'D-pad ←: hold to flush coolant', say: 'Firing heats the reactor. At full heat the mech shuts down. Coolant prevents it.',
      begin(b) {
        b.player.heat = Math.max(b.player.heat, b.player.heatCap * 0.72);
        memory = b.player.coolant;
      },
      done: (b) => b.player.coolant < memory - 0.15,
    },
    { text: 'A: hold to jump', say: 'Jump jets carry the mech while they have fuel. The left stick steers the flight.', needs: (b) => b.player.mobility.jetTime > 0, done: (b) => b.player.mech.airborne && b.player.mech.y - b.arena.terrain.height(b.player.mech.x, b.player.mech.z) > 8 },
    { text: 'Y: switch the view', needs: (b) => b.bumper, say: 'The Y button switches between cockpit and outside view.', begin: (b) => { memory = b.cameraMode === 'cockpit' ? 0 : 1; }, done: (b) => (b.cameraMode === 'cockpit' ? 0 : 1) !== memory },
    { text: 'D-pad ↑: mark an enemy in your sights', say: 'Aim at an enemy and press D-pad up to mark it. Marked enemies never leave your radar.', begin: (b) => { dummy(b, { x: 60, z: 20 }, 'truck'); dummy(b, { x: 90, z: 30 }); }, done: (b) => b.contacts.list.some((c) => c.marked) },
    { text: 'D-pad ↓: sneak', say: 'D-pad down makes the mech crouch and walk quietly. Press it again to stand up.', begin: (b) => { b.tool = 'sneak'; }, done: (b) => b.player.silent },
    ...[true, false].map((bumper): Lesson => ({
      text: bumper ? 'Hold RB: choose another tool with the right stick' : 'Hold Y: choose another tool with the right stick',
      say: 'Sneaking is only one of your tools. Hold the button, point at another one and let go. D-pad down uses it.',
      needs: (b) => b.bumper === bumper, begin: (b) => { b.tool = 'sneak'; }, done: (b) => b.tool !== 'sneak',
    })),
    { text: 'D-pad →: drop flares', say: 'D-pad right drops flares against missiles. Hold it for the special ability of your mech.', done: (b) => b.kit.flaring > 0 },
    { text: 'D-pad ←: give your wingman an order', say: 'D-pad left commands your wingman. Each press gives the order that the display shows.', needs: (b) => b.wingmen.length > 0, begin: (b) => { ordered = b.wingmen[0]?.ai!.order; }, done: (b) => b.wingmen[0]?.ai!.order !== ordered },
    { text: 'Destroy the remaining targets', say: 'Hold X to target the enemy you aim at, hold L3 for cruise control. Now finish the exercise.', done: (b) => b.hostiles().length === 0 },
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
      b.addObjective({ id: 'kill', text: 'Destroy the command vehicle', marker: CAMP, step: 1, steps: 2 });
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
      for (const [x, z] of [[40, -575], [-40, -690], [95, -650]] as const) b.addSquad(1, { x, z });
      b.radio('Nobody knows you are here. Keep to the valleys and stay out of their sight.');
    },
    update(b, dt) {
      const officer = b.hostiles('officer')[0];
      const kill = b.objective('kill');
      if (officer) {
        if (distance2d(officer.mech, b.player.mech) < 700) kill.marker = { x: officer.mech.x, z: officer.mech.z };
      } else if (kill.state === 'active') {
        b.settle('kill', 'done');
        b.addObjective({ id: 'leave', text: 'Get to the extraction point', marker: HOME, step: 2, steps: 2 });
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

// ---- Chasm and laboratory -------------------------------------------------------------------

const LANDING = { x: 0, z: 660 };

function vault(): MissionScript {
  let copied = 0;
  let warned = false;
  let hinted = false;
  const below = (b: Battle) => b.arena.terrain.indoors(b.player.mech.x, b.player.mech.z, b.player.mech.y);
  const post = (u: Unit, p: Vec2) => Object.assign(u.ai!, { post: p });
  const guard = (u: Unit) => Object.assign(u.ai!, { zone: YARD, post: { x: u.mech.x, z: u.mech.z } });
  const intact = (b: Battle, tag: string) => b.arena.buildings.filter((x) => x.tag === tag && !x.dead);
  /** Without power it is dark, turrets sleep and locks let go. */
  const cut = (b: Battle) => {
    if (b.dark) return;
    b.dark = true;
    // All of them, because without power no panel could open them again.
    for (const door of ['lock', 'side', 'shutter']) b.moveDoors(door, true);
    for (const u of b.hostiles()) {
      if (!b.arena.terrain.indoors(u.mech.x, u.mech.z, u.mech.y)) continue;
      u.ai!.sight *= u.chassis.kind === 'turret' ? 0 : 0.55;
      u.ai!.alerted = false;
    }
  };
  return staged([
    {
      text: 'Clear the far side of the chasm', say: 'They hold the far side of the chasm. Thin them out from here before you cross.', marker: nearest('rim', BRIDGE), progress: count('rim'),
      done: (b) => left(b, 'rim') === 0,
    },
    {
      text: 'Get through the blast door', say: 'The way is clear. The panel at their hangar can patch up your armor once. Then open the blast door at its panel, or shoot it to pieces.', marker: DOOR,
      done: (b) => intact(b, 'gate').every((x) => x.open),
    },
    {
      text: 'Fight your way through the hall', say: 'You are on your own down there. Nothing from above will reach you.', marker: around('hall', HALL), progress: count('hall'),
      done: (b) => left(b, 'hall') === 0 || (below(b) && (b.player.mech.z < CROSSING.z + 25 || Math.abs(b.player.mech.x) > 118)),
    },
    {
      text: 'Destroy the core of the laboratory', say: 'The core lies behind a locked door in the east wing. A panel in the west wing opens it. Or find another way: cracked walls do not hold much.', marker: CORE,
      done: (b) => intact(b, 'core').length === 0,
      after(b) {
        cut(b);
        b.settle('data', 'failed');
      },
    },
    {
      text: 'Get out of the mountain', say: 'The core is gone, and so is the light. Something is moving in the hall. Get out of there!', marker: { x: DOOR.x, z: DOOR.z + 35 }, delay: 3,
      begin(b) {
        // They come close and with blades; in the dark that is enough.
        const hunt = (chassis: ChassisId, weapons: Record<string, WeaponId | null>, at: Vec2, way: Vec2[]) => {
          const u = b.addMech(1, variant(chassis, weapons, 0.5), at, { skill: 0.3, sight: 105, tag: 'dark' });
          drive(u, way, 0.5);
        };
        hunt('rys', { ra1: null, la1: 'saber', rt1: null, ct1: null }, { x: 0, z: -420 }, [CROSSING, { x: 132, z: -468 }, { x: 132, z: -380 }, { x: 60, z: -312 }]);
        hunt('sakal', { la1: 'laserM', lt1: null, ra1: 'saw' }, { x: -70, z: -270 }, [{ x: -25, z: -240 }, { x: 28, z: -260 }, { x: 28, z: -350 }, { x: -28, z: -330 }]);
      },
      done: (b) => !below(b) && b.player.mech.z > DOOR.z,
    },
    {
      text: 'Get to the extraction point', say: 'Good to see you in daylight. They have called for help, so do not wait for them. Back across the chasm.', marker: LANDING, delay: 1,
      begin(b) {
        guard(b.addMech(1, variant('sakal', {}, 0.5), { x: -150, z: 190 }, { skill: 0.3, sight: 420 }));
        b.addVehicle(1, 'heli', { x: 330, z: 330 }, { sight: 2000 });
      },
      done: (b) => near(b, LANDING, 42),
    },
  ], {
    start(b) {
      b.panels = b.arena.buildings.filter((x) => x.kind === 'console').map((x) => ({ console: x, door: x.tag.slice(6), held: 0 }));
      b.addObjective({ id: 'data', text: 'Copy the research data in the west wing', marker: RECORDS, bonus: true });
      // Who is there differs from one time to the next.
      const heavy = b.random() < 0.5;
      const rim = { skill: 0.4, tag: 'rim', sight: 480 };
      b.addVehicle(1, 'turret', { x: heavy ? -96 : 88, z: 262 }, { tag: 'rim', sight: 420 });
      if (heavy) guard(b.addMech(1, variant('kondor', { lt1: null }, 0.65), { x: 0, z: 190 }, rim));
      else for (const x of [-50, 60]) guard(b.addMech(1, variant('sakal', { la1: 'laserL' }, 0.8), { x, z: 200 }, rim));
      guard(b.addVehicle(1, 'tank', { x: heavy ? 40 : -10, z: 235 }, { tag: 'rim', sight: 440 }));
      guard(b.addVehicle(1, heavy ? 'tank' : 'truck', { x: -110, z: 180 }, { tag: 'rim', sight: 440 }));
      for (const x of [-30, 24]) b.addSquad(1, { x, z: 268 }, { tag: 'rim' });

      const hall = { skill: 0.3, tag: 'hall', sight: 260 };
      if (heavy) {
        post(b.addMech(1, variant('sakal', { la1: 'laserM', lt1: null, ra1: 'cannonL' }, 0.8), { x: 66, z: -300 }, hall), { x: 66, z: -300 });
        post(b.addMech(1, variant('rys', { rt1: null }, 0.45), { x: -60, z: -300 }, hall), { x: -60, z: -300 });
      }
      else post(b.addMech(1, variant('kondor', { rt1: null, la1: 'arc' }, 0.65), { x: 40, z: -350 }, hall), { x: 40, z: -350 });
      if (!heavy) post(b.addVehicle(1, 'tank', { x: -30, z: -330 }, { tag: 'hall', sight: 240 }), { x: -30, z: -330 });
      for (const [x, z] of [[-60, -235], [30, -240], [0, -375]] as const) b.addSquad(1, { x, z }, { tag: 'hall' });

      b.addSquad(1, { x: 0, z: -470 });
      drive(b.addMech(1, variant('rys', { rt1: null }, 0.45), { x: 132, z: -468 }, { skill: 0.3, sight: 130 }), [{ x: 132, z: -468 }, { x: 132, z: -585 }], 0.3);
      for (const [x, z] of [[-132, -560], [132, -625]] as const) b.addSquad(1, { x, z });
      b.addVehicle(1, 'turret', { x: 160, z: -725 }, { sight: 150 });
    },
    update(b, dt) {
      const data = b.objective('data');
      if (data.state === 'active') {
        copied = below(b) && near(b, RECORDS, 24) ? copied + dt : Math.max(0, copied - dt);
        data.progress = copied > 0 ? `${Math.round((copied / 8) * 100)} %` : '';
        if (copied >= 8) {
          b.settle('data', 'done');
          b.radio('We have the data. Good work.');
        }
      }
      if (!b.dark && intact(b, 'power').length === 0) {
        cut(b);
        b.radio('You have cut their power. The turrets are asleep and the locks are open, but you will not see much either.');
      }
      if (!hinted && b.arena.buildings.some((x) => x.kind === 'crack' && x.dead)) {
        hinted = true;
        b.radio('That wall was hiding a passage. Good eye.');
      }
      if (!warned && b.arena.buildings.some((x) => x.kind === 'deck' && x.dead)) {
        warned = true;
        b.radio('The bridge is broken. You will have to go through the bottom, or jump.');
      }
    },
  });
}

// ---- Test range -----------------------------------------------------------------------------

interface Mark {
  kind: VehicleId | ChassisId;
  x: number;
  /** Metres in front of the start */
  far: number;
  /** Walks this far to both sides */
  roam?: number;
}
const MARKS: Mark[] = [
  { kind: 'tank', x: -28, far: 100 }, { kind: 'sakal', x: 26, far: 150 }, { kind: 'truck', x: -60, far: 230 }, { kind: 'scout', x: 0, far: 300, roam: 75 },
  { kind: 'kondor', x: 40, far: 400 }, { kind: 'tank', x: -95, far: 415 }, { kind: 'heli', x: 60, far: 340, roam: 60 }, { kind: 'rys', x: 0, far: 520, roam: 90 },
  { kind: 'turret', x: -50, far: 650 }, { kind: 'tank', x: 40, far: 800 }, { kind: 'kolos', x: -20, far: 1000 }, { kind: 'turret', x: 60, far: 1130 },
  // For trying flares, shield, cloak and silent running
  { kind: 'truck', x: 165, far: 190 },
];
const isVehicle = (kind: Mark['kind']): kind is VehicleId => kind in VEHICLES;

function range(): MissionScript {
  const units: Unit[] = [];
  const history: [time: number, damage: number][] = [];
  const place = (b: Battle, m: Mark): Unit => {
    const z = 620 - m.far;
    const u = isVehicle(m.kind) ? b.addVehicle(1, m.kind, { x: m.x, z }, { sight: 0 }) : b.addMech(1, variant(m.kind), { x: m.x, z }, { sight: 0 });
    if (m.roam) Object.assign(u.ai!, { patrol: [{ x: m.x - m.roam, z }, { x: m.x + m.roam, z }], pace: 0.4 });
    else u.ai!.post = { x: m.x, z };
    return u;
  };
  return {
    start(b) {
      b.guarded = true;
      b.sparring = true;
      for (const m of MARKS) units.push(place(b, m));
      b.addObjective({ id: 'damage', text: 'Damage in the last 5 s:' });
      b.addObjective({ id: 'live', text: 'D-pad ←: the selected target fights you', bonus: true });
      b.addObjective({ id: 'back', text: 'Menu: back to the hangar', bonus: true });
    },
    update(b, dt) {
      units.forEach((u, i) => {
        // An abandoned machine stays long enough to be looked at.
        if ((u.deadFor ?? 0) < (u.disabled ? 12 : 2.5)) return;
        // Past the time after which wrecks are cleared away
        u.deadFor = 999;
        const next = (units[i] = place(b, MARKS[i]!));
        // Whoever was fighting goes on fighting.
        if (awake(u)) rouse(next, true);
      });
      const foes = units.filter((u) => awake(u) && u.deadFor === null).length;
      b.objective('live').progress = foes ? `(${foes})` : '';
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
      for (const d of Object.values(p.devices)) if (d.active <= 0) d.charge = Math.min(1, d.charge + dt * 0.15);
    },
  };
}

const FOREST_ROAD: MissionDef = {
  id: 'timber', name: 'Timberline', place: 'Forest highlands, morning', type: 'Assault', biome: 'forest', threat: 3, pay: 4_000_000,
  brief: 'The whole company attacks along the forest road, and your mech leads it. Tanks and infantry follow you. Take the village, silence the artillery in the woods, hold the crossroads and destroy the headquarters.',
  goals: ['Take the village', 'Silence both gun batteries', 'Hold the crossroads', 'Destroy the headquarters', 'Bonus: destroy the Colossus'],
  start: { x: -120, z: 790 }, heading: 0, wingman: 'sakal', seed: 14, size: 2016, route: [VILLAGE, GUNS_WEST, FORK, HQ],
  flats: [
    { x: -120, z: 790, radius: 60, level: 10 }, { ...VILLAGE, radius: 95, level: 14 }, { ...FORK, radius: 55, level: 18 }, { ...GUNS_WEST, radius: 42, level: 26 }, { ...GUNS_EAST, radius: 42, level: 26 },
    { ...HQ, radius: 105, level: 30 }, { x: 45, z: -380, radius: 34, level: 24 },
  ],
  roads: [[0, 1], [1, 2], [1, 3], [2, 3], [2, 4], [2, 6], [6, 5], [4, 5]],
  buildings: [
    ...([[-105, 380, 0], [-15, 385, 1], [-112, 335, 1], [-8, 315, 1], [-95, 262, 0], [-28, 285, 0], [-118, 300, 1]] as const).map(([x, z, k]) => at(k ? 'blockA' : 'blockB', x, z, { wide: 0.55, tall: k ? 0.36 : 0.5, turned: k === 1 })),
    at('ruin', -60, 262, { wide: 0.55, tall: 0.6 }), at('shed', -40, 372), at('shed', -84, 312, { turned: true }), at('barracks', -30, 245), at('crates', -72, 352), at('stack', -135, 260, { tall: 0.5 }),
    ...[GUNS_WEST, GUNS_EAST].flatMap((p) => [at('crates', p.x - 30, p.z), at('crates', p.x + 30, p.z, { turned: true }), at('shed', p.x, p.z - 30)]),
    at('ruin', 105, -85, { wide: 0.6, tall: 0.5, turned: true }), at('shed', 20, -90),
    at('bunker', HQ.x, HQ.z - 35, { team: 1, tag: 'hq', tall: 1.2 }), at('comms', HQ.x + 40, HQ.z - 20, { team: 1, tag: 'hq' }), at('generator', HQ.x - 45, HQ.z - 10, { team: 1, tag: 'hq' }),
    at('barracks', HQ.x - 60, HQ.z + 30, { team: 1, turned: true }), at('barracks', HQ.x - 75, HQ.z + 30, { team: 1, turned: true }), at('hangar', HQ.x + 72, HQ.z + 10, { team: 1, turned: true }), at('fuel', HQ.x + 62, HQ.z - 40, { team: 1 }), at('crates', HQ.x + 5, HQ.z + 48, { team: 1 }),
  ],
  script: timber,
};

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
    brief: 'The enemy has built a supply base in the canyon. A platoon of tanks goes with you. Fight past the guards, burn the fuel and get to the extraction point. The heat slows your cooling.',
    goals: ['Break through the checkpoint in the gorge', 'Stop the convoy before it reaches the base', 'Destroy 5 supply structures', 'Reach the extraction point', 'Bonus: destroy the comms tower'],
    start: { x: -60, z: 620 }, heading: 0, wingman: 'sakal', seed: 21, route: [GATE, CROSS, BASE, PICKUP],
    flats: [{ ...BASE, radius: 110 }, { x: -60, z: 620, radius: 50, level: 12 }, { ...PICKUP, radius: 40 }, { x: 420, z: -300, radius: 35 }, { ...GATE, radius: 42 }, { ...CROSS, radius: 40 }, { ...EAST, radius: 32 }],
    roads: [[1, 4], [4, 5], [5, 0], [0, 2], [3, 0], [6, 5], [4, 2]],
    buildings: [
      at('fuel', 40, -420, { team: 1, tag: 'raid' }), at('fuel', 62, -440, { team: 1, tag: 'raid' }), at('fuel', 40, -462, { team: 1, tag: 'raid' }),
      at('generator', 110, -430, { team: 1, tag: 'raid' }), at('generator', 110, -462, { team: 1, tag: 'raid' }),
      at('comms', 150, -455, { team: 1, tag: 'comms' }), at('hangar', 165, -395, { team: 1, turned: true }),
      at('barracks', 20, -375, { team: 1 }), at('barracks', 20, -392, { team: 1 }), at('crates', 85, -375, { team: 1 }), at('crates', 92, -384, { team: 1, turned: true }),
      at('gantry', 192, -448, { team: 1, tall: 1.1 }), at('stack', -30, -438, { team: 1, tall: 0.85 }), at('stack', -14, -450, { team: 1, tall: 1.05 }),
      at('bunker', -22, -478, { team: 1 }), at('crane', 82, -478, { team: 1, tall: 0.75 }), at('shed', -18, -392, { team: 1 }), at('shed', -18, -404, { team: 1, turned: true }), at('shed', 150, -352, { team: 1, wide: 1.3 }),
      // Left over from an older settlement along the way
      at('ruin', 160, -30, { turned: true }), at('ruin', 158, 30, { wide: 0.6, tall: 0.7 }), at('shed', 135, 0), at('ruin', -290, -160, { tall: 1.25 }), at('stack', -250, -130, { tall: 0.7 }),
      at('shed', -100, 352, { turned: true }), at('bunker', -60, 295, { team: 1, wide: 0.4, tall: 0.7 }), at('crates', -20, 358), at('crates', -84, 322, { team: 1 }), at('crates', -34, 318, { team: 1, turned: true }), at('comms', -110, 322, { team: 1, tall: 0.5 }), at('gantry', 360, -600, { tall: 1.4 }), at('gantry', -320, -600, { tall: 1.2 }), at('stack', 520, -100, { tall: 1.4 }),
    ],
    script: canyon,
  },
  icefield: {
    id: 'icefield', name: 'White Line', place: 'Polar station, dawn', type: 'Defence', biome: 'arctic', threat: 3, pay: 3_200_000,
    brief: 'The polar station powers the whole region. Its garrison is small. Hold the reactor with it until you have beaten four attack waves, each from another side. The frost cools your mech, so you can fire more.',
    goals: ['Beat the column from the north', 'Throw back the attack from the northeast', 'Stop the landing in the west', 'Destroy the heavy mech', 'Bonus: save all generators'],
    start: { x: 0, z: 70 }, heading: 0, wingman: 'sakal', seed: 34, route: [NORTH, PASS, WEST, { x: -340, z: -300 }],
    flats: [{ x: 0, z: 0, radius: 130 }, { x: -340, z: -300, radius: 45 }, { ...PASS, radius: 45 }, { ...NORTH, radius: 45 }, { ...WEST, radius: 45 }],
    roads: [[1, 0], [2, 0], [3, 0], [4, 0], [4, 1]],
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
    id: 'harbor', name: 'Night Shift', place: 'Port city, night', type: 'Assassination', biome: 'city', threat: 4, pay: 4_400_000,
    brief: 'A garrison led by the pilot of a Colossus holds the city. Infantry waits in the narrow streets. Clear the way for the gunships, find him in the square on the hill and destroy him. Jump jets will take you onto the roofs.',
    size: 2016,
    goals: ['Clear the roadblock', 'Destroy both AA towers', 'Destroy the commander', 'Withdraw to the harbour area', 'Bonus: destroy the whole garrison'],
    start: { x: 62, z: 745 }, heading: 0, wingman: 'kondor', seed: 5, route: [BLOCKADE, TOWERS[0], PLAZA, DOCKS],
    flats: [], roads: [], buildings: [
      ...cityBlocks([{ ...PLAZA, radius: 62 }, { ...DOCKS, radius: 34 }, ...TOWERS.map((p) => ({ ...p, radius: 14 }))]),
      at('crates', -26, 404), at('crates', 8, 418, { turned: true }), at('ruin', -128, -352, { wide: 0.6, tall: 0.8, turned: true }), at('bunker', -60, -384, { team: 1, wide: 0.7 }), at('comms', -30, -368, { team: 1 }),
    ], script: harbor,
  },
  timber: FOREST_ROAD,
  // The same map and the same goals, but the wood is alive. Timberline itself stays as it was.
  wildfire: {
    ...FOREST_ROAD, id: 'wildfire', name: 'Wildfire', place: 'Forest highlands, dry summer', type: 'Trial',
    brief: 'The attack on Timberline once more, in a dry summer. Trees hide whoever stands behind them, trunks stop shots, and everything you hit or walk into falls. Flames and explosions set the wood on fire: the wind drives it, roads stop it, and its heat shuts mechs down. What has burnt down hides nobody.',
    woods: {
      wind: { heading: 0.6, strength: 0.7 },
      // Thick groves beside the roads, where cover and fire matter most
      groves: ([[-190, 610, 65], [0, 560, 60], [-120, 130, 55], [90, 150, 65], [-270, 60, 65], [-330, -90, 45], [170, -20, 50], [-40, -140, 50], [290, -20, 55], [340, -200, 50],
        [-480, -110, 45], [490, -80, 45], [-50, -300, 60], [140, -330, 65], [-70, -460, 45], [160, -480, 45]] as const).map(([x, z, radius]) => ({ x, z, radius })),
    },
  },
  vault: {
    id: 'vault', name: 'Cold Vault', place: 'Ice chasm and laboratory', type: 'Break-in', biome: 'arctic', threat: 4, pay: 4_600_000,
    brief: 'Our client wants a laboratory inside a mountain destroyed. A chasm lies before it, and the guards hold the far side. Cross the bridge under fire or go down to the bottom. Behind the blast door the tunnel leads deep under the ground, where no support reaches you. Panels open and close the doors, cracked walls hide shortcuts, and without the two generators in the hall it is dark. You go alone.',
    goals: ['Clear the far side of the chasm', 'Get through the blast door', 'Destroy the core of the laboratory', 'Get out to the extraction point', 'Bonus: copy the research data'],
    start: { x: 0, z: 690 }, heading: 0, wingman: null, seed: 34, route: [BRIDGE, DOOR, HALL, CORE],
    flats: [{ x: 0, z: 690, radius: 60, level: 20 }], roads: [], works: VAULT, buildings: VAULT_BUILDINGS,
    script: vault,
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
export const MISSION_IDS: MissionId[] = ['canyon', 'timber', 'wildfire', 'icefield', 'harbor', 'valley', 'vault', 'arena'];

export const createArena = (m: MissionDef) => new Arena(new Terrain(m.biome, m.seed, m.flats, m.roads, m.size, m.works), m.buildings, m.woods, [m.start, ...m.flats]);

export function wingmanLoadout(m: MissionDef): Loadout | null {
  return m.wingman ? { ...variant(m.wingman), paint: 1 } : null;
}
