import type { BuildingSpec, Pool } from './arena';
import type { Battle, MissionScript } from './battle';
import type { VehicleId } from './chassis';
import { garrison, ramparts, type Fort } from './fort';
import { weather } from './hazards';
import type { MissionDef } from './missions';
import { around, at, atop, bump, clock, count, drive, intact, labour, left, near, plates, post, relays, staged, variant, wire, worked } from './stages';
import { fbm, noise, smoothstep } from './terrain';
import type { Vec2 } from './vec';
import { beside, drawn, roomAt, type Works } from './works';

/** High Water, from south to north: a gorge with a river, narrows, the foot of a dam with a pumping station in the rock beside it, the crest, and the lake behind. */

/** Heights of the plateau and the crest, and of the bottom of the gorge */
const RIM = 54;
const FLOOR = 4;
const CAMP = { x: -72, z: 640 };
const FERRY = { x: 0, z: 520 };
const FAR = { x: 92, z: 430 };
const VALVE = { x: 90, z: 250 };
const NARROWS = { x: 0, z: -40 };
const STATION = { x: -165, z: -195 };
const PUMPS = { x: -342, z: -180 };
const LEDGE = { x: -330, z: -418 };
const CREST = { x: 0, z: -420 };
const FORT: Fort = { x: 415, z: -420, half: 78, gates: ['west', 'south'], tag: 'fort' };
const PICKUP = { x: 640, z: -110 };
/** Road from the bottom to the plateau in the east */
const ROAD = [{ x: 96, z: -120 }, { x: 262, z: -318 }] as const;
/** A side canyon between the station and the dam */
const SLOT = { west: -236, east: -178 };
const CHARGES = [-96, 0, 96].map((x, i) => ({ id: `charge${i}`, x, z: -420 }));

const ROOMS = drawn([
  '.U........',
  '.U........',
  '.U........',
  '.U..aaaaa.',
  '.U..a...a.',
  'PPPPPP.aaa',
  'PPPPPPaaaa',
  'PPPPPP.aaa',
  'PPPPPP.a..',
  '...a...a..',
  '...aaaaa..',
], -432, -390, 30, { a: { floor: FLOOR, roof: 27 }, P: { floor: FLOOR, roof: 40 }, U: { floor: FLOOR, roof: 30, fall: FLOOR - RIM } });

const middle = (z: number) => Math.sin(z / 150) * 26 * (1 - bump(z, 520, 160)) * smoothstep(-60, 40, z);

const LAND: Works = {
  rooms: ROOMS,
  mouth: FLOOR,
  closed: (x, z) => x > -456 && x < -134 && z > -388 && z < -56 && !roomAt(ROOMS, x, z),
  shape(x, z, h) {
    let y = RIM + (h - 18) * 0.3;
    if (z > -440 && z < -388 && x < 330) y = RIM;
    const [dx, half] = [Math.abs(x - middle(z)), 126 + (noise(z / 60, x > 0 ? 3 : 9, 5) - 0.5) * 34 * smoothstep(-60, 40, z) + 66 * bump(z, 650, 150)];
    if (z > -400) {
      // The gorge, with ledges above the narrows, and a landslide on the western bank
      const tight = bump(z, 40, 110);
      const edge = (half + (39 - half) * tight) * (1 - (x < middle(z) ? 0.72 * bump(z, 400, 70) : 0));
      const bed = FLOOR + noise(x / 18, z / 18, 3) * 1.4 - 11 * (1 - smoothstep(16, 37, dx));
      y = bed + (y - bed) * smoothstep(edge + 26 * tight, edge + 26 * tight + 5, dx);
      if (tight > 0.4 && dx > edge) y = Math.min(y, bed + (28 - bed) * smoothstep(edge, edge + 5, dx) + Math.max(0, dx - edge - 26 * tight) * 8);
      if (z < -394) y += (RIM - y) * smoothstep(-394, -400, z);
    } else if (z < -440 && x > -170 && x < 285) y = FLOOR + fbm(x / 70, z / 70, 8, 3) * 14 + (y - FLOOR) * Math.max(smoothstep(-446, -440, z), smoothstep(230, 285, x));
    // Parapets on both sides of the crest, and a gap for the wall that will break
    if (x > -178 && x < -164 && z < -446) y = Math.max(y, 78);
    if (x > -178 && x < 285 && z < -441 && z > -447 || x > -170 && x < 215 && z < -393 && z > -399) y = RIM + 10;
    if (z <= -393 && z >= -447 && Math.abs(x) < 39) y = FLOOR;
    // Behind the wall of the dam the crest stands on a sheer face.
    const slot = Math.min(smoothstep(SLOT.west, SLOT.west + 6, x), 1 - smoothstep(SLOT.east - 6, SLOT.east, x)) * (1 - smoothstep(-396, -390, z));
    // Whoever falls into it walks out at its northern end.
    y += (Math.min(y, 20 + 36 * smoothstep(-425, -500, z)) - y) * slot;
    const { distance, along } = beside({ x, z }, ROAD[0], ROAD[1]);
    y += (FLOOR + (RIM - FLOOR) * along - y) * (1 - smoothstep(17, 27, distance));
    // The mountain with the pumping station
    const rock = Math.min(1 - smoothstep(-138, -132, x), smoothstep(-462, -450, x), smoothstep(-390, -384, z), 1 - smoothstep(-66, -54, z));
    return y + (Math.max(y, 94 + fbm(x / 70, z / 70, 41, 3) * 34) - y) * rock;
  },
};

const POOLS: Pool[] = [
  { id: 'river', west: -210, east: 210, north: -394, south: 1008, kind: 'water', level: 3, goal: 3, rate: 1.6 },
  { id: 'lake', west: -176, east: 285, north: -1008, south: -440, kind: 'water', level: 49, goal: 49, rate: 2.5 },
];

const BUILDINGS: BuildingSpec[] = [
  // Camp of the engineers
  at('shed', -110, 655), at('shed', -122, 640, { turned: true }), at('crates', -52, 612), at('crates', -96, 610, { turned: true }), at('comms', -128, 676, { tall: 0.6 }), at('ruin', 96, 690, { wide: 0.5, tall: 0.4 }),
  // Ferry with a panel on both sides
  at('lift', -40, FERRY.z, { bridge: true, tag: 'platform:ferry', top: FLOOR + 1 }), at('console', -66, 506, { tag: 'panel:platform:ferry' }), at('console', 66, 506, { tag: 'panel:platform:ferry' }),
  at('crane', 74, 545, { tall: 0.6 }), at('crates', 88, 520), at('ruin', 112, 470, { wide: 0.4, tall: 0.4, turned: true }),
  // Valve house
  at('valve', VALVE.x + 14, VALVE.z, { turned: true }), at('barracks', 112, 285, { turned: true }), at('crates', 62, 228), at('crates', 74, 285, { turned: true }), at('stack', 118, 215, { tall: 0.55, falls: Math.PI / 2 }),
  at('ruin', -84, 230, { wide: 0.5, tall: 0.4 }), at('crates', -60, 190, { turned: true }),
  // Foot of the dam
  at('block', -70, -150), at('crates', 30, -205), at('crates', 46, -190, { turned: true }), at('ruin', 58, -300, { wide: 0.7, tall: 0.5 }), at('bunker', -20, -330, { team: 1, wide: 0.6 }), at('fuel', -84, -300, { team: 1 }), at('fuel', -98, -286, { team: 1 }),
  // Pumping station: two plates, a cracked wall and two relays, each of them a way in
  at('block', -205, -222), at('plate', -184, -222, { tag: 'plate:pumps', wide: 0.9 }), at('plate', -184, -165, { tag: 'plate:pumps', wide: 0.9 }), at('door', -238, -195, { team: 1, tag: 'pumps', turned: true, wide: 0.84, tall: 0.9 }),
  at('crack', -297, -255, { team: 1, tag: 'crack', wide: 0.84, tall: 0.9 }), at('door', -327, -106, { team: 1, tag: 'south', wide: 0.84, tall: 0.9 }), at('relay', -300, -68, { tag: 'relay:south' }), at('relay', -205, -68, { tag: 'relay:south' }),
  ...[-408, -342, -282].map((x) => at('generator', x, -218, { team: 1, tag: 'pump' })), at('vat', -420, -140, { team: 1 }), at('vat', -405, -140, { team: 1 }), at('pillar', -372, -180, { tall: 0.8 }), at('pillar', -306, -180, { tall: 0.8 }), at('crates', -342, -140, { team: 1 }),
  at('console', -262, -150, { team: 1, tag: 'panel:service', turned: true }),
  // Ledge, side canyon and crest
  at('derrick', -250, -418, { falls: -Math.PI / 2 }), at('crates', -300, -436), at('shed', -350, -438), at('shed', -364, -438),
  at('rampart', 0, -420, { bridge: true, tag: 'dam', top: RIM, tall: 2.95, wide: 2.1, deep: 5.2, hp: 6000 }),
  ...[-130, -64, 70, 138].map((x) => at('crates', x, -432, { turned: x > 0 })), at('bunker', 210, -418, { team: 1, wide: 0.5, turned: true }), at('comms', 160, -404, { team: 1, tall: 0.8 }),
  ...ramparts(FORT), at('barracks', 400, -460, { team: 1 }), at('hangar', 452, -400, { team: 1 }), at('fuel', 380, -385, { team: 1, tag: 'cache' }), at('fuel', 395, -385, { team: 1, tag: 'cache' }), at('console', 440, -455, { team: 1, tag: 'panel:service' }),
  at('shed', 610, -140), at('crates', 668, -130),
];

function highWater(): MissionScript {
  let clockLeft = 230;
  let waves = 0;
  let ambushed = false;
  let burst = false;
  let mourned = false;
  let bridged = false;
  const party = (b: Battle, kinds: VehicleId[], from: Vec2, to: Vec2, tag: string) => kinds.forEach((kind, i) => {
    const u = b.addVehicle(1, kind, { x: from.x + (i % 3) * 15 - 15, z: from.z + Math.floor(i / 3) * 16 }, { tag, sight: 2000 });
    if (kind === 'apc') post(u, to);
  });
  const river = (b: Battle) => b.arena.pools[0]!;
  const breach = (b: Battle) => {
    burst = true;
    for (const dam of intact(b, 'dam')) b.damageBuilding(dam, 1e6);
    Object.assign(river(b), { goal: 38, rate: 2.6 });
    b.arena.pools[1]!.goal = 14;
    b.disturb(CREST, 900, 1);
    b.radio('There it goes! Keep out of the gorge!');
  };
  return staged([
    {
      text: 'Relieve the river camp', how: 'Destroy the drones around the camp.', say: 'Our engineers are pinned down at the river camp. Get to them before the drones do.', marker: around('camp', CAMP), progress: count('camp'),
      done: (b) => left(b, 'camp') === 0,
      after(b) {
        const crew = b.addCrew();
        crew.squad.aboard = false;
        crew.squad.x = CAMP.x;
        crew.squad.z = CAMP.z;
        for (const p of crew.squad.soldiers) Object.assign(p, { x: CAMP.x + p.dx, z: CAMP.z + p.dz });
        crew.order = 'come';
      },
    },
    {
      text: 'Get across the river', how: 'Stand at the panel to start the ferry, then ride across.', say: 'The engineers ride with you. D-pad left sends them to work and calls them back. A landslide blocks this bank, so take the ferry: the panel starts it.', marker: FAR,
      begin(b) {
        for (const x of [70, 105]) b.addSquad(1, { x, z: 450 }, { tag: 'far' });
        post(b.addVehicle(1, 'tank', { x: 84, z: 400 }, { tag: 'far', sight: 330 }));
      },
      done: (b) => near(b, FAR, 55) || b.player.mech.z < 330,
    },
    {
      text: 'Close the river at the valve house', how: 'D-pad ← sends the team to the valve. Guard them while they work.', say: 'That valve house feeds the river. Put the team on it and keep the enemy off them.', marker: VALVE, progress: worked('sluice'),
      begin(b) {
        b.site('sluice').open = true;
      },
      update(b) {
        const { worked: w, time } = b.site('sluice');
        if (w > time * 0.15 && !ambushed) {
          ambushed = true;
          party(b, ['drone', 'drone', 'scout', 'tank', 'drone'], { x: 20, z: 110 }, VALVE, 'valve');
          b.addMech(1, variant('sakal', { la1: 'laserM', lt1: null }, 0.5), { x: -70, z: 160 }, { skill: 0.3, sight: 2000, tag: 'valve' });
        }
      },
      done: (b) => b.site('sluice').done,
      after: (b) => void Object.assign(river(b), { goal: -9 }),
    },
    {
      text: 'Go up the empty river bed', how: 'Go north along the river bed. Expect fire from the ledges.', say: 'The river is falling. Its bed is the only way through the narrows, and they know it. Look up at the ledges.', marker: NARROWS, delay: 5,
      begin(b) {
        b.weather = weather({ calm: 75, blow: 32, wait: 40, sight: 190 });
        const deep = b.random() < 0.5;
        const [x, z] = b.random() < 0.5 ? [-56, 60] : [56, 20];
        atop(b, deep ? 'turret' : 'flak', { x: x + middle(z), z }, { tag: 'narrows', sight: 230 });
        if (deep) post(b.addVehicle(1, 'warden', { x: 0, z: -90 }, { tag: 'narrows', sight: 300 }));
        else {
          const hunter = b.addMech(1, { ...variant('lelek', {}, 0.5), tools: ['cloak'] }, { x: 0, z: -90 }, { skill: 0.35, sight: 300, tag: 'narrows', name: 'Hunter' });
          post(hunter);
        }
        for (const x of [-26, 26]) b.addSquad(1, { x, z: -70 }, { tag: 'narrows' });
        if (deep) b.addVehicle(1, 'scout', { x: 20, z: -120 }, { tag: 'narrows', sight: 250 });
      },
      done: (b) => near(b, NARROWS, 45) || b.player.mech.z < -90,
    },
    {
      text: 'Destroy the three pumps', how: 'Push a block on each of the two plates, or find another way in.', say: 'The pumping station is in the rock on your left. Heavy blocks on both plates hold its door open. If you do not like puzzles, look for another way.', marker: (b) => (b.player.mech.x > -125 ? STATION : PUMPS),
      progress: (b) => `${3 - intact(b, 'pump').length}/3`,
      begin(b) {
        const hall = { skill: 0.3, tag: 'station', sight: 150 };
        post(b.addMech(1, variant('sakal', { la1: 'laserM', lt1: null, ra1: 'saw' }, 0.5), { x: -342, z: -160 }, hall));
        post(b.addVehicle(1, 'scout', { x: -300, z: -200 }, { tag: 'station', sight: 140 }));
        for (const [x, z] of [[-165, -195], [-390, -170], [-237, -285]] as const) b.addSquad(1, { x, z }, { tag: 'station' });
      },
      done: (b) => intact(b, 'pump').length === 0,
    },
    {
      text: 'Find a way up to the dam', how: 'Up the ramp and over the canyon, or along the road in the east.', say: 'Pumps are down. The ramp behind them leads up to a ledge. A canyon cuts it off from the dam, and an old derrick stands beside it. Think of your cable. The road in the east goes up as well, right past their fort.',
      marker: (b) => (b.player.mech.x < -240 && b.player.mech.y < 45 ? LEDGE : !bridged && b.player.mech.y > 45 && b.player.mech.x < -170 ? { x: -262, z: -418 } : { x: -110, z: -420 }),
      update(b) {
        if (bridged || !b.arena.buildings.some((x) => x.kind === 'derrick' && x.lying)) return;
        bridged = true;
        b.radio('That will hold. Walk across it, and do not look down.');
      },
      done: (b) => b.player.mech.y > 48 && b.player.mech.z < -396 && b.player.mech.z > -444 && b.player.mech.x > -172,
    },
    {
      text: 'Clear the crest of the dam', how: 'Get inside the shield dome, or destroy its carrier first.', say: 'You are on the crest. The shield carrier covers their mech. Get inside its dome, or break the carrier first.', marker: around('crest', { x: 100, z: -420 }), progress: count('crest'),
      begin(b) {
        const own = { tag: 'crest', sight: 420 };
        const heavy = b.random() < 0.5;
        post(b.addMech(1, variant(heavy ? 'kondor' : 'sakal', heavy ? { lt1: null } : { la1: 'laserL' }, heavy ? 0.6 : 0.8), { x: 170, z: -420 }, { ...own, skill: 0.45 }));
        post(b.addVehicle(1, 'warden', { x: 150, z: -424 }, own));
        post(b.addVehicle(1, 'tank', { x: 105, z: -412 }, own));
        if (!heavy) b.addVehicle(1, 'mender', { x: 190, z: -430 }, own);
        // They hold the crest and chase nobody down the road.
        for (const u of b.hostiles()) if (u.tag === 'crest' && u.ai) u.ai.zone = { west: -168, east: 282, north: -444, south: -394 };
        for (const x of [60, 120]) b.addSquad(1, { x, z: -418 }, { tag: 'crest' });
        atop(b, 'pillbox', { x: 240, z: -418 }, { sight: 150 });
      },
      done: (b) => left(b, 'crest') === 0,
    },
    {
      text: 'Place three charges on the dam', how: 'D-pad ← sends the team to the marks. Guard them while they work.', say: 'Clear. Three charges, one at each end and one in the middle. The team knows what to do. Hold the crest while they work.', progress: (b) => `${CHARGES.filter((c) => b.site(c.id).done).length}/3`,
      marker: (b) => CHARGES.find((c) => !b.site(c.id).done) ?? null,
      begin(b) {
        for (const c of CHARGES) b.site(c.id).open = true;
        for (const dam of intact(b, 'dam')) dam.hp = Math.min(dam.hp, 3000);
      },
      update(b) {
        const n = CHARGES.filter((c) => b.site(c.id).done).length;
        if (waves > n || waves === 2) return;
        if (waves++ === 0) party(b, ['drone', 'drone', 'heli', 'drone'], { x: 0, z: -650 }, CREST, 'wave0');
        else {
          party(b, ['drone', 'drone', 'drone', 'tank', 'apc'], { x: 262, z: -350 }, CREST, 'wave1');
          b.addMech(1, variant('sakal', { la1: 'laserM' }, 0.8), { x: 280, z: -330 }, { skill: 0.4, sight: 2000, tag: 'wave1' });
        }
      },
      done: (b) => CHARGES.every((c) => b.site(c.id).done) || intact(b, 'dam').length === 0,
    },
    {
      text: 'Get to the extraction point before the dam breaks', how: 'Wait for the team to board, then run east.', say: 'Charges are live. Take the team aboard and run. The dropship waits in the east, on high ground.', marker: PICKUP, progress: () => (burst ? '' : clock(clockLeft)),
      begin(b) {
        if (intact(b, 'dam').length === 0) breach(b);
        party(b, ['scout', 'drone', 'drone'], { x: 520, z: -200 }, PICKUP, 'last');
      },
      update(b, dt) {
        clockLeft -= dt;
        if (clockLeft <= 0 && !burst) breach(b);
      },
      done: (b) => near(b, PICKUP, 42),
      after(b) {
        if (!burst) breach(b);
        b.settle('team', b.crew && b.crew.count >= 4 ? 'done' : 'failed');
        b.settle('cache', 'failed');
      },
    },
  ], {
    mend: 0.18,
    start(b) {
      b.fauna.wary = true;
      wire(b);
      plates(b);
      relays(b, 18);
      b.platforms = b.arena.buildings.filter((x) => x.kind === 'lift').map((building) => ({ building, stops: [{ x: building.x, y: building.y, z: building.z }, { x: 40, y: building.y, z: building.z }], at: 0, speed: 7, moving: false }));
      b.addSite('sluice', 'VALVE', VALVE, 22, false);
      for (const c of CHARGES) b.addSite(c.id, 'CHARGE', c, 11, false);
      b.addObjective({ id: 'team', text: 'Bring at least four engineers home', bonus: true });
      b.addObjective({ id: 'cache', text: 'Burn the fuel in the fort', marker: { x: 388, z: -385 }, bonus: true });
      const camp = { tag: 'camp', sight: 400 };
      party(b, ['drone', 'drone', 'scout', 'tank', 'drone'], { x: 0, z: 600 }, CAMP, 'camp');
      b.addSquad(1, { x: -40, z: 590 }, camp);
      b.addSquad(1, { x: -100, z: 575 }, camp);
      b.addSquad(0, { x: -110, z: 640 }, { tag: 'guards' });
      garrison(b, FORT, { inside: ['tank', 'scout'], outside: ['scout'], towers: 2, squads: 2, sight: 150 });
      const boat = b.addVehicle(1, 'tank', { x: 100, z: -260 }, { sight: 240 });
      drive(boat, [{ x: 90, z: -280 }, { x: 60, z: -170 }], 0.25);
      for (const p of [{ x: 150, z: -170 }, { x: 225, z: -300 }]) b.addVehicle(1, 'pillbox', { x: p.x + 28, z: p.z + 24 }, { sight: 200 });
    },
    update(b, dt) {
      labour(b, dt);
      if (b.objective('cache').state === 'active' && intact(b, 'cache').length === 0) b.settle('cache', 'done');
      if (!mourned && b.crew?.count === 0) {
        mourned = true;
        b.radio('We have lost the whole team. You will have to do their work yourself. Stand where they would have stood.');
      }
    },
  });
}

export const HIGHWATER: MissionDef = {
  id: 'highwater', name: 'High Water', place: 'River gorge and dam, rain', type: 'Demolition', biome: 'highland', threat: 4, pay: 5_600_000,
  brief: 'A dam feeds the factories of the enemy, and today it breaks. Pick up a team of engineers at the river camp and take them up the gorge. The river has to be closed before you can walk in its bed. A pumping station inside the rock leads up to the dam, and so does a road that passes under the walls of a fort. The engineers ride on your mech, weld its armor while you stand still, and do what guns cannot.',
  goals: ['Relieve the river camp', 'Close the river', 'Destroy the pumps in the rock', 'Clear the crest and place the charges', 'Get out before the dam breaks', 'Bonus: bring at least four engineers home', 'Bonus: burn the fuel in the fort'],
  start: { x: -60, z: 850 }, heading: 0, wingman: null, seed: 21, size: 2016, ease: 0.35, route: [CAMP, VALVE, STATION, CREST, PICKUP],
  flats: [{ x: FORT.x, z: FORT.z, radius: 130, level: 18 }, { ...PICKUP, radius: 60, level: 18 }, { x: 270, z: -340, radius: 50, level: 18 }], roads: [[1, 2], [2, 0]], works: LAND, buildings: BUILDINGS, pools: POOLS,
  script: highWater,
};
