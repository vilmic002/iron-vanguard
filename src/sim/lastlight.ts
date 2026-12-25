import type { Building, BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import type { VehicleId } from './chassis';
import type { MissionDef } from './missions';
import { aboard, moveRig, placeOn, rigOf, rigged, seenFrom, type Rig } from './rigs';
import { at, clock, drive, hunter, labour, left, near, post, staged, variant } from './stages';
import { smoothstep, type Flat, type Road } from './terrain';
import { alive, type Unit } from './unit';
import { clamp, distance2d, type Vec2 } from './vec';
import type { Works } from './works';

/** Last Light: an old freighter at the bottom of a pit is the only way off this moon. Its tanks fill slowly, they come from every side, and when its engines run, the player has to walk up its ramp before it closes. */

const LEVEL = 14;
const SHIP = { x: 0, z: -40 };
/** Where the skids of the ship stand, and where the ramp ends */
const FOOT = { x: 0, z: 52 };
const HOLD = 56;
const START = { x: 70, z: 850 };
const PUMPS: readonly Vec2[] = [{ x: -112, z: 14 }, { x: 112, z: 22 }, { x: 78, z: -140 }];
/** Seconds until the tanks are full with all three pumps, and with none: then only the pump of the ship itself runs */
const FILL = { all: 400, none: 1100 } as const;
/** The fuel of the harvester */
const AHEAD = 0.3;
const RAMP = 50;
const FLIGHT = 17;

interface Post { id: 'west' | 'east' | 'north'; name: string; site: Vec2; guns: readonly (readonly [VehicleId, number, number])[] }
const POSTS: readonly Post[] = [
  { id: 'west', name: 'WEST GUNS', site: { x: -250, z: 96 }, guns: [['turret', -286, 60], ['turret', -290, 128], ['flak', -236, 60]] },
  { id: 'east', name: 'EAST GUNS', site: { x: 262, z: 74 }, guns: [['turret', 300, 40], ['turret', 298, 110], ['flak', 246, 40]] },
  { id: 'north', name: 'NORTH GUNS', site: { x: 10, z: -330 }, guns: [['turret', -34, -352], ['turret', 56, -350]] },
];
const FROM = { west: { x: -840, z: 40 }, east: { x: 840, z: 10 }, south: { x: 130, z: 830 }, north: { x: 60, z: -800 } } as const;
type Side = keyof typeof FROM;

/** The way from the ship up to the northern guns, and on to the hills */
const CLIMB = [{ x: -110, z: 0, level: LEVEL }, { x: -205, z: -140, level: 26 }, { x: -170, z: -270, level: 42 }, { x: 10, z: -334, level: 44 }, { x: 60, z: -640, level: 58 }, { x: 60, z: -800, level: 58 }];

const LAND: Works = {
  rooms: [],
  mouth: 0,
  vents: [[-430, 420, 26], [420, 470, 24], [560, -260, 28], [-600, -330, 26], [-120, 560, 18]].map(([x, z, radius]) => ({ x: x!, z: z!, radius: radius! })),
  shape(x, z, h) {
    for (const v of this.vents!) {
      const r = Math.hypot(x - v.x, z - v.z) / v.radius;
      if (r < 1) h += (1 - r * r) * v.radius * 0.17;
    }
    const [dx, dz] = [x - SHIP.x, z - SHIP.z];
    const r = Math.max(1, Math.hypot(dx * 0.94, dz));
    h += (LEVEL + (h - LEVEL) * 0.3 - h) * (1 - smoothstep(520, 900, r));
    h += (LEVEL - h) * (1 - smoothstep(130, 240, r));
    // The mine has eaten its way into the hill: three terraces around the ship in the north, open towards the south.
    const side = smoothstep(0.12, 0.5, -dz / r);
    const wave = Math.sin(Math.atan2(dx, -dz) * 5) * 10;
    h += 15 * side * (smoothstep(172, 184, r + wave) + smoothstep(264, 278, r + wave) + smoothstep(372, 392, r - wave));
    // The ore carriers have left a way up over the terraces.
    for (let i = 1; i < CLIMB.length; i++) {
      const [p, q] = [CLIMB[i - 1]!, CLIMB[i]!];
      const t = clamp(((x - p.x) * (q.x - p.x) + (z - p.z) * (q.z - p.z)) / ((q.x - p.x) ** 2 + (q.z - p.z) ** 2), 0, 1);
      const off = Math.hypot(x - p.x - (q.x - p.x) * t, z - p.z - (q.z - p.z) * t);
      h += (p.level + (q.level - p.level) * t - h) * (1 - smoothstep(20, 34, off));
    }
    // What came out of it lies in long heaps in the south: the outer line.
    for (const [px, pz, yaw, long, high] of [[-190, 236, 0.35, 74, 24], [176, 252, -0.3, 80, 26], [-20, 420, 0.05, 90, 20], [-372, 40, 1.35, 60, 20], [384, 0, -1.4, 66, 22]] as const) {
      const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
      const [u, v] = [(x - px) * cos - (z - pz) * sin, (x - px) * sin + (z - pz) * cos];
      if (Math.abs(u) < long * 1.7 && Math.abs(v) < 70) h += high * (1 - smoothstep(long * 0.7, long * 1.5, Math.abs(u))) * Math.exp(-((v / 24) ** 2));
    }
    return h;
  },
};

const PLACES: Flat[] = [
  { ...START, radius: 56, level: 44 }, { x: 60, z: 300, radius: 34, level: 16 }, { x: 0, z: 90, radius: 60, level: LEVEL },
  { x: -262, z: 94, radius: 44, level: 20 }, { x: 272, z: 74, radius: 44, level: 20 }, { x: 10, z: -334, radius: 44, level: 44 }, { x: -205, z: -140, radius: 30, level: 26 },
  { ...FROM.west, radius: 40, level: 20 }, { ...FROM.east, radius: 40, level: 20 }, { ...FROM.north, radius: 40, level: 58 }, { x: -170, z: -270, radius: 26, level: 42 },
];
const ROADS: Road[] = [[0, 1], [1, 2], [2, 3], [2, 4], [2, 6], [6, 10], [10, 5], [5, 9], [3, 7], [4, 8]];

const FREIGHTER = rigged('freighter', { ...SHIP, y: LEVEL + 0.4, heading: 0 }, [
  ['keel', 0, 0, 0, { bridge: true, tag: 'ship' }],
  ...Array.from({ length: 7 }, (_, i) => ['tread', 0, 0, 59 + (i + 0.5) * 3.5, { bridge: true, wide: 1.36, tall: 3.9 - (i + 0.5) * 0.55, tag: 'step' }] as const),
  ['flank', -20.6, 4, 0, { tag: 'ship' }], ['flank', 20.6, 4, 0, { tag: 'ship' }], ['roof', 0, 31, 0, { tag: 'ship' }], ['prow', 0, 0, -78, { tag: 'ship' }],
  ...([[-32, -34], [32, -34], [-32, 36], [32, 36]] as const).map(([x, z]) => ['nacelle', x, 5, z, { tag: 'ship' }] as const),
]);

const BUILDINGS: BuildingSpec[] = [
  ...FREIGHTER,
  ...PUMPS.map((p, i) => at('generator', p.x, p.z, { team: 0, tag: 'pump', hp: 420, turned: i < 2 })),
  ...PUMPS.map((p, i) => at('fuel', p.x + (i ? 24 : -24), p.z - 8, { team: 0 })),
  // The mine: a head frame, halls, the gate from which everybody has come
  at('crane', -60, -160, { team: 0, yaw: 0.4 }), at('factory', -150, -66, { team: 0, turned: true }), at('shelter', 150, -70, { team: 0, turned: true }), at('gate', 0, -212, { team: 0 }), at('silo', -118, -120, { team: 0 }), at('silo', -102, -130, { team: 0, tall: 0.9 }),
  // The inner ring
  at('rampart', -78, 128, { team: 0, wide: 0.8, tall: 0.4, yaw: 0.35 }), at('rampart', 82, 134, { team: 0, wide: 0.8, tall: 0.4, yaw: -0.35 }), at('crates', -40, 104), at('crates', 44, 100, { turned: true }), at('shed', -150, 70), at('bay', 60, 92, { tag: 'bay:light' }),
  // The outer posts
  ...POSTS.flatMap(({ site }) => [at('bunker', site.x, site.z - 24, { team: 0, wide: 0.6 }), at('watch', site.x + (site.x < 0 ? 26 : -26), site.z + 26, { team: 0 })]),
  at('rampart', -310, 96, { team: 0, turned: true, wide: 0.9, tall: 0.45 }), at('rampart', 322, 74, { team: 0, turned: true, wide: 0.9, tall: 0.45 }), at('rampart', 66, -384, { team: 0, wide: 0.8, tall: 0.45 }), at('rampart', -46, -384, { team: 0, wide: 0.8, tall: 0.45 }),
  // On the plain
  at('ruin', 20, 660, { wide: 0.6, tall: 0.4 }), at('ruin', -260, 520, { wide: 0.6, tall: 0.5, turned: true }), at('dome', 330, 620, { wide: 0.5, tall: 0.5 }), at('ruin', -620, 150, { wide: 0.6, tall: 0.5 }), at('ruin', 620, 110, { wide: 0.6, tall: 0.5 }),
  ...[0, 1, 2, 3].map((i) => at('pylon', 150 - i * 6, 740 - i * 150, { yaw: 0.05 })), at('wagon', 210, 560, { yaw: 0.7 }), at('wagon', 232, 538, { yaw: 1 }), at('dome', -480, -60, { wide: 0.6, tall: 0.6 }), at('cooler', 520, -90, { tall: 0.8 }),
];

type Kind = VehicleId | 'lynx' | 'jackal' | 'condor' | 'hunter';
const WAVES: readonly (readonly [Side, readonly Kind[]])[] = [
  ['west', ['scout', 'tank', 'scout', 'apc']],
  ['east', ['tank', 'lynx', 'truck']],
  ['south', ['jackal', 'tank', 'scout', 'tank']],
  ['north', ['hunter', 'scout', 'lynx']],
  ['west', ['condor', 'tank', 'truck', 'tank']],
  ['east', ['jackal', 'lynx', 'tank', 'mender']],
  ['south', ['condor', 'jackal', 'tank', 'apc']],
  ['north', ['lynx', 'hunter', 'tank']],
];

function lastLight(): MissionScript {
  let rig: Rig;
  let fuel = 0;
  let wave = 0;
  let next = 0;
  /** Which side they come from next, told in advance by those who listen to them */
  let told = -1;
  let salvo = 40;
  let check = 0;
  let gate = RAMP;
  /** Seconds since the ship has left the ground */
  let flight = -1;
  let korrova: Unit | null = null;
  const said = new Set<string>();
  const guns: { post: Post; list: Unit[]; awake: boolean }[] = [];
  const once = (b: Battle, id: string, say: string) => {
    if (said.has(id)) return;
    said.add(id);
    b.radio(say);
  };
  const pumps = (b: Battle): Building[] => b.arena.buildings.filter((x) => x.tag === 'pump' && !x.dead);
  const inside = (b: Battle) => aboard(rig, b.player.mech) && seenFrom(rig, b.player.mech).z < HOLD && b.player.mech.y > rig.y + 3;
  const mech = (b: Battle, who: 'rys' | 'sakal' | 'kondor' | 'kolos', p: Vec2, o: { armor: number; skill: number; sight: number; tag: string; name?: string }) => b.addMech(1, variant(who, who === 'sakal' ? { la1: 'laserM' } : {}, o.armor), p, o);

  const wake = (b: Battle, id: Post['id']) => {
    const g = guns.find((x) => x.post.id === id)!;
    if (g.awake) return;
    g.awake = true;
    b.site(id).open = false;
    for (const u of g.list) if (alive(u)) u.ai!.sight = 420;
    b.report({ type: 'notice', text: `${g.post.name} READY` });
  };
  const send = (b: Battle, side: Side, kinds: readonly Kind[], tag = 'wave') => {
    kinds.forEach((kind, i) => {
      const p = { x: FROM[side].x + ((i % 2) - 0.5) * 26, z: FROM[side].z + (i >> 1) * 24 };
      const o = { sight: 2000, tag };
      if (kind === 'lynx') mech(b, 'rys', p, { ...o, armor: 0.9, skill: 0.45 });
      else if (kind === 'jackal') mech(b, 'sakal', p, { ...o, armor: 1, skill: 0.45 });
      else if (kind === 'condor') mech(b, 'kondor', p, { ...o, armor: 0.95, skill: 0.5 });
      else if (kind === 'hunter') b.addMech(1, hunter(0.9), p, { ...o, skill: 0.45, name: 'Hunter' });
      else b.addVehicle(1, kind, p, o);
    });
  };
  const next3 = (b: Battle) => {
    const [side, kinds] = WAVES[wave % WAVES.length]!;
    if (b.past.masts === 'listening' && told !== wave && b.time > next - 18) {
      told = wave;
      b.report({ type: 'notice', text: `INTERCEPTED: NEXT FROM THE ${side.toUpperCase()}` });
    }
    // Never more of them than can be fought at once
    if (b.time < next || left(b, 'wave') > 8) return;
    wave++;
    next = b.time + 52;
    send(b, side, kinds);
    if (wave % 3 === 0 && b.past.masts !== 'down') send(b, side, ['heli', 'heli']);
    b.report({ type: 'notice', text: `THEY COME FROM THE ${side.toUpperCase()}` });
  };
  /** Shells from behind the hills, unless their only siege guns lie on the plain as scrap */
  const shells = (b: Battle, dt: number) => {
    if (b.past.harvester === 'scrap' || (salvo -= dt) > 0) return;
    const owner = b.hostiles()[0];
    salvo = 26;
    if (!owner) return;
    const p = b.player.mech;
    if (aboard(rig, p)) return;
    b.report({ type: 'notice', text: 'SHELLS INCOMING' });
    once(b, 'shells', 'Those are the siege guns of the harvester. They have towed them over the hills. Do not stand still.');
    for (let i = 0; i < 4; i++) b.bombard({ x: p.x - Math.sin(p.heading) * p.speed * 3 + (b.random() - 0.5) * 54, z: p.z - Math.cos(p.heading) * p.speed * 3 + (b.random() - 0.5) * 54 }, owner, 420 + i * 36);
  };

  const fly = (b: Battle, dt: number) => {
    if (flight < 0) return;
    flight += dt;
    rig.thrust = Math.min(1, 0.35 + flight * 0.2);
    // It rises straight up first, and then turns its nose away from the hill, so that the pit lies below the open ramp.
    const up = Math.max(0, flight - 2);
    const fast = Math.min(up * 2.1, 17);
    const ahead = Math.max(0, flight - 8);
    const heading = rig.heading + dt * 0.035 * smoothstep(5, 9, flight);
    const go = Math.min(ahead * 3, 24) * dt;
    moveRig(b, rig, { x: rig.x - Math.sin(heading) * go, z: rig.z - Math.cos(heading) * go, y: rig.y + fast * dt, heading });
    if (flight > FLIGHT - 5) rig.shut = Math.min(1, rig.shut + dt * 0.2);
    // Nobody falls out of the hold.
    const spot = seenFrom(rig, b.player.mech);
    if (spot.z > HOLD - 6) Object.assign(b.player.mech, placeOn(rig, spot.x, HOLD - 6));
    if (rig.y < LEVEL + 40) for (const u of b.units) if (!u.player && alive(u) && distance2d(u.mech, rig) < 80 && u.mech.y < rig.y) b.scorch(u, 160 * dt, 'ct');
    if (flight > 6) once(b, 'below', 'Look back, if you like. That is all of it, the pit, and the mine, and everybody who wanted to keep us there.');
  };

  return staged([
    {
      text: 'Go down to the freighter', marker: FOOT, how: 'Go to the mark. The ship is at the bottom of the pit.',
      say: 'There she is, in the pit. She is sixty years old, she has carried ore all her life, and she is the only ship on Verdigris that is ours. Come down, before the others do.',
      begin(b) {
        rig = rigOf(b.arena, 'freighter');
        fuel = b.past.harvester === 'fuel' ? AHEAD : 0;
      },
      progress: () => `fuel ${Math.round(fuel * 100)} %`,
      update(b) {
        if (b.time > 14) once(b, 'hold', b.past.candle === 'people' ? 'The people from Taper are already in the hold, and some of them have asked for rifles.' : 'Everybody from the mine is already in the hold.');
        if (b.time > 24) once(b, 'tanks', b.past.harvester === 'fuel' ? 'The fuel from the harvester is in her tanks. That is almost a third.' : 'Her tanks are empty, and the pumps have not run since the war.');
      },
      done: (b) => near(b, SHIP, 260),
    },
    {
      text: 'Wake the guns before they come', delay: 1, how: 'Stand at the posts in the west, east and north, or send the engineers. There is not enough time for everything.',
      say: 'There are gun posts on three sides, and nobody has switched them on for years. Wake as many as you can. The first of them will be here in a minute and a half.',
      marker: (b) => guns.filter((g) => !g.awake).map((g) => g.post.site).sort((p, q) => distance2d(p, b.player.mech) - distance2d(q, b.player.mech))[0] ?? FOOT,
      begin(b) {
        next = b.time + 95;
      },
      progress: (b) => `${guns.filter((g) => g.awake).length}/3 posts, ${clock(Math.max(0, next - b.time))}`,
      done: () => guns.every((g) => g.awake),
      missed: (b) => b.time > next - 4,
    },
    {
      text: 'Hold them off until the tanks are full', delay: 1, how: 'Three pumps fill the ship. The more of them run, the sooner it is over. The guns can still be woken.',
      say: 'Here they come. The ship drinks from three pumps, one on each side and one behind her. If they lose us a pump, we lose minutes.',
      marker: (b) => {
        const p = b.hostiles('wave').sort((u, v) => distance2d(u.mech, SHIP) - distance2d(v.mech, SHIP))[0];
        return p && distance2d(p.mech, SHIP) < 420 ? p.mech : FOOT;
      },
      progress: (b) => `fuel ${Math.floor(fuel * 100)} %, ${pumps(b).length}/3 pumps`,
      update(b) {
        next3(b);
        if (fuel > 0.5) once(b, 'half', 'Half full. The chief engineer says that half is enough to get up, and not enough to stay up.');
        if (pumps(b).length === 2) once(b, 'pump', 'We have lost a pump! Keep them away from the other two.');
        if (pumps(b).length === 0) once(b, 'pumps', 'All three pumps are gone. She still has her own, and it is a very small one.');
        if (fuel > 0.8) once(b, 'soon', 'Four fifths. Come closer to the ship. Leave the outer posts to the guns.');
      },
      done: () => fuel >= 1,
      after(b) {
        b.settle('pumps', pumps(b).length === 3 ? 'done' : 'failed');
      },
    },
    {
      text: (b) => (b.past.candle === 'korrova' ? 'Hold the ramp while the engines warm up' : 'Hold the ramp against Colonel Korrova'), delay: 2, marker: () => (korrova && alive(korrova) ? korrova.mech : FOOT), how: 'Stay near the ramp. The engines need seventy seconds.',
      say: (b) => (b.past.candle === 'korrova'
        ? 'She is full. Engines in seventy seconds. They have nobody left who gives them orders, and they come all the same. Stay near the ramp.'
        : 'She is full. Engines in seventy seconds. And there is somebody on the open channel: Colonel Korrova, in person. She says that nobody leaves this moon without her signature.'),
      begin(b) {
        next = b.time + 70;
        if (b.past.candle === 'korrova') return send(b, 'south', ['tank', 'lynx', 'scout', 'tank'], 'last');
        korrova = mech(b, 'kolos', { x: 40, z: 560 }, { armor: 1.1, skill: 0.55, sight: 2000, tag: 'last', name: 'Colonel Korrova' });
        mech(b, 'sakal', { x: 90, z: 580 }, { armor: 0.95, skill: 0.5, sight: 2000, tag: 'last', name: 'Colonel\'s guard' });
        b.addVehicle(1, 'tank', { x: 0, z: 590 }, { sight: 2000, tag: 'last' });
      },
      progress: (b) => clock(Math.max(0, next - b.time)),
      update: (b, dt) => {
        rig.thrust = clamp(rig.thrust + dt * 0.004, 0, 0.25);
        if (korrova && !alive(korrova)) once(b, 'korrova', 'The Colonel is down. She has climbed out, and she is walking. Let her walk.');
      },
      done: (b) => b.time > next,
    },
    {
      text: 'Walk up the ramp', delay: 1, marker: () => placeOn(rig, 0, 10), how: 'Go into the hold, over the ramp at the stern. It closes when the time is up, with or without you.',
      say: 'Engines are running. Everybody in! That means you. The guns drive themselves, leave them. The ramp closes in fifty seconds, and I will not be able to stop it.',
      begin(b) {
        gate = RAMP;
        send(b, 'west', ['scout', 'tank'], 'last');
        send(b, 'east', ['scout', 'tank'], 'last');
      },
      progress: () => `ramp closes in ${clock(Math.max(0, gate))}`,
      update(b, dt) {
        gate -= dt;
        if (gate < 15) once(b, 'gate', 'Fifteen seconds! Run!');
        if (gate > 0 || inside(b)) return;
        b.radio('The ramp is closing. I am sorry. I am so sorry. We have to go.');
        rig.shut = 1;
        b.finish('lost');
      },
      done: inside,
      after(b) {
        flight = 0;
        rig.shut = 0.2;
        // The end of the ramp has left the ground.
        for (const x of b.arena.buildings) if (x.tag === 'step') x.dead = true;
        for (const s of b.infantry.of(0)) s.aboard = true;
      },
    },
    {
      text: 'Last light', delay: 0, say: 'You are in. Hold on to something. All engines.',
      done: () => flight > FLIGHT,
      after: (b) => b.radio('We are above the haze. There is Maren, and there is the sun. Good morning, everybody.'),
    },
  ], {
    mend: 0.35,
    start(b) {
      b.addCrew();
      for (const p of POSTS) {
        b.addSite(p.id, p.name, p.site, 9);
        guns.push({ post: p, awake: false, list: p.guns.map(([kind, x, z]) => b.addVehicle(0, kind, { x, z }, { sight: 0, tag: 'guns' })) });
      }
      b.addObjective({ id: 'pumps', text: 'Keep all three pumps running', bonus: true });
      b.addObjective({ id: 'guns', text: 'Wake all three gun posts', bonus: true });
      // Our own: two tanks, two squads, and whoever came out of Taper
      for (const s of [-1, 1]) post(b.addVehicle(0, 'tank', { x: s * 58, z: 112 }, { tag: 'ours' }));
      for (const s of [-1, 1]) b.addSquad(0, { x: s * 90, z: 116 }, { tag: 'ours' });
      if (b.past.candle === 'people') {
        for (const p of [{ x: -236, z: 116 }, { x: 246, z: 96 }, { x: 0, z: 118 }]) b.addSquad(0, p, { tag: 'ours' });
        wake(b, 'north');
      }
      // Somebody has found the pit already.
      drive(b.addVehicle(1, 'scout', { x: 0, z: 560 }, { tag: 'picket', sight: 280 }), [{ x: -60, z: 560 }, { x: 170, z: 600 }, { x: 90, z: 440 }], 0.4);
      b.addVehicle(1, 'tank', { x: 130, z: 470 }, { tag: 'picket', sight: 280 });
      mech(b, 'rys', { x: -70, z: 480 }, { armor: 0.9, skill: 0.4, sight: 280, tag: 'picket' });
      b.addSquad(1, { x: 40, z: 610 }, { tag: 'picket' });
      b.fields.lay(b, { x: 4, z: 335, yaw: 0, long: 40, wide: 50 });
      b.panels.push({ console: b.arena.buildings.find((x) => x.tag === 'bay:light')!, door: 'service', held: 0, known: true });
    },
    update(b, dt, stage) {
      labour(b, dt);
      for (const g of guns) if (!g.awake && b.site(g.post.id).done) wake(b, g.post.id);
      if (guns.every((g) => g.awake)) b.settle('guns', 'done');
      else if (stage > 2) b.settle('guns', 'failed');
      if (stage >= 1 && fuel < 1) {
        const n = pumps(b).length;
        fuel = Math.min(1, fuel + dt * (1 / FILL.none + (n / 3) * (1 / FILL.all - 1 / FILL.none)));
      }
      if (stage >= 2 && stage < 5) shells(b, dt);
      fly(b, dt);
      if ((check -= dt) > 0) return;
      check = 1.5;
      const goals = pumps(b);
      for (const u of b.hostiles()) {
        if (!u.ai || u.tag === 'picket') continue;
        // Guns on wheels want the pumps, the mechs want the player.
        if ((u.chassis.id === 'tank' || u.chassis.id === 'truck') && !u.ai.siege && u.tag === 'wave') u.ai.siege = [...goals].sort((p, q) => distance2d(p, u.mech) - distance2d(q, u.mech))[0] ?? null;
        if (!u.target && !u.ai.siege) u.ai.seen = { x: b.player.mech.x, z: b.player.mech.z };
      }
    },
  });
}

export const LASTLIGHT: MissionDef = {
  id: 'lastlight', name: 'Last Light', place: 'Verdigris, the mine', type: 'Last stand', biome: 'verdigris', threat: 5, pay: 5_400_000,
  brief: 'An old freighter at the bottom of the pit is the only way off Verdigris. It needs fuel and time. Wake the guns, keep the pumps running, and when its engines are hot, walk up that ramp yourself: nobody will come for you.',
  goals: ['Go down to the freighter', 'Wake the guns before they come', 'Hold them off until the tanks are full', 'Hold the ramp', 'Walk up the ramp before it closes', 'Bonus: keep all three pumps running', 'Bonus: wake all three gun posts'],
  echo: (c) => [
    ...(c.harvester === 'fuel' ? ['The fuel of the harvester is in the tanks, but its siege guns still shoot.'] : c.harvester === 'scrap' ? ['The harvester is scrap: no siege guns, and no fuel either.'] : []),
    ...(c.candle === 'people' ? ['The people from Taper fight with you. Korrova is still out there.'] : c.candle === 'korrova' ? ['Korrova is our prisoner. Nobody leads the last attack.'] : []),
    ...(c.masts === 'down' ? ['The transmitters are down: no gunships.'] : c.masts === 'listening' ? ['We listen in: you know where they come from.'] : []),
  ],
  start: START, heading: 0.08, wingman: null, seed: 58, size: 2016, ease: 0.5, route: [{ x: 60, z: 300 }, FOOT],
  flats: PLACES, roads: ROADS, works: LAND, buildings: BUILDINGS,
  script: lastLight,
};
