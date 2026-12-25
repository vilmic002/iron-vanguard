import type { Building, BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import type { VehicleId } from './chassis';
import { standing } from './infantry';
import type { MissionDef } from './missions';
import { Track, moveRig, rigOf, rigged, type Rig } from './rigs';
import { at, atop, clock, count, drive, hunter, labour, left, near, post, staged, variant } from './stages';
import { Searchlights } from './sweep';
import { smoothstep, type Flat, type Road } from './terrain';
import { alive, type Unit } from './unit';
import { distance2d, type Vec2 } from './vec';
import type { Works } from './works';

/** Three Candles: three ships as tall as towers stand on their pads and count down. One carries ammunition, one the woman who took this moon, and the third something that nobody has talked about. There is no time for all of them. */

const LEVEL = 12;
const DAIS = 6;
type ShipId = 'tallow' | 'wick' | 'taper';
interface Pad extends Vec2 { id: ShipId; name: string; /** Seconds on its clock in the beginning */ clock: number; /** Where its power comes from */ pump: Vec2; /** Where the tower stands from which it is fuelled */ tower: Vec2 }
const PADS: readonly Pad[] = [
  { id: 'tallow', name: 'Tallow', x: -520, z: -40, clock: 400, pump: { x: -700, z: 130 }, tower: { x: -552, z: -40 } },
  { id: 'wick', name: 'Wick', x: 20, z: -580, clock: 700, pump: { x: 220, z: -740 }, tower: { x: 52, z: -580 } },
  { id: 'taper', name: 'Taper', x: 600, z: -150, clock: 820, pump: { x: 820, z: -20 }, tower: { x: 632, z: -150 } },
];
const [TALLOW, WICK, TAPER] = PADS as [Pad, Pad, Pad];
/** How fast the clocks run: as long as nobody has raised the alarm, after that, and with the power of a pad cut */
const RATE = { quiet: 0.62, loud: 1, dark: 0.45 } as const;

const START = { x: 60, z: 1010 };
const CREST = { x: 40, z: 560 };
const YARD = { x: 40, z: 60 };
const DOORS = { x: 600, z: -92 };
const CLAMPS = { x: 20, z: -522 };
const HOME = { x: -900, z: 470 };

/** The rails: out of the tunnel in the west, through the yard, to the foot of the third ship */
const RAILS = new Track([{ x: -1190, z: 330 }, { x: -760, z: 330 }, { x: -240, z: 90 }, { x: 330, z: 60 }, { x: 560, z: -62 }, { x: 760, z: -80 }], 120);
const TRAIN = { engine: 30, wagon: 28, wagons: 5, pace: 12, wait: 34 };
/** How far the locomotive has come when the train stands at the pad, and when it has vanished in the tunnel */
const STOP = RAILS.length - 60;
const LEAVE = 20;

const LAND: Works = {
  rooms: [],
  mouth: 0,
  vents: [[-250, 420, 24], [330, 360, 22], [-180, -330, 26], [330, -420, 20], [880, 260, 28], [-860, -300, 30], [-330, -760, 26]].map(([x, z, radius]) => ({ x: x!, z: z!, radius: radius! })),
  shape(x, z, h) {
    for (const v of this.vents!) {
      const r = Math.hypot(x - v.x, z - v.z) / v.radius;
      if (r < 1) h += (1 - r * r) * v.radius * 0.17;
    }
    // A wide shallow bowl with the pads in it. From its southern edge all three ships can be seen.
    const d = Math.hypot((x - 30) / 1.12, z + 230);
    h += (LEVEL + (h - LEVEL) * 0.22 - h) * (1 - smoothstep(640, 960, d));
    h += 30 * Math.exp(-(((z - 590 - Math.sin(x / 170) * 34) / 76) ** 2)) * (1 - smoothstep(620, 900, Math.abs(x)));
    // The rails lie on a dam, the only cover out there.
    const p = RAILS.point(RAILS.nearest({ x, z }));
    const off = Math.hypot(x - p.x, z - p.z);
    h += (LEVEL + 1 - h) * (1 - smoothstep(9, 26, off));
    // The hill with the tunnel
    h += 64 * smoothstep(210, 40, Math.hypot(x + 1230, z - 330)) * smoothstep(12, 34, Math.abs(z - 330) + Math.max(0, x + 1130));
    return h;
  },
};

const PLACES: Flat[] = [
  { ...START, radius: 56, level: 52 }, { ...CREST, radius: 30, level: 38 }, { ...YARD, radius: 130, level: LEVEL + 1 }, ...PADS.map((p) => ({ x: p.x, z: p.z, radius: 104, level: LEVEL })), ...PADS.map((p) => ({ ...p.pump, radius: 56, level: LEVEL + 2 })), { ...HOME, radius: 46, level: 14 },
];
const ROADS: Road[] = [[0, 1], [1, 2], [2, 3], [2, 4], [2, 5], [3, 6], [4, 7], [5, 8], [3, 9]];

const ship = ({ id, x, z }: Pad) => rigged(id, { x, z, y: LEVEL + DAIS, heading: 0 }, [['candle', 0, 0, 0, { team: 1, tag: `ship:${id}` }]]);
const car = (i: number) => {
  const s = STOP - (i ? TRAIN.engine / 2 + 1 + (i - 0.5) * TRAIN.wagon : 0);
  const long = i ? TRAIN.wagon - 2 : TRAIN.engine;
  return { back: STOP - s, long };
};
const train = Array.from({ length: TRAIN.wagons + 1 }, (_, i) => {
  const { back, long } = car(i);
  return rigged(`car${i}`, { ...RAILS.pose(STOP - back, long), y: LEVEL + 1 }, [i ? ['wagon', 0, 0, 0, { bridge: true, tag: 'wagon', hp: 90000 }] : ['engine', 0, 0, 0, { tag: 'engine', hp: 90000 }]]);
}).flat();
const around = (p: Vec2, list: readonly (readonly [Parameters<typeof at>[0], number, number, Parameters<typeof at>[3]?])[]) => list.map(([kind, x, z, o]) => at(kind, p.x + x, p.z + z, o));

const BUILDINGS: BuildingSpec[] = [
  ...PADS.flatMap((p) => [
    ...ship(p), at('dais', p.x, p.z, { team: 1 }), at('derrick', p.tower.x, p.tower.z, { team: 1, tag: `tower:${p.id}`, top: LEVEL + DAIS + 99, tall: 1.1, hp: 260 }),
    at('feeder', p.pump.x, p.pump.z, { team: 1, tag: `line:${p.id}` }), ...[0.4, 0.75].map((k) => at('pylon', p.pump.x + (p.x - p.pump.x) * k, p.pump.z + (p.z - p.pump.z) * k, { team: 1, tag: `line:${p.id}`, yaw: Math.atan2(p.pump.x - p.x, p.pump.z - p.z) })),
    // Tanks at the edge of each pad: what burns there also burns the ship.
    at('fuel', p.x - 58, p.z + 30, { team: 1 }), at('fuel', p.x - 60, p.z + 12, { team: 1 }), at('sweeper', p.x + 70, p.z + 66, { team: 1, tag: 'light', yaw: 2.6 }),
  ]),
  ...train,
  // Tallow: crates of ammunition everywhere
  ...around(TALLOW, [['crates', -70, 74], ['crates', -52, 82, { turned: true }], ['crates', 20, 78], ['crates', 38, 84], ['bunker', 0, 118, { wide: 0.7, team: 1 }], ['watch', 86, 6, { team: 1 }], ['shelter', -110, -50, { team: 1, turned: true }], ['rampart', 74, 100, { wide: 0.7, tall: 0.45, yaw: 0.6 }]]),
  // Wick: the best guarded, with a control tower
  ...around(WICK, [['spire', -130, 60, { team: 1, tag: 'control' }], ['watch', 92, 60, { team: 1 }], ['watch', -84, -78, { team: 1 }], ['barracks', 120, -10, { team: 1, turned: true }], ['rampart', -60, 116, { wide: 0.9, tall: 0.45 }], ['rampart', 74, 122, { wide: 0.9, tall: 0.45 }], ['dome', 150, -90, { team: 1 }], ['crates', -20, 96]]),
  // Taper: fences around nothing one could name, and barracks without windows
  ...around(TAPER, [['shelter', 126, 10, { team: 1, turned: true, tag: 'pens' }], ['shelter', 126, -60, { team: 1, turned: true, tag: 'pens' }], ['watch', 90, 104, { team: 1 }], ['watch', -92, -20, { team: 1 }], ['barracks', -30, -104, { team: 1 }], ['rampart', -84, 60, { wide: 0.6, tall: 0.4, turned: true }]]),
  ...around(TALLOW.pump, [['cooler', -34, 20, { team: 1 }], ['shed', 30, 26]]), ...around(WICK.pump, [['cooler', 38, -10, { team: 1 }], ['cooler', 44, 16, { team: 1, tall: 0.8 }]]), ...around(TAPER.pump, [['cooler', 34, 14, { team: 1 }], ['shed', -30, 22]]),
  // The rail yard: rows of cars, cranes, sheds
  ...[-110, -78, -46, 60, 92, 124].flatMap((x, i) => [0, 1, 2].filter((k) => (i * 3 + k * 5) % 7 !== 3).map((k) => at('wagon', x + YARD.x, YARD.z - 60 - k * 30, { team: 1, yaw: 0.02 * i, bridge: false }))),
  at('crane', YARD.x - 20, YARD.z - 60, { yaw: 1.4 }), at('crane', YARD.x + 170, YARD.z - 96, { yaw: 3 }), at('factory', YARD.x + 20, YARD.z + 100, { team: 1 }), at('shelter', YARD.x - 90, YARD.z + 106, { team: 1 }), at('comms', YARD.x + 76, YARD.z + 92, { team: 1, tall: 0.7 }), at('crates', YARD.x + 130, YARD.z + 80), at('bay', YARD.x + 20, YARD.z + 124, { tag: 'bay:yard' }),
  // On the way there
  at('ruin', 160, 760, { wide: 0.6, tall: 0.4 }), at('ruin', -90, 820, { wide: 0.5, tall: 0.35, turned: true }), at('watch', 100, 556, { team: 1 }), at('barracks', -30, 540, { team: 1 }), at('dome', -420, 700, { wide: 0.5, tall: 0.5 }), at('ruin', 460, 480, { wide: 0.5, tall: 0.4 }), at('ruin', -760, -520, { wide: 0.6, tall: 0.5 }), at('dome', 420, -900, { wide: 0.7, tall: 0.7 }),
  at('rampart', -1092, 296, { wide: 0.7, tall: 0.9, yaw: 0.1 }), at('rampart', -1092, 364, { wide: 0.7, tall: 0.9, yaw: -0.1 }), at('shed', HOME.x + 30, HOME.z + 20),
];

interface Ship { pad: Pad; rig: Rig; hull: Building; left: number; rise: number; state: 'waiting' | 'lifting' | 'gone' | 'burnt' | 'locked' | 'open' }

function threeCandles(): MissionScript {
  const ships: Ship[] = [];
  let lights: Searchlights;
  let choice: 'korrova' | 'people' | null = null;
  let found = false;
  let korrova: Unit | null = null;
  /** The train: how far the locomotive has come, which way it goes, and how long it still waits */
  const rails = { s: STOP, way: -1 as 1 | -1, wait: TRAIN.wait, speed: 0, hold: false };
  let folk = 0;
  let wave = 0;
  let next = 0;
  let beep = 0;
  const said = new Set<string>();
  const once = (b: Battle, id: string, say: string) => {
    if (said.has(id)) return;
    said.add(id);
    b.radio(say);
  };
  const of = (id: ShipId) => ships.find((s) => s.pad.id === id)!;
  const there = (s: Ship) => s.state === 'waiting' || s.state === 'locked' || s.state === 'open';
  const dark = (b: Battle, id: ShipId) => b.site(`pump:${id}`).done || b.arena.buildings.some((x) => x.dead && x.tag === `line:${id}`);
  const mech = (b: Battle, who: 'rys' | 'sakal' | 'kondor' | 'kolos', p: Vec2, o: { armor: number; skill: number; sight: number; tag: string; name?: string }) => b.addMech(1, variant(who, who === 'sakal' ? { la1: 'laserM' } : {}, o.armor), p, o);
  const patrol = (b: Battle, kind: VehicleId, route: Vec2[], pace: number, tag: string, sight = 230) => drive(b.addVehicle(1, kind, route[0]!, { tag, sight }), route, pace);
  const ring = (p: Vec2, r: number, n = 6) => Array.from({ length: n }, (_, i) => (i / n) * Math.PI * 2).map((a) => ({ x: p.x + Math.sin(a) * r, z: p.z + Math.cos(a) * r }));

  const fire = (b: Battle, at: Vec2, radius: number, most: number) => {
    for (const u of b.units) {
      const d = distance2d(u.mech, at);
      if (alive(u) && d < radius) b.scorch(u, most * (1 - d / radius) * (u.player ? 1 : 4), u.player ? undefined : 'ct');
    }
    for (const s of b.infantry.squads) if (!s.aboard && distance2d(s, at) < radius) for (const p of s.soldiers) p.down ??= 0;
  };

  /** The clocks, the launches, and what a launch does to whoever stands below it */
  const count3 = (b: Battle, dt: number) => {
    for (const s of ships) {
      const { id, name } = s.pad;
      if (s.hull.dead && s.state !== 'burnt' && s.state !== 'gone') {
        s.state = 'burnt';
        s.rig.thrust = 0;
        fire(b, s.pad, 170, 60);
        b.report({ type: 'thud', at: { x: s.pad.x, y: LEVEL + 20, z: s.pad.z }, weight: 1 });
        b.report({ type: 'notice', text: `${name.toUpperCase()} DESTROYED` });
        if (id === 'taper') {
          b.radio('No. No! There were people in there. There were people in all of those holds.');
          b.settle('people', 'failed');
        }
        continue;
      }
      if (s.state === 'waiting') {
        const cut = dark(b, id);
        if (cut && !said.has(`dark:${id}`)) {
          said.add(`dark:${id}`);
          b.site(`pump:${id}`).open = false;
          for (const x of b.arena.buildings) if (x.tag === `line:${id}`) x.idle = true;
          b.report({ type: 'notice', text: `${name.toUpperCase()}: POWER CUT` });
          once(b, 'cut', 'Its pumps are running on batteries now. The clock is not stopped, but it has become very slow.');
        }
        s.left -= dt * (b.alarms ? RATE.loud : RATE.quiet) * (cut ? RATE.dark : 1);
        // The others are waiting for Tallow to be out of the way.
        if (id !== 'tallow' && of('tallow').state === 'waiting') s.left = Math.max(s.left, 180);
        s.rig.thrust = Math.max(0, Math.min(0.3, (9 - s.left) / 20));
        if (s.left > 0) continue;
        s.state = 'lifting';
        b.report({ type: 'notice', text: `${name.toUpperCase()} IS LAUNCHING` });
        b.radio(id === 'tallow' ? 'Tallow is leaving, with a thousand tons of ammunition. We will meet it again, all of it. Go on.' : id === 'wick' ? 'There goes Wick, and Korrova with it. You will hear from her.' : 'Taper is leaving. Whoever was in there is on the way up now.');
      }
      if (s.state !== 'lifting') continue;
      s.rig.thrust = Math.min(1, s.rig.thrust + dt * 0.4);
      if (s.rig.thrust < 0.75) continue;
      s.rise += dt * 5.5;
      moveRig(b, s.rig, { x: s.rig.x, z: s.rig.z, heading: s.rig.heading, y: s.rig.y + s.rise * dt });
      if (s.rig.y < 120) fire(b, s.pad, 74, 60 * dt);
      if ((beep -= dt) < 0) {
        beep = 0.35;
        b.report({ type: 'thud', at: { x: s.pad.x, y: LEVEL, z: s.pad.z }, weight: 0.5 });
      }
      if (s.rig.y < 1500) continue;
      s.state = 'gone';
      s.rig.gone = true;
      s.hull.dead = true;
    }
  };

  /** The train goes to and fro, until somebody has a better use for it. */
  const haul = (b: Battle, dt: number) => {
    const goal = rails.way > 0 ? STOP : choice === 'people' ? LEAVE : 150;
    const far = Math.abs(goal - rails.s);
    if (rails.hold) rails.speed = Math.max(0, rails.speed - dt * 4);
    else if (far < 0.5) {
      rails.speed = 0;
      if ((rails.wait -= dt) < 0) {
        rails.wait = TRAIN.wait;
        rails.way = rails.way > 0 ? -1 : 1;
      }
      return;
    } else rails.speed = Math.min(TRAIN.pace * (choice === 'people' ? 0.66 : 1), rails.speed + dt * 1.6, Math.max(0.6, far * 0.3));
    if (!rails.speed) return;
    rails.s += Math.sign(goal - rails.s) * Math.min(far, rails.speed * dt);
    for (let i = 0; i <= TRAIN.wagons; i++) {
      const { back, long } = car(i);
      moveRig(b, rigOf(b.arena, `car${i}`), { ...RAILS.pose(rails.s - back, long), y: LEVEL + 1 });
    }
  };
  const engine = (b: Battle) => b.arena.buildings.find((x) => x.tag === 'engine')!;

  const reveal = (b: Battle) => {
    if (found) return;
    found = true;
    b.radio('Wait. Listen to that, below the noise of the pumps. Somebody is knocking, from the inside, a great many hands. Taper is not carrying cargo. They fly down empty and come up full, and this is what they are full of.');
  };

  const SIDES: Record<string, Vec2> = { north: { x: 330, z: -640 }, east: { x: 1040, z: -240 }, south: { x: 380, z: 460 }, west: { x: -420, z: 420 } };
  const send = (b: Battle, side: string, kinds: readonly (VehicleId | 'lynx' | 'jackal' | 'condor' | 'hunter')[], tag = 'chase') => kinds.forEach((kind, i) => {
    const p = { x: SIDES[side]!.x + ((i % 2) - 0.5) * 24, z: SIDES[side]!.z + (i >> 1) * 22 };
    const o = { sight: 2000, tag };
    const u = kind === 'lynx' ? mech(b, 'rys', p, { ...o, armor: 0.9, skill: 0.45 }) : kind === 'jackal' ? mech(b, 'sakal', p, { ...o, armor: 1, skill: 0.5 }) : kind === 'condor' ? mech(b, 'kondor', p, { ...o, armor: 0.95, skill: 0.5 })
      : kind === 'hunter' ? b.addMech(1, hunter(0.9), p, { ...o, skill: 0.5, name: 'Hunter' }) : b.addVehicle(1, kind, p, o);
    if (choice === 'people' && (kind === 'tank' || kind === 'truck')) u.ai!.siege = engine(b);
  });

  const other = () => of(choice === 'korrova' ? 'taper' : 'wick');
  return staged([
    {
      text: 'Reach the edge of the launch field', marker: CREST, how: 'Go to the mark. As long as nobody raises the alarm, the ships are loaded slowly.',
      say: (b) => (b.past.masts === 'listening'
        ? 'Three ships, three clocks. We have read their loading lists. The one on the left, Tallow, takes ammunition. The one in the middle, Wick, takes Colonel Korrova. For the third, Taper, the list only says: four hundred, live. I have asked twice what that means.'
        : 'Three ships, three clocks. The one on the left, Tallow, takes ammunition. The one in the middle, Wick, takes Colonel Korrova, who runs all of this. What the third one takes, nobody knows.'),
      begin(b) {
        for (const p of PADS) ships.push({ pad: p, rig: rigOf(b.arena, p.id), hull: b.arena.buildings.find((x) => x.tag === `ship:${p.id}`)!, left: p.clock, rise: 0, state: 'waiting' });
      },
      done: (b) => near(b, CREST, 60) || b.player.mech.z < 420,
    },
    {
      text: 'Destroy Tallow before it leaves', delay: 1, how: 'Shoot the ship or the tanks at its foot, or pull its tower down on it with the cable. Then get away: it burns 170 metres around.', marker: TALLOW,
      say: 'There they stand. Tallow first: a thousand tons of ammunition, and all of it is meant for us. It does not have to be elegant. But be a hundred and seventy metres away when it goes. Each pad has a power house. Cut its line, and that clock almost stops.',
      progress: () => `Tallow ${clock(of('tallow').left)}`,
      done: () => of('tallow').state === 'burnt',
      missed: () => of('tallow').state === 'lifting' || of('tallow').state === 'gone',
      after(b) {
        b.settle('tallow', of('tallow').state === 'burnt' ? 'done' : 'failed');
        // Whoever has got this far has time for one of the other two, however long it took.
        for (const s of ships) if (s.state === 'waiting') s.left = Math.max(s.left, 300);
        b.radio(of('tallow').state === 'burnt' ? 'That was one candle. They will have seen that on Maren. The shock has stopped the other two clocks, and they are counting again from five minutes.' : 'The other two have to wait until the smoke has gone. You have five minutes, not more.');
      },
    },
    {
      text: 'Korrova, or the people', delay: 5, how: 'CLAMPS hold Wick on the ground, DOORS open Taper. As soon as you do one, the other ship leaves.',
      say: 'Two clocks left, and you cannot be in both places. You can lock the clamps of Wick, and Korrova stays here. Or you can open the doors of Taper. Whichever you touch first, the other one will not wait.',
      marker: (b) => (there(of('wick')) && (!there(of('taper')) || distance2d(b.player.mech, CLAMPS) < distance2d(b.player.mech, DOORS)) ? CLAMPS : there(of('taper')) ? DOORS : CLAMPS),
      progress: () => ['wick', 'taper'].map((id) => of(id as ShipId)).map((s) => `${s.pad.name} ${s.state === 'waiting' ? clock(s.left) : 'gone'}`).join(', '),
      begin(b) {
        b.site('clamps').open = there(of('wick'));
        b.site('doors').open = there(of('taper'));
        send(b, 'south', ['scout', 'tank', 'scout'], 'yard');
      },
      update(b) {
        for (const [id, ship] of [['clamps', 'wick'], ['doors', 'taper']] as const) if (!there(of(ship))) b.site(id).open = false;
      },
      done(b) {
        choice = b.site('clamps').done ? 'korrova' : b.site('doors').done ? 'people' : null;
        return choice !== null;
      },
      missed: () => !there(of('wick')) && !there(of('taper')),
      after(b) {
        for (const id of ['clamps', 'doors']) b.site(id).open = false;
        if (!choice) return b.radio('Both gone. Three candles, and we only blew out one of them.');
        b.decided.candle = choice;
        of(choice === 'korrova' ? 'wick' : 'taper').state = choice === 'korrova' ? 'locked' : 'open';
        if (other().state === 'waiting') other().left = Math.min(other().left, 24);
        if (choice === 'people') {
          rails.way = 1;
          rails.wait = 0;
        }
      },
    },
    {
      text: () => (choice === 'korrova' ? 'Stop Colonel Korrova' : choice === 'people' ? 'Bring the train with the people to the tunnel' : 'Break out of the launch field'), delay: 3,
      how: () => (choice === 'korrova' ? 'She comes out of the ship in her own mech. Her people hold their fire as long as the duel lasts.' : choice === 'people' ? 'Hold the platform until everybody is on the train, then stay with it. If the locomotive is lost, so are they.' : 'Go to the mark.'),
      say: () => (choice === 'korrova'
        ? 'The clamps have closed. She is not going anywhere. And there is her voice on the open channel: I would have preferred to talk about this in an office. She is coming down, in her own mech, and she tells everybody else to hold their fire. This one is hers.'
        : choice === 'people'
          ? 'The doors are open. Look at them, they are miners, and clerks, and children. The train on the rails can take them all to the tunnel. Keep everybody away from that platform.'
          : 'There is nothing left to hold here. Fight your way out.'),
      marker: (b) => (choice === 'korrova' ? korrova?.mech ?? WICK : choice === 'people' ? engine(b) : HOME),
      progress: (b) => (choice === 'korrova' ? count('korrova')(b) : choice === 'people' ? (folk < 1 ? `boarding ${Math.round(folk * 100)} %` : `locomotive ${Math.ceil((engine(b).hp / engine(b).maxHp) * 100)} %`) : ''),
      begin(b) {
        next = b.time + 10;
        if (choice === 'korrova') {
          const from = { x: WICK.x - 6, z: WICK.z + 66 };
          korrova = mech(b, 'kolos', from, { armor: 0.95, skill: 0.5, sight: 2000, tag: 'korrova', name: 'Colonel Korrova' });
          // It is a duel: her people lower their guns until it is over.
          for (const u of b.hostiles()) if (u !== korrova && u.ai) {
            Object.assign(u.ai, { sight: 0, alerted: false, siege: null, seen: null });
            u.target = null;
          }
        } else if (choice === 'people') {
          Object.assign(engine(b), { hp: 700, maxHp: 700, team: 0 });
          for (let i = 0; i < 6; i++) {
            const s = b.addSquad(0, { x: DOORS.x - 20 + i * 8, z: DOORS.z - 6 + (i % 2) * 8 }, { tag: 'people', size: 7 });
            Object.assign(s, { pace: 4.6, rocket: Infinity });
            s.gunner.power = 0;
          }
        }
      },
      update(b, dt) {
        if (choice === 'korrova') {
          if (wave === 0 && korrova && (!alive(korrova) || b.time > next + 170)) {
            wave++;
            if (alive(korrova)) {
              send(b, 'west', ['heli', 'heli'], 'korrova');
              b.radio('So much for the duel. She has called for gunships.');
            }
          }
          return;
        }
        if (choice !== 'people') return;
        const waves: readonly (readonly [string, Parameters<typeof send>[2]])[] = [['north', ['tank', 'lynx', 'scout']], ['east', ['jackal', 'tank', 'truck']], ['south', ['tank', 'hunter', 'heli']], ['west', ['condor', 'tank', 'scout']]];
        if (wave < waves.length && b.time > next) {
          const [side, kinds] = waves[wave++]!;
          next = b.time + 42;
          send(b, side, kinds);
          b.report({ type: 'notice', text: `THEY COME FROM THE ${side.toUpperCase()}` });
        }
        const ready = Math.abs(rails.s - STOP) < 1;
        if (folk < 1 && ready) {
          // They walk to the cars, and are in after a while.
          rails.hold = true;
          rails.wait = 0;
          folk = Math.min(1, folk + dt / 48);
          b.infantry.of(0, 'people').forEach((s, i, all) => {
            const c = rigOf(b.arena, `car${1 + (i % TRAIN.wagons)}`);
            if (!s.route.length && distance2d(s, c) > 12) s.route = [{ x: c.x + 4, z: c.z + 9 }];
            if (folk > (i + 1) / all.length && distance2d(s, c) < 30) for (const p of s.soldiers) p.down = Math.max(p.down ?? 0, 60);
          });
          if (folk === 1) {
            rails.hold = false;
            rails.way = -1;
            for (const s of b.infantry.of(0, 'people')) s.aboard = true;
            b.radio('Everybody is in. The train is moving. Stay beside it, and keep them off the locomotive.');
          }
        }
      },
      done: (b) => (choice === 'korrova' ? left(b, 'korrova') === 0 : choice === 'people' ? folk === 1 && rails.s <= LEAVE + 1 : near(b, HOME, 160)),
      missed: (b) => choice === 'people' && engine(b).dead,
      after(b) {
        if (choice === 'korrova') {
          b.settle('people', 'failed');
          b.radio('She has climbed out, with her hands up and her gloves on. She says the ships will keep coming, whoever signs for them. We take her with us. And above you, that light, that is Taper.');
        } else if (choice === 'people') {
          b.settle('people', engine(b).dead ? 'failed' : 'done');
          if (engine(b).dead) b.decided.candle = undefined;
          b.radio(engine(b).dead ? 'The locomotive is gone. They are running, most of them. Some of them will find the mine.' : 'They are in the tunnel, and the tunnel ends at our mine. Four hundred more reasons to have a ship that flies.');
        }
      },
    },
    { text: 'Get to the extraction point', marker: HOME, delay: 3, how: 'Go to the mark in the west.', say: 'That is enough for one night. The dropship waits by the tunnel. Come home.', done: (b) => near(b, HOME, 50) },
  ], {
    mend: 0.4,
    start(b) {
      b.guarded = true;
      b.alarmReach = 370;
      b.wordReach = b.past.masts === 'down' ? 170 : 240;
      b.addCrew();
      lights = new Searchlights(b.arena);
      for (const p of PADS) b.addSite(`pump:${p.id}`, `${p.name.toUpperCase()} POWER`, { x: p.pump.x, z: p.pump.z + 21 }, 8);
      b.addSite('clamps', 'CLAMPS', CLAMPS, 12, false);
      b.addSite('doors', 'DOORS', DOORS, 12, false);
      b.addObjective({ id: 'tallow', text: 'Do not let the ammunition leave', bonus: true });
      b.addObjective({ id: 'people', text: 'Find out what Taper carries, and bring it home', bonus: true });

      // The edge of the bowl
      patrol(b, 'scout', [{ x: -160, z: 640 }, { x: 240, z: 620 }, { x: 40, z: 700 }], 0.3, 'picket');
      b.addSquad(1, { x: 60, z: 530 }, { tag: 'picket' });
      // The rail yard, between everything
      patrol(b, 'tank', [{ x: -160, z: 130 }, { x: 240, z: 120 }, { x: 250, z: -90 }, { x: -150, z: -80 }], 0.26, 'yard');
      drive(mech(b, 'rys', { x: 0, z: 110 }, { armor: 0.9, skill: 0.4, sight: 240, tag: 'yard' }), [{ x: 10, z: 20 }, { x: -140, z: 10 }, { x: -60, z: -160 }, { x: 150, z: -150 }], 0.26);
      b.addSquad(1, { x: 80, z: 40 }, { tag: 'yard' });
      // Tallow: soldiers who carry crates, and a gun carrier
      for (const [x, z] of [[-40, 66]] as const) b.addSquad(1, { x: TALLOW.x + x, z: TALLOW.z + z }, { tag: 'tallow' });
      b.addVehicle(1, 'flak', { x: TALLOW.x + 66, z: TALLOW.z + 40 }, { tag: 'tallow', sight: 260 });
      post(mech(b, 'sakal', { x: TALLOW.x - 10, z: TALLOW.z + 92 }, { armor: 0.95, skill: 0.45, sight: 270, tag: 'tallow' }));
      patrol(b, 'tank', ring(TALLOW, 126), 0.25, 'tallow');
      b.addVehicle(1, 'warden', { x: TALLOW.x - 80, z: TALLOW.z - 60 }, { tag: 'tallow', sight: 220 });
      // Wick: her own company
      post(mech(b, 'kondor', { x: WICK.x - 50, z: WICK.z + 96 }, { armor: 0.95, skill: 0.5, sight: 280, tag: 'wick', name: 'Pad commander' }));
      patrol(b, 'tank', ring(WICK, 136), 0.25, 'wick');
      drive(mech(b, 'sakal', { x: WICK.x + 100, z: WICK.z + 90 }, { armor: 0.9, skill: 0.45, sight: 250, tag: 'wick' }), ring(WICK, 100).reverse(), 0.25);
      for (const [x, z] of [[40, 84], [-90, 20]] as const) b.addSquad(1, { x: WICK.x + x, z: WICK.z + z }, { tag: 'wick' });
      atop(b, 'turret', { x: WICK.x + 120, z: WICK.z - 10 }, { tag: 'wick', sight: 280 });
      // Taper: these guards look inwards.
      patrol(b, 'scout', ring(TAPER, 108), 0.25, 'taper');
      drive(mech(b, 'rys', { x: TAPER.x + 60, z: TAPER.z + 90 }, { armor: 0.9, skill: 0.45, sight: 240, tag: 'taper' }), ring(TAPER, 96).reverse(), 0.25);
      for (const [x, z] of [[-20, 78], [90, 30], [90, -40]] as const) b.addSquad(1, { x: TAPER.x + x, z: TAPER.z + z }, { tag: 'taper' });
      atop(b, 'turret', { x: TAPER.x + 126, z: TAPER.z + 10 }, { tag: 'taper', sight: 260 });
      // The power houses: a bunker, a cloaked mech, and a gun that shoots over the hills
      b.addVehicle(1, 'pillbox', { x: TALLOW.pump.x + 40, z: TALLOW.pump.z - 24 }, { tag: 'pump', sight: 250 });
      b.addMech(1, hunter(0.9), { x: WICK.pump.x + 40, z: WICK.pump.z + 40 }, { skill: 0.45, sight: 260, tag: 'pump', name: 'Hunter' });
      b.addVehicle(1, 'truck', { x: TAPER.pump.x + 30, z: TAPER.pump.z - 30 }, { tag: 'pump', sight: 260 });
      patrol(b, 'heli', [{ x: 260, z: 200 }, { x: 480, z: -420 }, { x: -240, z: -420 }, { x: -330, z: 160 }], 0.3, 'air', 230);
      b.fields.lay(b, { x: -268, z: 182, yaw: 0.79, long: 40, wide: 50 });
      b.fields.lay(b, { x: 312, z: 240, yaw: -0.79, long: 40, wide: 50 });
      b.panels.push({ console: b.arena.buildings.find((x) => x.tag === 'bay:yard')!, door: 'service', held: 0, known: true });
    },
    update(b, dt, stage) {
      labour(b, dt);
      lights.step(b, dt);
      count3(b, dt);
      haul(b, dt);
      if (b.alarms) once(b, 'alarm', 'They know. Look at the clocks, they are launching as fast as they can.');
      if (there(of('taper')) && (near(b, TAPER, 230) || stage >= 2)) reveal(b);
      if (stage >= 1 && of('tallow').state === 'waiting' && of('tallow').left < 45) once(b, 'soon', 'Tallow is venting. Less than a minute.');
      for (const u of [...b.hostiles('chase'), ...b.hostiles('korrova')]) if (u.ai && !u.target) u.ai.seen = { x: b.player.mech.x, z: b.player.mech.z };
      for (const s of b.infantry.of(0, 'people')) if (standing(s) === 0) s.route = [];
    },
  });
}

export const CANDLES: MissionDef = {
  id: 'candles', name: 'Three Candles', place: 'Verdigris, launch field', type: 'Raid', biome: 'verdigris', threat: 5, pay: 5_000_000,
  brief: 'Three ships stand on their pads and count down: Tallow with ammunition, Wick with Colonel Korrova, and Taper with something that is not on any list. An alarm makes the clocks run faster, a cut power line makes them crawl. You cannot stop them all, so decide which light you want to blow out.',
  goals: ['Reach the edge of the launch field', 'Destroy Tallow before it leaves', 'Lock Wick on the ground, or open Taper', 'See it through', 'Get to the extraction point', 'Bonus: do not let the ammunition leave', 'Bonus: bring home what Taper carries'],
  echo: (c) => (c.masts === 'listening' ? ['We read their loading lists: you know from the start what is in each ship.'] : c.masts === 'down' ? ['Without their transmitters, guards here can warn only those close by.'] : []),
  start: START, heading: 0.02, wingman: null, seed: 47, size: 2592, ease: 0.5, route: [CREST, TALLOW, WICK, TAPER, HOME],
  flats: PLACES, roads: ROADS, works: LAND, buildings: BUILDINGS,
  script: threeCandles,
};
