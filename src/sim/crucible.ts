import type { BuildingSpec, Pool } from './arena';
import type { Battle, MissionScript } from './battle';
import type { VehicleId } from './chassis';
import { weather } from './hazards';
import type { MissionDef } from './missions';
import { around, at, atop, below, count, drive, intact, labour, left, near, nearest, plates, post, relays, staged, variant, wire } from './stages';
import { fbm, smoothstep } from './terrain';
import { distance2d } from './vec';
import { drawn, roomAt, type Works } from './works';

/** Crucible, from south to north: a river of lava, the gate of a foundry in the side of a volcano, a maze of halls, a pit with its overseer. */

const START = { x: 0, z: 730 };
const FORD = { x: -150, z: 405 };
const YARD = { x: -15, z: 290 };
const GATE = { x: -15, z: 216 };
const JAIL = { x: -135, z: -45 };
const VALVE = { x: -262, z: -150 };
const PROTOTYPE = { x: 228, z: -132 };
const SOUTH = { x: 0, z: -195 };
const NORTH = { x: 0, z: -315 };
const PIT = { x: 0, z: -575 };
const PICKUP = { x: 440, z: 300 };
const FLOOR = 4;
const DEEP = -20;
/** Heights between which the river breathes; the fords lie between them. */
const TIDE = { low: -1, high: 3, rest: 13 };

const ROOMS = drawn([
  '....................',
  ...Array<string>(6).fill('.....CCCCCCCCCC.....'),
  ...Array<string>(4).fill('......d......e......'),
  '...kkkkkkkkkkkkkk...',
  '...kkkkkkkkkkkkkk...',
  '.nnkkkkkkkkkkkkkkqq.',
  '.n.LLLLLLLLLLLLLL.q.',
  '.n.kkkkkkkkkkkkkk.q.',
  'VV.kkkkkkkkkkkkkk.PP',
  'VVVkkkkkkkkkkkkkkPPP',
  'VVV......t....PPPPPP',
  '.w.......t....pp....',
  '.wwwbbb..t.ssspp....',
  '....bbb..t.s........',
  '....bbbbbt.s........',
  '.........t.s........',
  '.........t.s........',
  ...Array<string>(5).fill('.......HHHHHH.......'),
  '.........M..........',
], -300, -690, 30, {
  C: { floor: DEEP, roof: 40 }, d: { floor: FLOOR, roof: 30, fall: FLOOR - DEEP }, e: { floor: FLOOR, roof: 30, fall: FLOOR - DEEP }, k: { floor: FLOOR, roof: 48 }, L: { floor: 0, roof: 48 },
  ...Object.fromEntries([...'nqwpst'].map((c) => [c, { floor: FLOOR, roof: 24 }])), b: { floor: FLOOR, roof: 28 }, V: { floor: FLOOR, roof: 32 }, P: { floor: FLOOR, roof: 40 }, H: { floor: FLOOR, roof: 36 }, M: { floor: FLOOR, roof: 28 },
});

const river = (x: number) => 405 + Math.sin(x / 140) * 24;
const inRock = (x: number, z: number) => Math.abs(x) < 340 && z < 240 && z > -730;

const LAND: Works = {
  rooms: ROOMS,
  mouth: FLOOR,
  closed: (x, z) => inRock(x, z) && !roomAt(ROOMS, x, z),
  shape(x, z, h) {
    let y = h;
    // Two fords, one of them farther away and quiet
    const d = Math.abs(z - river(x));
    const ford = Math.max(1 - smoothstep(16, 26, Math.abs(x - FORD.x)), 1 - smoothstep(13, 22, Math.abs(x - 300)));
    if (d < 74) {
      const bank = Math.max(5, Math.min(h, 5 + Math.max(0, d - 34) * 0.7));
      y = -7 + 8 * ford + (bank - (-7 + 8 * ford)) * smoothstep(24, 34, d);
    }
    if (!inRock(x, z)) return y;
    const rock = Math.min(1 - smoothstep(330, 340, Math.abs(x)), 1 - smoothstep(234, 240, z), smoothstep(-730, -718, z));
    return y + (Math.max(y, 68 + fbm(x / 80, z / 80, 57, 3) * 34) - y) * rock;
  },
};

const POOLS: Pool[] = [
  { id: 'river', west: -864, east: 864, north: 330, south: 480, kind: 'lava', level: TIDE.high, goal: TIDE.high, rate: 2.2 },
  { id: 'channel', west: -210, east: 210, north: -270, south: -240, kind: 'lava', level: 2, goal: 2, rate: 0.7 },
  { id: 'pit', west: -150, east: 150, north: -660, south: -360, kind: 'lava', level: -26, goal: -26, rate: 0.34 },
];

const BUILDINGS: BuildingSpec[] = [
  at('ruin', 60, 650, { wide: 0.5, tall: 0.4 }), at('crates', -60, 640), at('stack', -40, 470, { tall: 0.5 }), at('bunker', -90, 500, { team: 1, wide: 0.5 }), at('crates', -190, 496, { team: 1 }), at('crates', -120, 342), at('ruin', 250, 520, { wide: 0.4, tall: 0.4, turned: true }),
  at('fuel', 70, 330, { team: 1 }), at('fuel', 84, 318, { team: 1 }), at('barracks', -90, 268, { team: 1 }), at('crane', 44, 258, { tall: 0.7 }), at('comms', -70, 312, { team: 1, tall: 0.6 }), at('crates', 24, 300, { turned: true }), at('console', 16, 246, { tag: 'panel:gate' }),
  at('gate', GATE.x, GATE.z, { team: 1, tag: 'gate', wide: 0.84, tall: 0.88 }),
  // Entrance hall
  at('pillar', -54, 110, { tall: 0.68 }), at('pillar', 54, 110, { tall: 0.68 }), at('crates', -60, 170), at('crates', 64, 150, { turned: true }), at('crates', 20, 90), at('console', -80, 80, { team: 1, tag: 'panel:service', turned: true }),
  // Cells
  at('barracks', -160, -78, { team: 1 }), at('barracks', -112, -78, { team: 1 }), at('crates', -100, -44, { turned: true }),
  // Three ways into the casting hall: two relays, two plates, a cracked wall
  at('door', -15, -150, { team: 1, tag: 'foundry', wide: 0.84, tall: 0.78 }), at('relay', 45, -78, { tag: 'relay:foundry' }), at('relay', -172, -12, { tag: 'relay:foundry' }),
  at('door', 210, -165, { team: 1, tag: 'bay', turned: true, wide: 0.84, tall: 1.4 }), at('plate', 178, -135, { tag: 'plate:bay', wide: 0.9 }), at('plate', 270, -135, { tag: 'plate:bay', wide: 0.9 }), at('block', 146, -137), at('block', 278, -178),
  at('crack', -210, -165, { team: 1, tag: 'crack', turned: true, wide: 0.84, tall: 1.1 }),
  // Two ways around the channel
  at('door', -255, -210, { team: 1, tag: 'bypass', wide: 0.84, tall: 1.1 }), at('console', -228, -140, { team: 1, tag: 'panel:bypass', turned: true }), at('crack', 255, -210, { team: 1, tag: 'crack', wide: 0.84, tall: 1.4 }),
  at('valve', VALVE.x - 16, VALVE.z, { turned: true }), at('vat', -225, -178, { team: 1 }), at('console', -286, -116, { team: 1, tag: 'panel:service' }), at('crates', 200, -112), at('generator', 288, -200, { team: 1, turned: true, tall: 0.9 }),
  // Casting hall
  ...[-150, 150].map((x) => at('vat', x, -200, { team: 1, tag: 'furnace', wide: 2.2, tall: 1.7, hp: 170 })), ...[-110, 110].map((x) => at('vat', x, -325, { team: 1, tag: 'furnace', wide: 2.2, tall: 1.7, hp: 170 })),
  at('derrick', 60, -226, { tall: 0.44, wide: 1, falls: 0 }), ...[-90, 100].map((x) => at('pillar', x, -174, { tall: 0.94 })), ...[-60, 60].map((x) => at('pillar', x, -345, { tall: 0.94 })), at('crates', -40, -190, { turned: true }), at('crates', 30, -170), at('crates', 0, -340), at('generator', -180, -340, { team: 1 }),
  // The pit
  ...[[-84, -560], [84, -560], [0, -620], [0, -520]].map(([x, z]) => at('pillar', x!, z!, { wide: 1.3, tall: 1.25 })), at('crates', -120, -620), at('crates', 120, -620, { turned: true }), at('console', 130, -500, { team: 1, tag: 'panel:service', turned: true }),
];

function crucible(): MissionScript {
  let tide = TIDE.rest;
  let guarded = false;
  let hinted = false;
  let rocks = 0;
  let mourned = false;
  const pool = (b: Battle, id: string) => b.arena.pools.find((p) => p.id === id)!;
  const inHall = (b: Battle) => below(b) && Math.abs(b.player.mech.x) < 208 && b.player.mech.z < -156 && b.player.mech.z > -360;
  const squad = (b: Battle, x: number, z: number, tag: string) => b.addSquad(1, { x, z }, { tag });
  const quench = (b: Battle) => {
    pool(b, 'channel').goal = -3;
    b.radio('The channel is cooling down. You can walk through it now.');
  };
  const lightsOut = (b: Battle) => {
    b.dark = true;
    for (const door of ['foundry', 'bay', 'bypass', 'gate']) b.moveDoors(door, true);
    // Without power nothing closes again.
    b.plates = [];
  };
  return staged([
    {
      text: 'Break through to the lava river', how: 'Clear the outpost at the ford.', say: 'There is a foundry inside that volcano, and they cast armor for their mechs there. A river of lava runs around it. Their outpost holds the ford.', marker: around('bank', { x: FORD.x, z: 490 }), progress: count('bank'),
      done: (b) => left(b, 'bank') === 0,
    },
    {
      text: 'Cross the river of lava', how: 'Wait until the ford comes up, then cross at once.', say: 'The river breathes. When it sinks, the ford comes up for a few seconds. Do not stand in it when it rises. Cold weapons make a crust on lava that carries you.', marker: { x: FORD.x, z: 345 },
      begin(b) {
        for (const x of [-190, -90]) atop(b, 'turret', { x, z: 318 }, { tag: 'far', sight: 200 });
      },
      done: (b) => b.player.mech.z < river(b.player.mech.x) - 34,
    },
    {
      text: 'Get into the foundry', how: 'Clear the yard, then use the panel beside the gate.', say: 'You are across. The gate has a panel, and it also has a garrison.', marker: (b) => (left(b, 'yard') > 0 ? YARD : intact(b, 'gate').some((x) => !x.open) ? GATE : { x: GATE.x, z: 160 }), progress: (b) => (left(b, 'yard') > 0 ? count('yard')(b) : ''),
      begin(b) {
        const own = { tag: 'yard', sight: 300 };
        if (b.random() < 0.5) {
          post(b.addMech(1, variant('sakal', { la1: 'laserM' }, 0.8), { x: -40, z: 280 }, { ...own, skill: 0.4 }));
          b.addVehicle(1, 'mender', { x: -60, z: 292 }, own);
        } else {
          b.addVehicle(1, 'warden', { x: -40, z: 292 }, own);
          for (const x of [-60, -20]) post(b.addVehicle(1, 'tank', { x, z: 280 }, own));
        }
        squad(b, 10, 280, 'yard');
        b.addVehicle(1, 'pillbox', { x: 60, z: 280 }, { sight: 220 });
      },
      done: (b) => below(b) && b.player.mech.z < 190,
    },
    {
      text: 'Free the captured engineers', how: 'Destroy the guards in the west wing and go to the cells.', say: 'They keep six of our engineers in the cells in the west wing. We need them in there, and they would like to leave.', marker: JAIL, progress: count('jail'),
      done: (b) => left(b, 'jail') === 0 && near(b, JAIL, 48),
      after(b) {
        const crew = b.addCrew();
        crew.squad.aboard = false;
        Object.assign(crew.squad, JAIL);
        for (const p of crew.squad.soldiers) Object.assign(p, { x: JAIL.x + p.dx, z: JAIL.z + p.dz });
        crew.order = 'come';
        b.site('quench').open = b.site('prototype').open = true;
      },
    },
    {
      text: 'Find a way into the casting hall', how: 'Power both relays with energy weapons, push the eastern blocks on the plates, or break the cracked western wall.', delay: 4,
      say: 'The engineers know the place. The door ahead opens when both relays have power at once: energy weapons do that. In the east, two heavy blocks belong on two plates. In the west a wall is cracked. Pick one.',
      marker: SOUTH, done: inHall,
    },
    {
      text: 'Destroy the four furnaces', how: 'Two are in the open. For the others cross the channel or shut it off at the valve.', say: 'Four furnaces. Two of them stand behind the channel. The team can shut the channel off at the valve in the west, there are passages on both sides, and that tower looks as if it could fall.',
      marker: (b) => intact(b, 'furnace').sort((p, q) => distance2d(p, b.player.mech) - distance2d(q, b.player.mech))[0] ?? NORTH, progress: (b) => `${4 - intact(b, 'furnace').length}/4`,
      done: (b) => intact(b, 'furnace').length === 0,
    },
    {
      text: 'Go down into the pit', how: 'Take one of the two ramps.', say: 'That stops the casting. Their overseer sits at the bottom of the pit with everything he has finished so far. Two ramps lead down.', marker: (b) => ({ x: b.player.mech.x < 0 ? -105 : 105, z: -495 }),
      done: (b) => b.player.mech.z < -486,
    },
    {
      text: 'Destroy the overseer', how: 'Shield carrier first, then the Colossus. Use the pillars as cover.', say: 'There he is. A Colossus fresh from the mould. Break the shield carrier, use the pillars, and do not let him stand still.', marker: nearest('boss', PIT),
      progress: (b) => (left(b, 'guard') ? count('guard')(b) : ''),
      done: (b) => left(b, 'boss') === 0,
    },
    {
      text: 'Get out before the lava gets you', how: 'Do not fight. Run back to the gate, all doors are open.', say: 'He is down, and so are the pumps. The lava is coming up behind you! Back to the gate, all doors are open.', marker: { x: GATE.x, z: 250 }, delay: 1,
      begin(b) {
        lightsOut(b);
        pool(b, 'pit').goal = 1;
        Object.assign(pool(b, 'channel'), { goal: 2, rate: 0.13 });
        for (const [x, z, way] of [[0, -330, NORTH], [-15, -60, { x: -15, z: 40 }]] as const) {
          const u = b.addMech(1, variant('rys', { rt1: null, ra1: null, la1: 'saber' }, 0.5), { x, z }, { skill: 0.3, sight: 110, tag: 'dark' });
          drive(u, [{ x, z }, way], 0.5);
        }
      },
      done: (b) => !below(b) && b.player.mech.z > 225,
    },
    {
      text: 'Get to the extraction point', how: 'Go to the mark in the east and keep an eye on the sky.', say: 'The whole mountain is going up. The dropship waits in the east, on this side of the river. Watch the sky!', marker: PICKUP, delay: 0.5,
      begin(b) {
        b.weather = { ...weather({ calm: 0, blow: 9999, wait: 0, sight: 170 }) };
        b.disturb(YARD, 900, 1);
        Object.assign(pool(b, 'river'), { goal: 4.5 });
        b.addVehicle(1, 'scout', { x: 250, z: 300 }, { sight: 2000 });
        b.addVehicle(1, 'heli', { x: 520, z: 200 }, { sight: 2000 });
      },
      update(b, dt) {
        if ((rocks -= dt) > 0) return;
        rocks = 1.1;
        // Rocks fall ahead of the player as well as beside him; whoever keeps moving gets through.
        const [a, r] = [b.random() * 6.28, 16 + b.random() * 70];
        const { mech } = b.player;
        const owner = b.hostiles()[0] ?? b.player;
        b.bombard({ x: mech.x + mech.vx + Math.sin(a) * r, z: mech.z + mech.vz + Math.cos(a) * r }, owner, 240);
      },
      done: (b) => near(b, PICKUP, 42),
      after(b) {
        b.settle('team', b.crew && b.crew.count >= 4 ? 'done' : 'failed');
        b.settle('prototype', 'failed');
      },
    },
  ], {
    mend: 0.18,
    start(b) {
      b.fauna.wary = true;
      wire(b);
      plates(b);
      relays(b, 26);
      b.addSite('quench', 'VALVE', VALVE, 18, false);
      b.addSite('prototype', 'PROTOTYPE', PROTOTYPE, 12, false);
      b.addObjective({ id: 'team', text: 'Bring at least four engineers home', bonus: true });
      b.addObjective({ id: 'prototype', text: 'Steal the prototype in the east bay', bonus: true });
      const heavy = b.random() < 0.5;
      const bank = { tag: 'bank', sight: 340 };
      atop(b, 'turret', { x: -90, z: 500 }, bank);
      post(b.addVehicle(1, heavy ? 'tank' : 'truck', { x: -170, z: 520 }, bank));
      if (heavy) post(b.addVehicle(1, 'tank', { x: -130, z: 530 }, bank));
      else post(b.addMech(1, variant('rys', {}, 0.7), { x: -130, z: 530 }, { ...bank, skill: 0.35 }));
      squad(b, -150, 540, 'bank');
      for (const x of [-30, 40]) b.addVehicle(1, 'drone', { x, z: 420 }, { tag: 'bank', sight: 420 });
      // Entrance hall and cells
      post(b.addVehicle(1, heavy ? 'warden' : 'tank', { x: -30, z: 100 }, { sight: 170 }));
      drive(b.addVehicle(1, 'scout', { x: 60, z: 80 }, { sight: 150 }), [{ x: 66, z: 80 }, { x: -66, z: 130 }], 0.25);
      squad(b, 30, 130, '');
      post(b.addMech(1, variant('sakal', { la1: 'laserM', lt1: null, ra1: 'cannonL' }, 0.5), { x: -135, z: -30 }, { skill: 0.3, sight: 140, tag: 'jail' }));
      squad(b, -150, -60, 'jail');
      squad(b, 45, -40, '');
      drive(b.addVehicle(1, 'scout', { x: 165, z: -100 }, { sight: 140 }), [{ x: 165, z: -100 }, { x: 240, z: -140 }], 0.25);
      squad(b, -250, -170, '');
      // Casting hall
      const hall = { sight: 190, tag: 'hall' };
      post(b.addMech(1, variant('sakal', { la1: 'arc', lt1: null, ra1: 'saw' }, 0.6), { x: -40, z: -205 }, { ...hall, skill: 0.35 }));
      if (heavy) post(b.addVehicle(1, 'tank', { x: 120, z: -180 }, hall));
      post(b.addMech(1, variant('kondor', { lt1: null, rt1: null }, 0.5), { x: 30, z: -320 }, { ...hall, skill: 0.35 }));
      // They stay between the furnaces, so that one can choose when to meet them.
      for (const u of b.hostiles('hall')) u.ai!.zone = { west: -206, east: 206, north: -358, south: -154 };
      squad(b, -120, -350, 'hall');
      squad(b, 110, -350, 'hall');
      // The pit: the overseer and the last carriers of the foundry
      const zone = { west: -148, east: 148, north: -658, south: -484 };
      const boss = b.addMech(1, variant('kolos', { lt1: null, rt2: null }, 0.85), { x: 0, z: -590 }, { skill: 0.45, sight: 170, tag: 'boss', name: 'Overseer' });
      const guards = [b.addVehicle(1, 'warden', { x: 30, z: -570 }, { sight: 170, tag: 'guard' }), b.addVehicle(1, 'mender', { x: -40, z: -610 }, { sight: 170, tag: 'guard' })];
      for (const u of [boss, ...guards]) Object.assign(post(u).ai!, { zone });
      for (const p of [{ x: -15, z: 20 }, { x: -255, z: -100 }, { x: -130, z: -300 }, { x: 60, z: -560 }]) b.fauna.add(b, 'bats', p);
    },
    update(b, dt, stage) {
      labour(b, dt);
      const lava = pool(b, 'river');
      if (stage < 9 && lava.level === lava.goal && (tide -= dt) <= 0) {
        tide = TIDE.rest * (lava.goal === TIDE.low ? 1 : 0.7);
        lava.goal = lava.goal === TIDE.low ? TIDE.high : TIDE.low;
      }
      const s = b.site('quench');
      if (s.worked > s.time * 0.3 && !guarded) {
        guarded = true;
        const party: VehicleId[] = ['scout', 'scout'];
        party.forEach((kind, i) => b.addVehicle(1, kind, { x: -255 + i * 10, z: -84 - i * 14 }, { sight: 400 }));
      }
      if (s.done && stage < 8 && pool(b, 'channel').goal === 2) quench(b);
      if (b.site('prototype').done && b.objective('prototype').state === 'active') {
        b.settle('prototype', 'done');
        const u = b.addMech(0, variant('kondor'), { x: PROTOTYPE.x - 12, z: PROTOTYPE.z }, { skill: 0.55, name: 'Prototype', tag: 'company' });
        u.ai!.leader = b.player;
        b.radio('One of the engineers used to drive these. The prototype is ours, and it is coming with you.');
      }
      if (!hinted && b.relays.some((r) => r.left > 0)) {
        hinted = true;
        b.radio('That one has power now, but not for long. Find the other one.');
      }
      if (!mourned && b.crew?.count === 0) {
        mourned = true;
        b.radio('We have lost the whole team. You will have to do their work yourself. Stand where they would have stood.');
      }
    },
  });
}

export const CRUCIBLE: MissionDef = {
  id: 'crucible', name: 'Crucible', place: 'Foundry inside a volcano', type: 'Break-in', biome: 'volcanic', threat: 5, pay: 6_000_000,
  brief: 'They cast armor inside a volcano. Cross a river of lava that rises and falls, free the engineers they hold, and find your way through the halls: relays, plates, cracked walls and side passages lead around every door. Four furnaces have to go, then the overseer at the bottom of the pit. After that the mountain will not wait for you.',
  goals: ['Cross the river of lava', 'Free the captured engineers', 'Destroy the four furnaces', 'Destroy the overseer in the pit', 'Get out before the lava gets you', 'Bonus: bring at least four engineers home', 'Bonus: steal the prototype'],
  start: START, heading: 0, wingman: null, seed: 5, size: 1728, ease: 0.36, route: [{ x: FORD.x, z: 490 }, YARD],
  flats: [{ ...START, radius: 50, level: 12 }, { x: FORD.x, z: 510, radius: 52, level: 6 }, { x: FORD.x, z: 312, radius: 40, level: 5 }, { ...YARD, radius: 62, level: FLOOR }, { ...PICKUP, radius: 55, level: 6 }, { x: 300, z: 520, radius: 40, level: 6 }, { x: 300, z: 310, radius: 34, level: 5 }],
  roads: [[0, 1], [2, 3], [3, 6], [6, 4], [0, 5]], works: LAND, buildings: BUILDINGS, pools: POOLS,
  script: crucible,
};
