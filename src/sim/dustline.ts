import type { BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import { Beast } from './beast';
import type { VehicleId } from './chassis';
import { garrison, ramparts, type Fort } from './fort';
import { weather } from './hazards';
import type { MissionDef } from './missions';
import { atop, at, count, drive, hunter, intact, labour, left, near, nearest, post, staged, variant, worked, wire } from './stages';
import type { Flat, Road, Terrain } from './terrain';
import { alive } from './unit';
import { distance2d, type Vec2 } from './vec';

/** Dust Line: open desert with a line of outposts, a stretch of sand where something lives, and a fortress with a citadel inside. */

const START = { x: -60, z: 1080 };
const LISTENING: Fort = { x: -430, z: 740, half: 66, gates: ['east'], tag: 'listening' };
const CODES = { x: -455, z: 718 };
const FORTRESS: Fort = { x: 0, z: -720, half: 166, gates: ['south', 'west'], tag: 'fortress' };
const CITADEL: Fort = { x: 0, z: -775, half: 68, gates: ['south'], tag: 'citadel' };
const PLANS = { x: 0, z: -738 };
const EAST = { x: 1090, z: -330 };
const HOME = { x: -960, z: -560 };

interface Outpost extends Vec2 { id: string; name: string; gives: string; radius: number; level?: number }
/** Any three of them have to be taken, and each gives something else for the rest of the mission. */
const OUTPOSTS: readonly Outpost[] = [
  { id: 'depot', name: 'Supply depot', x: -800, z: 280, radius: 92, gives: 'The depot is ours. Its panel repairs your armor, and the team has new plates.' },
  { id: 'battery', name: 'Gun battery', x: -290, z: 330, radius: 74, gives: 'The guns are ours. They fire at whoever shows himself near you.' },
  { id: 'pool', name: 'Motor pool', x: 270, z: 420, radius: 88, gives: 'The motor pool is ours. Two tanks and a missile carrier drive with you from now on.' },
  { id: 'radar', name: 'Radar hill', x: 760, z: 330, radius: 66, level: 40, gives: 'The radar is ours. You see every machine between here and their fortress.' },
  { id: 'field', name: 'Airfield', x: 640, z: -170, radius: 100, gives: 'The airfield is ours. Two gunships fly with you.' },
];
const NEEDED = 3;

const FLATS: Flat[] = [
  { ...START, radius: 50 }, { x: LISTENING.x, z: LISTENING.z, radius: 100, level: 12 },
  ...OUTPOSTS.map(({ x, z, radius, level }) => ({ x, z, radius, level: level ?? 10 })),
  { x: FORTRESS.x, z: FORTRESS.z, radius: 246, level: 14 }, { x: 330, z: -400, radius: 46, level: 10 }, { ...EAST, radius: 46, level: 12 }, { ...HOME, radius: 60, level: 12 }, { x: -60, z: 640, radius: 42, level: 10 }, { x: -430, z: -330, radius: 46, level: 10 },
];
const ROADS: Road[] = [[0, 11], [11, 1], [11, 3], [11, 4], [1, 2], [3, 2], [4, 5], [5, 6], [6, 9], [6, 8], [8, 7], [3, 12], [12, 7], [12, 10]];
/** Mines on the shortest ways: to the listening post, the motor pool, the airfield, both gates of the fortress, and out of there */
const MINED = [
  { x: -160, z: 873, yaw: 0.8 }, { x: 60, z: 498, yaw: -1.6 }, { x: 648, z: -30, yaw: 0.15 },
  { x: 160, z: -518, yaw: 1.45 }, { x: -284, z: -500, yaw: -0.1 }, { x: -500, z: -618, yaw: 1.6 },
];
const CONVOY: Vec2[] = [EAST, { x: 640, z: -262 }, { x: 330, z: -400 }, { x: 160, z: -505 }];

const [depot, battery, pool, radar, field] = OUTPOSTS as [Outpost, Outpost, Outpost, Outpost, Outpost];
const by = (o: Vec2, list: BuildingSpec[]) => list.map((b) => ({ ...b, x: b.x + o.x, z: b.z + o.z }));
const BUILDINGS: BuildingSpec[] = [
  at('ruin', 30, 1010, { wide: 0.6, tall: 0.4 }), at('crates', -120, 1020), at('shed', -140, 1050, { turned: true }),
  // The listening post: over the wall, through the gate, or with a noise
  ...ramparts(LISTENING), at('comms', -462, 700, { team: 1 }), at('comms', -402, 700, { team: 1, tall: 0.7 }), at('barracks', -400, 770, { team: 1, turned: true }), at('crates', -455, 775, { team: 1 }), at('console', -340, 712, { tag: 'panel:listening-gate', turned: true }),
  at('ruin', -250, 700, { wide: 0.5, tall: 0.4, turned: true }), at('crates', -300, 800),
  ...by(depot, [at('hangar', -42, -30, { team: 1 }), at('fuel', 30, -44, { team: 1 }), at('fuel', 46, -30, { team: 1 }), at('crates', -10, 34), at('crates', 10, 44, { turned: true }), at('barracks', 48, 20, { team: 1, turned: true }), at('console', -8, -30, { tag: 'depot-panel' }), at('rampart', -70, 24, { turned: true }), at('rampart', 0, 74, { wide: 0.8 })]),
  ...by(battery, [at('rampart', 0, -52, { wide: 0.9 }), at('rampart', -50, 0, { turned: true, wide: 0.8 }), at('crates', 24, 20), at('crates', 36, 6, { turned: true }), at('shed', -20, 34), at('bunker', 8, -20, { team: 1, wide: 0.5 })]),
  ...by(pool, [at('hangar', -46, 0, { team: 1, turned: true }), at('hangar', 46, -10, { team: 1, turned: true }), at('barracks', 0, -48, { team: 1 }), at('fuel', 24, 44, { team: 1 }), at('crates', -20, 40), at('stack', -64, 44, { tall: 0.5 })]),
  ...by(radar, [at('comms', 0, -10, { team: 1 }), at('generator', 24, 10, { team: 1 }), at('crates', -26, 20), at('barracks', -20, -36, { team: 1 })]),
  ...by(field, [at('hangar', -60, -44, { team: 1 }), at('hangar', -20, -44, { team: 1 }), at('comms', 26, -50, { team: 1, tall: 0.7 }), at('fuel', 62, -30, { team: 1 }), at('fuel', 62, -12, { team: 1 }), at('crates', 40, 40), at('barracks', -70, 30, { team: 1, turned: true })]),
  // Wrecks and rocks to hide behind on the way
  at('ruin', 180, 60, { wide: 0.5, tall: 0.3 }), at('ruin', -120, -60, { wide: 0.5, tall: 0.35, turned: true }), at('stack', 400, -40, { tall: 0.6, falls: 0.9 }), at('ruin', 330, -330, { wide: 0.5, tall: 0.4 }), at('ruin', -500, -250, { wide: 0.5, tall: 0.4, turned: true }),
  // The fortress: two rings of walls. A cracked stretch in the east, a gate house with a panel at each gate.
  ...ramparts(FORTRESS).map((b) => (b.kind === 'rampart' && b.x > 160 && Math.abs(b.z + 700) < 30 ? { ...b, kind: 'crack' as const, hp: 260, tag: 'breach', tall: 0.65, wide: (b.wide ?? 1) * 1.33 } : b)), ...ramparts(CITADEL),
  at('console', 40, -532, { tag: 'panel:fortress-gate' }), at('console', -188, -684, { tag: 'panel:fortress-gate', turned: true }), at('console', 34, -684, { team: 1, tag: 'panel:citadel-gate' }),
  at('keep', 0, -794, { team: 1, tag: 'keep' }), at('barracks', -110, -610, { team: 1 }), at('barracks', -76, -610, { team: 1 }), at('barracks', -130, -640, { team: 1, turned: true }), at('hangar', 116, -612, { team: 1 }), at('hangar', 122, -668, { team: 1, turned: true }),
  at('fuel', 118, -840, { team: 1 }), at('fuel', 134, -826, { team: 1 }), at('generator', -120, -850, { team: 1 }), at('comms', -130, -780, { team: 1 }), at('crates', 60, -610), at('crates', -30, -640, { turned: true }), at('crates', 96, -760, { turned: true }), at('console', -96, -850, { team: 1, tag: 'panel:service' }),
  at('shed', HOME.x - 40, HOME.z), at('crates', HOME.x + 30, HOME.z - 30),
];

/** Loose sand: away from roads, camps and rock */
export const loose = (t: Terrain) => (x: number, z: number) => {
  if (z > 250 || z < -536 || Math.abs(x) > 900) return false;
  // Up to the walls of the fortress
  if (FLATS.some((f) => f.x !== FORTRESS.x && distance2d(f, { x, z }) < f.radius * 1.15)) return false;
  const k = Math.round((z + t.size / 2) / 6) * (t.cells + 1) + Math.round((x + t.size / 2) / 6);
  return (t.tracks[k] ?? 0) < 0.05 && t.height(x, z) < 21;
};

function dustLine(): MissionScript {
  const taken = new Set<string>();
  let last: Outpost = OUTPOSTS[1]!;
  let codes = false;
  let sent = 0;
  let salvo = 0;
  let sweep = 0;
  let warned = false;
  let reserve = false;
  let waves = 0;
  /** Whether the radio has said what the engineers are for */
  let introduced = false;
  const party = (b: Battle, kinds: VehicleId[], from: Vec2, tag: string) => kinds.forEach((kind, i) => b.addVehicle(1, kind, { x: from.x + (i % 3) * 16 - 16, z: from.z + Math.floor(i / 3) * 16 }, { tag, sight: 2000 }));
  const patrol = (b: Battle, kind: VehicleId, o: Vec2, r: number, tag: string, turn = 0) => {
    const way = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: o.x + i! * r, z: o.z + j! * r }));
    const route = [...way.slice(turn), ...way.slice(0, turn)];
    drive(b.addVehicle(1, kind, route[0]!, { tag, sight: 260 }), route, 0.28);
  };
  const free = () => OUTPOSTS.filter((o) => !taken.has(o.id));
  const next = (b: Battle) => free().sort((p, q) => distance2d(p, b.player.mech) - distance2d(q, b.player.mech))[0] ?? null;

  const reward = (b: Battle, o: Outpost) => {
    const { mech } = b.player;
    if (o.id === 'depot') {
      b.panels.push({ console: b.arena.buildings.find((x) => x.tag === 'depot-panel')!, door: 'service', held: 0 });
      if (b.crew) b.crew.plates = Math.max(b.crew.plates, 170);
    }
    if (o.id === 'pool') for (const [i, kind] of (['tank', 'truck', 'tank'] as const).entries()) b.addVehicle(0, kind, { x: o.x - 14 + i * 14, z: o.z }, { tag: 'company' }).ai!.leader = b.player;
    if (o.id === 'field') for (const i of [0, 1]) b.addVehicle(0, 'heli', { x: o.x - 40 + i * 30, z: o.z + 10 }, { tag: 'company' }).ai!.leader = b.player;
    if (o.id === 'battery') salvo = b.time + 5;
    b.disturb(mech, 500, 0.4);
  };
  /** Outposts can be taken from the second stage to the end. */
  const capture = (b: Battle, dt: number) => {
    for (const o of free()) {
      // The team can do it while the player fights somewhere else.
      const s = b.site(o.id);
      s.open = left(b, o.id) === 0;
      if (!s.open) continue;
      if (near(b, o, 45)) s.worked += dt;
      if (s.worked < s.time) continue;
      s.done = true;
      taken.add(o.id);
      last = o;
      for (const x of b.arena.buildings) if (x.team === 1 && distance2d(x, o) < o.radius) x.team = 0;
      reward(b, o);
      b.report({ type: 'notice', text: `${o.name.toUpperCase()} TAKEN` });
      b.radio(o.gives);
    }
  };
  const support = (b: Battle) => {
    if (taken.has('battery') && b.time > salvo) {
      const at = b.hostiles().filter((u) => u.chassis.kind !== 'air' && u.target && distance2d(u.mech, b.player.mech) < 420 && distance2d(u.mech, b.player.mech) > 55)[0];
      salvo = b.time + (at ? 24 : 2);
      if (at) {
        b.report({ type: 'notice', text: 'OUR GUNS ARE FIRING' });
        for (let i = 0; i < 5; i++) b.bombard({ x: at.mech.x + (b.random() - 0.5) * 26, z: at.mech.z + (b.random() - 0.5) * 26 }, b.player, 260 + i * 60);
      }
    }
    if (taken.has('radar') && b.time > sweep) {
      sweep = b.time + 3;
      for (const u of b.hostiles()) if (distance2d(u.mech, b.player.mech) < 900) b.contacts.report(u, false);
    }
  };
  const inside = (b: Battle, f: Fort) => Math.abs(b.player.mech.x - f.x) < f.half - 8 && Math.abs(b.player.mech.z - f.z) < f.half - 8;

  return staged([
    {
      text: 'Copy the gate codes in the listening post', how: 'Get inside and stay at the CODES mark until the bar is full. The panel outside opens the gate.', say: 'That listening post has the codes for the gates of their fortress. If they raise the alarm, they change them. Light mechs climb the wall, the others open the gate from the panel outside.',
      marker: CODES, progress: worked('codes'),
      update(b) {
        if (introduced || !b.crew?.offer(b)) return;
        introduced = true;
        b.radio('Your six engineers copy codes faster than you can. D-pad left sends them out and calls them back.');
      },
      done: (b) => b.site('codes').done,
      after(b) {
        codes = b.alarms === 0;
        b.settle('codes', codes ? 'done' : 'failed');
        if (codes) b.radio('We have the codes. The panels at the gates of the fortress will obey you.');
        else {
          b.panels = b.panels.filter((p) => p.door !== 'fortress-gate');
          b.radio('They have changed the codes already. We will find another way in.');
        }
      },
    },
    {
      text: 'Take three of the five outposts', how: 'Destroy the guards of an outpost, then stand in its middle for a few seconds.', say: 'Five outposts hold the line. Three are enough, and each one gives you something for the rest of the way: repairs, guns, tanks, eyes or gunships. They are on your map.',
      marker: next, progress: () => `${taken.size}/${NEEDED}`, delay: 4,
      begin(b) {
        b.weather = weather({ calm: 95, blow: 38, wait: 80, sight: 130 });
        b.addObjective({ id: 'all', text: 'Take all five outposts', bonus: true });
      },
      update(b) {
        b.objective('all').progress = `${taken.size}/5`;
      },
      done: () => taken.size >= NEEDED,
    },
    {
      text: 'Hold the outpost', how: 'Two waves. The mark shows the nearest attacker.', say: 'They want it back. Hold your ground until the storm covers us.', marker: (b) => nearest('counter', last)(b), progress: (b) => `${count('counter')(b)}, wave ${Math.min(waves, 2)}/2`, delay: 5,
      update(b) {
        if (waves < 2 && left(b, 'counter') === 0) {
          const angle = b.random() < 0.5 ? 0.5 : -0.5;
          const from = { x: Math.max(-1080, Math.min(1080, last.x + Math.sin(angle) * 300)), z: last.z - Math.cos(angle) * 300 };
          if (waves++ === 0) party(b, ['scout', 'drone', 'drone', 'tank', 'drone'], from, 'counter');
          else {
            party(b, ['tank', 'mender', 'scout'], from, 'counter');
            b.addMech(1, variant('sakal', { la1: 'laserM' }, 0.8), { x: from.x, z: from.z - 20 }, { skill: 0.4, sight: 2000, tag: 'counter' });
          }
        }
      },
      done: (b) => waves === 2 && left(b, 'counter') === 0,
    },
    {
      text: 'Stop the command convoy', how: 'Destroy the command truck before it reaches the fortress.', say: 'A command truck is on the eastern road, with an escort. If it reaches the fortress, the garrison will be waiting for you. Tall things fall well across roads.', marker: nearest('truck', EAST), delay: 4,
      begin(b) {
        const list: VehicleId[] = ['scout', 'tank', 'truck', 'warden', 'tank'];
        list.forEach((kind, i) => {
          const command = i === 2;
          const u = b.addVehicle(1, kind, { x: EAST.x - 30 + i * 22, z: EAST.z + (i % 2) * 12 }, { tag: command ? 'truck' : 'convoy', sight: 260, ...(command && { name: 'Command truck' }) });
          drive(u, [...CONVOY.slice(1), { x: 60, z: -500 }], 0.36);
        });
      },
      progress: (b) => `${left(b, 'truck') + left(b, 'convoy')} left`,
      done: (b) => left(b, 'truck') === 0,
      missed: (b) => b.hostiles('truck').some((u) => distance2d(u.mech, CONVOY[3]!) < 60),
      after(b) {
        if (left(b, 'truck') === 0) return b.radio('Their commander has no idea what is coming. Good.');
        reserve = true;
        for (const u of b.hostiles('truck')) u.deadFor = 0, b.units = b.units.filter((x) => x !== u);
        b.addMech(1, variant('rys', {}, 0.8), { x: 60, z: -640 }, { skill: 0.4, sight: 320, tag: 'fortress' });
        b.radio('The truck is inside. They know about you now, and they have doubled the guard.');
      },
    },
    {
      text: 'Get into the fortress', how: 'Gate panel, cracked eastern wall, cable, or over the wall in a light mech.', say: 'Now the fortress. Panels at the south and west gates, if you have the codes. The eastern wall is cracked. Light mechs can climb in, the cable lifts all but a Colossus, or lead the thing in the sand to their southern wall.', delay: 4,
      marker: (b) => (codes || !intact(b, 'breach').length ? { x: FORTRESS.x, z: FORTRESS.z + 100 } : { x: 215, z: -706 }),
      done: (b) => inside(b, FORTRESS),
    },
    {
      text: 'Copy the war plans in the citadel', how: 'A panel in the yard opens the citadel. Stay at the PLANS mark until the bar is full.', say: 'You are in. The plans are in the citadel, in front of the keep. Its gate has a panel in the yard.', marker: PLANS, progress: worked('plans'),
      begin(b) {
        b.site('plans').open = true;
      },
      done: (b) => b.site('plans').done,
    },
    {
      text: 'Bring down the keep', how: 'Fire at the building itself. Ammunition: BREACHING. An air strike takes about half of it.', say: 'That is all of it. Now bring down the keep. Breaching rounds are made for this.', marker: PLANS, progress: (b) => `${Math.round(((intact(b, 'keep')[0]?.hp ?? 0) / 620) * 100)} %`, delay: 1,
      done: (b) => intact(b, 'keep').length === 0,
    },
    {
      text: 'Destroy the fortress commander', how: 'A Colossus, slow to turn. Keep a wall between you while you reload.', say: 'Their commander is coming down to you in person. A Colossus. Use the walls.', marker: nearest('boss', FORTRESS), delay: 2,
      begin(b) {
        const boss = b.addMech(1, variant('kolos', {}, 0.8), { x: 40, z: -600 }, { skill: 0.5, sight: 2000, tag: 'boss', name: 'Commander' });
        boss.ai!.zone = { west: -300, east: 300, north: -890, south: -420 };
        b.addVehicle(1, 'warden', { x: 64, z: -640 }, { sight: 2000, tag: 'guard' });
        if (reserve) b.addVehicle(1, 'mender', { x: 90, z: -640 }, { sight: 2000, tag: 'guard' });
      },
      done: (b) => left(b, 'boss') === 0,
    },
    {
      text: 'Get to the extraction point in the west', how: 'Leave the fight. Go to the mark.', say: 'He is down. The whole desert is awake now, so do not fight it. Go west through the storm.', marker: HOME,
      begin(b) {
        b.weather = { ...weather({ calm: 0, blow: 9999, wait: 0, sight: 150 }), force: b.weather?.force ?? 0 };
        party(b, ['scout', 'scout', 'drone', 'drone'], { x: 20, z: -480 }, 'chase');
        b.addVehicle(1, 'tank', { x: -620, z: -470 }, { sight: 260 });
        b.addSquad(1, { x: -760, z: -540 }, {});
      },
      done: (b) => near(b, HOME, 42),
      after(b) {
        b.settle('all', taken.size === 5 ? 'done' : 'failed');
      },
    },
  ], {
    mend: 0.18,
    start(b) {
      b.guarded = true;
      b.alarmReach = 420;
      b.fauna.wary = true;
      wire(b);
      b.addCrew();
      b.beast = new Beast({ x: 60, z: -160 }, 'sand', loose(b.arena.terrain));
      for (const f of MINED) b.fields.lay(b, { ...f, long: 40, wide: 50 });
      b.addSite('codes', 'CODES', CODES, 9);
      for (const o of OUTPOSTS) b.addSite(o.id, o.name.toUpperCase(), o, 6, false);
      b.addSite('plans', 'PLANS', PLANS, 14, false);
      b.addObjective({ id: 'codes', text: 'Copy the codes without an alarm', bonus: true });
      garrison(b, LISTENING, { inside: ['scout'], outside: ['tank'], towers: 1, squads: 2, sight: 210 });
      // What stands at the outposts is never quite the same.
      const some = <T>(list: readonly T[]) => list[Math.floor(b.random() * list.length)]!;
      patrol(b, 'tank', depot, 60, 'depot');
      patrol(b, some(['scout', 'warden']), depot, 24, 'depot', 2);
      atop(b, 'turret', { x: depot.x - 70, z: depot.z + 24 }, { tag: 'depot', sight: 230 });
      for (const i of [-1, 1]) post(b.addVehicle(1, 'truck', { x: battery.x + 26 * i, z: battery.z - 4 }, { tag: 'battery', sight: 420 }));
      patrol(b, 'scout', battery, 58, 'battery', 1);
      atop(b, 'pillbox', { x: battery.x, z: battery.z - 52 }, { tag: 'battery', sight: 220 });
      patrol(b, 'tank', pool, 62, 'pool');
      patrol(b, some(['tank', 'apc']), pool, 26, 'pool', 2);
      post(b.addMech(1, variant('rys', {}, 0.7), { x: pool.x, z: pool.z + 12 }, { skill: 0.35, sight: 260, tag: 'pool' }));
      b.addVehicle(1, 'flak', { x: radar.x + 30, z: radar.z - 24 }, { tag: 'radar', sight: 300 });
      b.addVehicle(1, 'turret', { x: radar.x - 36, z: radar.z - 6 }, { tag: 'radar', sight: 260 });
      patrol(b, 'scout', radar, 40, 'radar');
      patrol(b, 'tank', field, 66, 'field');
      b.addVehicle(1, 'flak', { x: field.x + 10, z: field.z + 36 }, { tag: 'field', sight: 300 });
      const heli = b.addVehicle(1, 'heli', { x: field.x, z: field.z }, { tag: 'field', sight: 300 });
      drive(heli, [{ x: field.x, z: field.z }, { x: 380, z: 60 }, { x: 760, z: 200 }], 0.25);
      for (const o of OUTPOSTS) b.addSquad(1, { x: o.x + 18, z: o.z + 22 }, { tag: o.id });
      garrison(b, FORTRESS, { inside: ['tank', 'scout', 'tank'], outside: ['tank', 'scout'], towers: 3, squads: 4, sight: 240 });
      garrison(b, CITADEL, { inside: ['warden'], outside: [], towers: 2, squads: 1, sight: 200 });
      const stalker = b.addMech(1, hunter(0.7), { x: -300, z: -380 }, { skill: 0.4, sight: 380, name: 'Hunter' });
      drive(stalker, [{ x: -430, z: -330 }, { x: -200, z: -470 }, { x: 330, z: -400 }], 0.3);
      for (const f of OUTPOSTS) b.fauna.add(b, 'birds', { x: f.x + f.radius + 40, z: f.z + f.radius * 0.6 });
    },
    update(b, dt, stage) {
      labour(b, dt);
      if (stage >= 1) {
        capture(b, dt);
        support(b);
      }
      if (!warned && b.beast && b.beast.state === 'hunt' && distance2d(b.beast, b.player.mech) < 330 && loose(b.arena.terrain)(b.player.mech.x, b.player.mech.z)) {
        warned = true;
        b.radio('Something moves below the sand, and it follows your steps. Roads and rock are safe. A decoy might interest it more than you do.');
      }
      if (b.alarms > sent) {
        sent = b.alarms;
        const { mech } = b.player;
        if (sent > 3 || stage === 7) return;
        const send = stage === 0 ? [b.addVehicle(1, 'heli', { x: mech.x > -430 ? 200 : 60, z: 420 }, { sight: 420 })] : [b.addVehicle(1, 'heli', { x: mech.x + 420, z: mech.z - 420 }, { sight: 420 }), b.addVehicle(1, 'scout', { x: 330, z: -400 }, { sight: 420 })];
        for (const u of send) if (alive(u)) Object.assign(u.ai!, { seen: { x: mech.x, z: mech.z }, search: 90 });
        b.radio('That was an alarm. Somebody will come and look for you.');
      }
    },
  });
}

export const DUSTLINE: MissionDef = {
  id: 'dustline', name: 'Dust Line', place: 'Deep desert, sandstorms', type: 'Behind the lines', biome: 'desert', threat: 5, pay: 6_400_000,
  brief: 'A line of outposts, and behind it a fortress with a citadel in its middle. Steal the gate codes, take three outposts out of five and use what they give you, stop a convoy, and then get into the fortress in whatever way you like: with the codes, through a cracked wall, over the walls with claws or cable, or with a whole company. Six engineers ride on your mech and copy codes and plans faster than you can. Patrols walk inside and outside. Something large lives in the open sand and hears heavy steps.',
  goals: ['Copy the gate codes', 'Take three outposts of your choice', 'Stop the command convoy', 'Get into the fortress and copy the war plans', 'Destroy the keep and the commander', 'Bonus: copy the codes without an alarm', 'Bonus: take all five outposts'],
  start: START, heading: 0, wingman: null, squad: 3, seed: 8, size: 2592, ease: 0.38, route: [LISTENING, battery, pool, FORTRESS, HOME],
  flats: FLATS, roads: ROADS, buildings: BUILDINGS,
  // Oases, the only cover in the open
  woods: { density: 0, dry: 0.6, groves: ([[-560, 560, 42], [60, 250, 45], [470, 180, 40], [-540, -80, 45], [180, -250, 38], [-720, -420, 45]] as const).map(([x, z, radius]) => ({ x, z, radius, kind: 'leafy' as const })) },
  script: dustLine,
};
