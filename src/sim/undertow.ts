import type { BuildingSpec, Pool } from './arena';
import type { Battle, MissionScript } from './battle';
import { Beast } from './beast';
import type { VehicleId } from './chassis';
import { weather } from './hazards';
import type { MissionDef } from './missions';
import { around, at, atop, below, clock, count, drive, intact, left, near, post, relays, staged, variant, wire } from './stages';
import { fbm, smoothstep } from './terrain';
import { distance2d, type Vec2 } from './vec';
import { drawn, roomAt, type Works } from './works';

/** Undertow, from south to north: a frozen shore with a harbour, the slope into the sea, its bottom with a trench, a dry station under the rock, and a pen for submarines. */

const LEVEL = 60;
const FLOOR = 4;
const START = { x: 0, z: 880 };
const HARBOUR = { x: 0, z: 500 };
const SLIP = { x: 0, z: 90 };
const JUNCTIONS: readonly Vec2[] = [{ x: -210, z: -20 }, { x: -470, z: -260 }, { x: -340, z: -470 }];
const TRENCH = { x: -460, z: -120 };
const LOCK = { x: -15, z: -330 };
const DOCK = { x: 0, z: -450 };
const CONTROL = { x: 90, z: -585 };
const HEART = { x: 0, z: -722 };
const PEN = { x: 480, z: -330 };
const PICKUP = { x: 560, z: 560 };
/** Seconds from the end of the reactor to the end of the station */
const PRESSURE = 130;

const ROOMS = drawn([
  '....RRRRRR....',
  '....RRRRRR....',
  '....RRRRRR....',
  '.aaaRRRRRRaaa.',
  '.a....t....a..',
  'LLLL..t.CCCC..',
  'LLLL..t.CCCC..',
  'LLLLaataCCCC..',
  '......t.......',
  '....DDDDDD....',
  '....DDDDDD....',
  '....DDDDDD....',
  '....DDDDDD....',
  '......m.......',
], -210, -780, 30, {
  R: { floor: FLOOR, roof: 42 }, a: { floor: FLOOR, roof: 22 }, t: { floor: FLOOR, roof: 24 }, L: { floor: FLOOR, roof: 28 }, C: { floor: FLOOR, roof: 28 }, D: { floor: FLOOR, roof: 36 }, m: { floor: FLOOR, roof: 28 },
});
const inRock = (x: number, z: number) => Math.abs(x) < 246 && z < -360 && z > -816;

const LAND: Works = {
  rooms: ROOMS,
  mouth: FLOOR,
  closed: (x, z) => inRock(x, z) && !roomAt(ROOMS, x, z),
  shape(x, z, h) {
    // The bottom, with chimneys of rock that stay below the surface
    let y = Math.min(h, 46);
    // A trench where something lives
    const trench = (1 - smoothstep(60, 120, Math.abs(z - TRENCH.z - Math.sin(x / 90) * 26))) * smoothstep(-820, -760, x) * (1 - smoothstep(-300, -240, x));
    y -= 15 * trench;
    // The shore, and the slope that leads down from it
    const shore = 66 + fbm(x / 120, z / 120, 91, 3) * 13;
    const up = smoothstep(70 + Math.sin(x / 130) * 24, 350, z);
    y += ((z > 400 ? Math.max(66, Math.min(h * 0.4 + 60, shore + 26)) : shore) - y) * up;
    if (z < 420 && z > 40) y += (FLOOR + 4 + (66 - FLOOR - 4) * smoothstep(80, 350, z) - y) * (1 - smoothstep(26, 60, Math.abs(x)));
    if (!inRock(x, z)) return y;
    const rock = Math.min(1 - smoothstep(236, 246, Math.abs(x)), 1 - smoothstep(-366, -360, z), smoothstep(-816, -804, z));
    return y + (52 + fbm(x / 60, z / 60, 23, 3) * 7 - y) * rock;
  },
};

const POOLS: Pool[] = [
  { id: 'sea', west: -1008, east: 1008, north: -1008, south: 360, kind: 'water', level: LEVEL, goal: LEVEL, rate: 1, dive: true },
  { id: 'flood', west: -210, east: 210, north: -780, south: -360, kind: 'water', level: -8, goal: -8, rate: 0.28, dive: true, flood: true },
];

const BUILDINGS: BuildingSpec[] = [
  // Harbour
  at('hangar', -92, 520, { team: 1 }), at('hangar', -92, 470, { team: 1 }), at('barracks', 70, 550, { team: 1, turned: true }), at('barracks', 88, 550, { team: 1, turned: true }), at('crane', 34, 410, { tall: 0.9 }), at('crane', -34, 410, { tall: 0.9 }),
  at('fuel', 96, 480, { team: 1 }), at('fuel', 112, 470, { team: 1 }), at('comms', -50, 560, { team: 1 }), ...[-30, -8, 24].map((x, i) => at('crates', x, 470 + i * 12, { turned: i === 1 })), at('bunker', 40, 620, { team: 1, wide: 0.5 }), at('ruin', -120, 690, { wide: 0.5, tall: 0.4 }), at('crates', 60, 720), at('console', -60, 540, { tag: 'panel:service' }),
  // Along the cable
  at('ruin', 60, 20, { wide: 0.7, tall: 0.6 }), at('ruin', -90, -60, { wide: 0.5, tall: 0.5, turned: true }),
  ...JUNCTIONS.map((p) => at('generator', p.x, p.z, { team: 1, tag: 'junction', hp: 120 })), ...JUNCTIONS.map((p) => at('comms', p.x + 16, p.z - 6, { team: 1, tall: 0.55 })), at('ruin', -330, -330, { wide: 0.8, tall: 0.7 }),
  // The lock: two relays outside, or force
  at('door', -15, -364, { team: 1, tag: 'outer', wide: 0.84, tall: 0.92 }), at('relay', -90, -326, { tag: 'relay:outer' }), at('relay', 70, -318, { tag: 'relay:outer' }), at('crates', -44, -330), at('crates', 24, -334, { turned: true }),
  // Dock
  at('pillar', -45, -450, { tall: 0.66 }), at('pillar', 45, -450, { tall: 0.66 }), at('crates', -60, -420), at('crates', 62, -480, { turned: true }), at('crates', 10, -500), at('vat', 78, -410, { team: 1 }), at('vat', 78, -424, { team: 1 }), at('console', -80, -480, { team: 1, tag: 'panel:service', turned: true }),
  // Laboratory in the west, control room in the east, and three ways to the reactor
  ...[-190, -170, -150].map((x) => at('vat', x, -640, { team: 1 })), at('crates', -110, -560), at('vat', -190, -570, { team: 1 }), at('crates', 60, -560, { turned: true }), at('generator', 130, -570, { team: 1, turned: true, tall: 0.8 }), at('console', 90, -606, { team: 1, tag: 'panel:heart' }),
  at('door', -15, -662, { team: 1, tag: 'heart', wide: 0.84, tall: 0.8 }), at('crack', -92, -675, { team: 1, tag: 'crack', turned: true, wide: 0.84, tall: 0.8 }), at('door', 135, -660, { team: 1, tag: 'side', wide: 0.84, tall: 0.75 }), at('console', 112, -640, { team: 1, tag: 'panel:side' }),
  at('reactor', 0, -735, { team: 1, tag: 'core', hp: 340 }), ...[-66, 66].map((x) => at('pillar', x, -735, { tall: 0.8 })), at('crates', -60, -700), at('crates', 56, -704, { turned: true }), at('console', 78, -765, { team: 1, tag: 'panel:service', turned: true }),
  // The pen
  at('rampart', PEN.x, PEN.z - 74, { team: 1, tall: 1.2 }), at('rampart', PEN.x + 70, PEN.z, { team: 1, turned: true, tall: 1.2, wide: 1.6 }), ...[[-30, -44], [-10, -44], [40, -20], [40, 14]].map(([x, z]) => at('fuel', PEN.x + x!, PEN.z + z!, { team: 1, tag: 'pen', hp: 90 })), at('crane', PEN.x + 20, PEN.z + 40, { tall: 0.6 }), at('hangar', PEN.x - 50, PEN.z + 34, { team: 1, turned: true }),
  at('shed', PICKUP.x + 34, PICKUP.z), at('crates', PICKUP.x - 30, PICKUP.z + 24),
];

/** Where the animal of the deep can go: the open bottom, not the slope and not below the rock */
const open = (x: number, z: number) => z < 90 && z > -900 && Math.abs(x) < 900 && !(Math.abs(x) < 262 && z < -345);

function undertow(): MissionScript {
  let sunk = false;
  let met = false;
  let pressure = PRESSURE;
  let sirens = 0;
  const party = (b: Battle, kinds: VehicleId[], from: Vec2, tag: string) => kinds.forEach((kind, i) => b.addVehicle(1, kind, { x: from.x + (i % 3) * 18 - 18, z: from.z + Math.floor(i / 3) * 18 }, { tag, sight: 2000 }));
  const under = (b: Battle) => b.player.mech.y < LEVEL - 8 && !below(b);
  return staged([
    {
      text: 'Take the harbour', how: 'Destroy the garrison.', say: 'Their station lies at the bottom of the sea, and this harbour feeds it. The blizzard hides you as well as it hides them. Take it.', marker: around('harbour', HARBOUR), progress: count('harbour'),
      done: (b) => left(b, 'harbour') === 0,
    },
    {
      text: 'Walk down into the sea', how: 'Take the slipway at the mark into the water.', say: 'Now walk into the water. Your cabin is tight. Down there bullets and beams lose half of their reach, only torpedoes do not, and you jump higher and fall slowly.', marker: SLIP, delay: 3,
      begin(b) {
        for (const x of [-40, 40]) b.addVehicle(0, 'sub', { x, z: 130 }, { tag: 'company' }).ai!.leader = b.player;
      },
      done: (b) => near(b, SLIP, 50),
      after(b) {
        b.radio('Two of our boats go with you. Your headlight helps down here, but you are not the only one who sees it.');
      },
    },
    {
      text: 'Cut the cable at three junctions', how: 'Destroy the three junctions along the cable. The mark shows the nearest one.', say: 'A power cable runs along the bottom to the station. Cut it at three junctions, and the turrets at the lock go to sleep.', delay: 9,
      marker: (b) => intact(b, 'junction').sort((p, q) => distance2d(p, b.player.mech) - distance2d(q, b.player.mech))[0] ?? null, progress: (b) => `${3 - intact(b, 'junction').length}/3`,
      done: (b) => intact(b, 'junction').length === 0,
      after(b) {
        for (const u of b.hostiles('lock')) if (u.chassis.kind === 'turret') u.ai!.sight = 0;
      },
    },
    {
      text: 'Get into the station', how: 'Power both relays with energy weapons at the same time, or force the lock.', say: 'The lock lies in front of you. Give both relays power at once, or force it. Inside there is air.', marker: (b) => (intact(b, 'outer').some((x) => !x.open) ? LOCK : { x: LOCK.x, z: -400 }),
      done: (b) => below(b) && b.player.mech.z < -392,
    },
    {
      text: 'Clear the dock', how: 'Destroy the guards.', say: 'You are in, and you have dry feet. They heard the lock.', marker: around('dock', DOCK), progress: count('dock'), delay: 1,
      done: (b) => left(b, 'dock') === 0 || b.player.mech.z < -540,
    },
    {
      text: 'Find a way to the reactor', how: 'Panel in the control room in the east, or the cracked wall in the west.', say: 'The door to the reactor is locked. A panel in the control room in the east opens it. The laboratory in the west has a passage behind a cracked wall.',
      marker: (b) => (intact(b, 'heart').some((x) => !x.open) ? CONTROL : HEART),
      done: (b) => below(b) && b.player.mech.z < -668 && Math.abs(b.player.mech.x) < 88,
    },
    {
      text: 'Destroy the reactor', how: 'Destroy its guard first, then the reactor.', say: 'That is it. Their guard will not leave it alone, so you will have to talk to him first.', marker: { x: 0, z: -712 }, delay: 1,
      done: (b) => intact(b, 'core').length === 0,
    },
    {
      text: 'Get out before the station breaks', how: 'Do not fight. Run back to the lock.', say: 'The pumps have stopped. Water is coming in, and the hull will not hold for long. Back to the lock!', marker: { x: LOCK.x, z: -310 }, progress: () => clock(pressure), delay: 1,
      begin(b) {
        b.dark = true;
        for (const door of ['heart', 'side', 'outer']) b.moveDoors(door, true);
        // Without power nothing closes behind the player.
        b.relays = [];
        b.arena.pools[1]!.goal = 30;
        for (const [x, z] of [[-15, -560], [30, -440]] as const) post(b.addMech(1, variant('rys', { rt1: null, ra1: null, la1: 'saber' }, 0.45), { x, z }, { skill: 0.3, sight: 110, tag: 'dark' }));
      },
      update(b, dt) {
        pressure = Math.max(0, pressure - dt);
        if ((sirens -= dt) <= 0) {
          sirens = 7;
          b.report({ type: 'thud', at: { x: b.player.mech.x + 30, y: 20, z: b.player.mech.z - 20 }, weight: 0.8 });
        }
        if (pressure <= 0 && below(b)) b.scorch(b.player, dt * 5);
      },
      done: (b) => !below(b) && b.player.mech.z > -352,
    },
    {
      text: 'Destroy the fuel in the submarine pen', how: 'Four fuel tanks in the east. The animal follows light and noise.', say: 'The station is gone. Their boats are not: the pen lies in the east, four fuel tanks. That animal from the trench follows light and noise. It might like the pen.', delay: 3,
      marker: PEN, progress: (b) => `${4 - intact(b, 'pen').length}/4`,
      begin(b) {
        for (const [x, z] of [[-30, 60], [10, -20]] as const) drive(b.addVehicle(1, 'sub', { x: PEN.x + x, z: PEN.z + z }, { tag: 'boats', sight: 300 }), [{ x: PEN.x - 90, z: PEN.z + 70 }, { x: PEN.x + 10, z: PEN.z + 10 }], 0.4);
        post(b.addMech(1, variant('kondor', { lt1: 'torpedo', rt1: null }, 0.6), { x: PEN.x, z: PEN.z + 10 }, { skill: 0.4, sight: 220, tag: 'boats' }));
        if (b.beast) Object.assign(b.beast, { x: 180, z: -160, state: 'rest', time: 6 });
      },
      done: (b) => intact(b, 'pen').length === 0,
    },
    {
      text: 'Climb out to the extraction point', how: 'Go up to the shore in the east.', say: 'Nothing is left down there that could follow you. Come up in the east, the dropship is on the shore. The storm has not become any better.', marker: PICKUP,
      begin(b) {
        party(b, ['scout', 'drone', 'drone'], { x: 560, z: 480 }, 'last');
        b.addVehicle(1, 'tank', { x: 470, z: 560 }, { sight: 300 });
      },
      done: (b) => near(b, PICKUP, 42),
      after(b) {
        b.settle('boats', b.allies.some((u) => u.chassis.id === 'sub') ? 'done' : 'failed');
      },
    },
  ], {
    mend: 0.18,
    start(b) {
      b.fauna.wary = true;
      wire(b);
      relays(b, 26);
      b.weather = weather({ calm: 40, blow: 70, wait: 5, sight: 130 });
      b.addObjective({ id: 'boats', text: 'Bring at least one of our boats home', bonus: true });
      const heavy = b.random() < 0.5;
      const own = { tag: 'harbour', sight: 240 };
      post(b.addMech(1, variant('sakal', { la1: 'laserL' }, 0.8), { x: -20, z: 520 }, { ...own, skill: 0.4 }));
      if (heavy) post(b.addMech(1, variant('rys', {}, 0.7), { x: 50, z: 500 }, { ...own, skill: 0.35 }));
      else for (const x of [30, 60]) post(b.addVehicle(1, 'tank', { x, z: 500 }, own));
      b.addVehicle(1, heavy ? 'mender' : 'warden', { x: -10, z: 540 }, own);
      atop(b, 'turret', { x: 44.8, z: 620 }, own);
      drive(b.addVehicle(1, 'scout', { x: -100, z: 600 }, own), [{ x: -140, z: 600 }, { x: 140, z: 640 }], 0.3);
      for (const x of [-60, 20, 80]) b.addSquad(1, { x, z: 580 }, { tag: 'harbour' });
      // The bottom
      drive(b.addVehicle(1, 'sub', { x: -140, z: -40 }, { sight: 260 }), [{ x: -120, z: -20 }, { x: -320, z: -60 }], 0.35);
      drive(b.addVehicle(1, 'sub', { x: -420, z: -330 }, { sight: 260 }), [{ x: -540, z: -300 }, { x: -330, z: -400 }], 0.35);
      b.addVehicle(1, 'turret', { x: JUNCTIONS[1]!.x - 30, z: JUNCTIONS[1]!.z + 20 }, { sight: 190 });
      post(b.addMech(1, variant('sakal', { la1: 'laserM', lt1: 'torpedo' }, 0.6), { x: JUNCTIONS[2]!.x - 20, z: JUNCTIONS[2]!.z + 30 }, { skill: 0.35, sight: 200 }));
      for (const x of [-62, 44]) b.addVehicle(1, 'turret', { x, z: -338 }, { tag: 'lock', sight: 190 });
      b.beast = new Beast(TRENCH, 'deep', open);
      // The station
      const dock = { tag: 'dock', sight: 170 };
      post(b.addMech(1, variant(heavy ? 'kondor' : 'sakal', heavy ? { lt1: null, rt1: null } : { la1: 'laserM', lt1: null, ra1: 'cannonL' }, heavy ? 0.5 : 0.7), { x: 20, z: -470 }, { ...dock, skill: 0.35 }));
      if (!heavy) b.addVehicle(1, 'warden', { x: -20, z: -480 }, dock);
      for (const x of [-50, 50]) b.addSquad(1, { x, z: -440 }, { tag: 'dock' });
      drive(b.addVehicle(1, 'scout', { x: -150, z: -600 }, { sight: 130 }), [{ x: -170, z: -600 }, { x: -120, z: -620 }], 0.2);
      b.addSquad(1, { x: -140, z: -590 }, {});
      post(b.addMech(1, variant('rys', { rt1: null }, 0.6), { x: 110, z: -590 }, { skill: 0.35, sight: 140 }));
      b.addSquad(1, { x: 80, z: -625 }, {});
      const zone = { west: -88, east: 88, north: -778, south: -664 };
      const guard = b.addMech(1, variant('kolos', { lt1: null, rt2: null }, 0.6), { x: 30, z: -700 }, { skill: 0.4, sight: 160, tag: 'heart', name: 'Station guard' });
      Object.assign(post(guard).ai!, { zone });
      b.addVehicle(1, 'turret', { x: -50, z: -755 }, { sight: 130 });
    },
    update(b, _dt, stage) {
      // Storms stay above, and below nobody sees far.
      const wet = under(b);
      if (wet !== sunk) {
        sunk = wet;
        b.weather = wet ? null : weather({ calm: 40, blow: 70, wait: 5, sight: 130 });
      }
      if (sunk || !b.weather) b.arena.haze = wet ? 190 : Infinity;
      if (below(b)) b.weather = null;
      if (!met && b.beast && stage >= 2 && b.beast.state === 'hunt' && distance2d(b.beast, b.player.mech) < 230) {
        met = true;
        b.radio('Something very large is moving in that trench. It goes for light and for noise. Switch your headlight off, or throw a decoy.');
      }
    },
  });
}

export const UNDERTOW: MissionDef = {
  id: 'undertow', name: 'Undertow', place: 'Frozen coast and the sea bed', type: 'Deep strike', biome: 'abyss', threat: 5, pay: 6_200_000,
  brief: 'A station at the bottom of the sea, a harbour that feeds it, and no way there but on foot. Take the harbour in a blizzard, walk down into the water and follow the cable past a trench that is not empty. Inside the station the air is dry and the doors are locked. When the reactor goes, the water comes in. Torpedoes keep their full reach down there, everything else loses half of it.',
  goals: ['Take the harbour', 'Cut the cable at three junctions', 'Get into the station and destroy the reactor', 'Get out before the station breaks', 'Destroy the fuel in the submarine pen', 'Bonus: bring at least one boat home'],
  start: START, heading: 0, wingman: null, seed: 17, size: 2016, ease: 0.34, route: [HARBOUR, SLIP, JUNCTIONS[1]!, LOCK, PEN],
  flats: [{ ...START, radius: 60, level: 15 }, { ...HARBOUR, radius: 130, level: 10 }, { x: -210, z: -20, radius: 44, level: 6 }, { ...JUNCTIONS[1]!, radius: 46, level: 6 }, { ...JUNCTIONS[2]!, radius: 44, level: 6 }, { ...LOCK, radius: 74, level: FLOOR }, { ...PEN, radius: 96, level: 6 }, { ...PICKUP, radius: 60, level: 15 }, { x: 0, z: 60, radius: 50, level: 7 }, { x: 480, z: 60, radius: 50, level: 8 }],
  roads: [[0, 1], [8, 2], [2, 3], [3, 4], [4, 5], [8, 5], [5, 6], [6, 9], [1, 7]], works: LAND, buildings: BUILDINGS, pools: POOLS,
  // Kelp thickens the way on the bottom; above, bare trees stand on the shore.
  script: undertow,
};
