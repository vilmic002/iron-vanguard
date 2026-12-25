import type { Building, BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import type { VehicleId } from './chassis';
import type { MissionDef } from './missions';
import { rouse } from './sparring';
import { garrison, ramparts } from './fort';
import { at, atop, count, drive, hunter, labour, left, near, nearest, post, staged, variant, worked } from './stages';
import { Searchlights } from './sweep';
import { smoothstep, type Flat, type Road } from './terrain';
import type { Unit } from './unit';
import { distance2d, type Vec2 } from './vec';
import type { Works } from './works';

/** Dead Air: three great transmitters in an old crater, a long walk from the landing place. Silence the relays between the outposts, cut five very different power lines, copy the codes, and hold the crater against everybody who comes to take it back. */

const START = { x: 150, z: 890 };
const CRATER = { x: 0, z: -600, floor: 6, inner: 430, rim: 575, high: 50 };
const RIDGE = { x: -150, z: -45 };
const TOWER = { x: 0, z: -600 };
const CODES = { x: 26, z: -628 };
const HOME = { x: -760, z: -1230 };

type MastId = 'west' | 'east' | 'north';
const MASTS: Record<MastId, Vec2> = { west: { x: -84, z: -550 }, east: { x: 84, z: -550 }, north: { x: 0, z: -698 } };

/** Where the power comes from. No two are alike: in what guards them, in how far away they are, and in how their line can be cut. */
interface Line { id: string; name: string; feeder: Vec2; mast: MastId; /** Number of pylons on the way; none when the cable lies in the ground */ pylons: number; /** Seconds the engineers need */ work: number }
const LINES: readonly Line[] = [
  // Batteries in a hollow, between two bunkers; the nearest of all, and its pylons stand in the open
  { id: 'battery', name: 'Battery yard', feeder: { x: -560, z: 90 }, mast: 'west', pylons: 4, work: 10 },
  // A steam works among the vents, with nobody but people on foot, and somebody in a cloak; its cable is buried
  { id: 'steam', name: 'Steam works', feeder: { x: -820, z: -350 }, mast: 'west', pylons: 0, work: 8 },
  // Generators between fuel tanks: one shot does it, if one gets that far
  { id: 'fuel', name: 'Fuel plant', feeder: { x: 770, z: -40 }, mast: 'east', pylons: 0, work: 8 },
  // A switchyard behind walls, with a garrison; but its line leaves the walls
  { id: 'yard', name: 'Switchyard', feeder: { x: 890, z: -650 }, mast: 'east', pylons: 5, work: 12 },
  // The reactor far behind the crater, with a heavy mech; a gunship flies along its line
  { id: 'reactor', name: 'Reactor', feeder: { x: 170, z: -1480 }, mast: 'north', pylons: 5, work: 14 },
];
const YARD = LINES[3]!.feeder;
const REACTOR = LINES[4]!.feeder;
const lineOf = (id: string) => LINES.find((l) => l.id === id)!;
/** The pylons, from the station to the mast; the last one stands well before it */
const way = (l: Line): Vec2[] => {
  const m = MASTS[l.mast];
  return Array.from({ length: l.pylons }, (_, i) => (i + 1) / (l.pylons + 0.75)).map((k) => ({ x: Math.round(l.feeder.x + (m.x - l.feeder.x) * k), z: Math.round(l.feeder.z + (m.z - l.feeder.z) * k) }));
};
const gapTo = (p: Vec2) => Math.atan2(p.x - CRATER.x, p.z - CRATER.z);

/** The outposts talk to each other over three relays on the way in. While one of them still works, an alarm anywhere is an alarm everywhere. */
interface Relay extends Vec2 { id: string; name: string; work: number }
/** From how far away the outposts come to an alarm, by the number of relays that are silent */
const HEARD = [440, 400, 340, 260];
/** How far a guard who has noticed something can warn others by radio; without relays only those who stand beside it hear that */
const WORD = [380, 320, 260, 80];
const RELAYS: readonly Relay[] = [
  { id: 'town', name: 'Town relay', x: 262, z: 505, work: 7 },
  { id: 'crest', name: 'Crest relay', x: -214, z: 322, work: 9 },
  { id: 'field', name: 'Field relay', x: 372, z: 150, work: 7 },
];

const SOUTH = Math.atan2(60, 560);
/** Height of the tops of the masts */
const TOP = CRATER.floor + 66;

/** The way in from the south: down from the landing place into a basin, over a crest, across an open field, and up to the ridge */
const BASIN = { x: 90, z: 610 };
const CREST = { x: -40, z: 330 };
/** How far the land is raised there: from the high places the masts can be seen, each time larger, and in between only their beams. */
const swell = (x: number, z: number) => {
  const wave = (middle: number, wide: number) => Math.exp(-(((z - middle - Math.sin(x / 190) * 26) / wide) ** 2));
  return 34 * wave(930, 120) + (33 + 7 * Math.sin(x / 130 + 1)) * wave(330, 88);
};

const PLACES = {
  start: { ...START, radius: 55, level: 12 }, basin: { ...BASIN, radius: 46, level: 9 }, crest: { ...CREST, radius: 26, level: 12 }, field: { x: 70, z: 130, radius: 44, level: 12 },
  ridge: { ...RIDGE, radius: 34, level: 47 }, crater: { x: CRATER.x, z: CRATER.z, radius: 330, level: CRATER.floor }, home: { ...HOME, radius: 60, level: 14 },
  battery: { ...LINES[0]!.feeder, radius: 78, level: 7 }, steam: { ...LINES[1]!.feeder, radius: 74, level: 16 }, fuel: { ...LINES[2]!.feeder, radius: 84, level: 11 }, yard: { ...YARD, radius: 118, level: 15 }, reactor: { ...REACTOR, radius: 96, level: 18 },
  town: { ...RELAYS[0]!, radius: 30, level: 10 }, post: { ...RELAYS[1]!, radius: 34, level: 13 }, pan: { ...RELAYS[2]!, radius: 60, level: 9 },
} satisfies Record<string, Flat>;
type Place = keyof typeof PLACES;
const FLATS: Flat[] = Object.values(PLACES).map(({ x, z, radius, level }) => ({ x, z, radius, level }));
const road = (a: Place, b: Place): Road => [Object.keys(PLACES).indexOf(a), Object.keys(PLACES).indexOf(b)];
const ROADS: Road[] = [
  road('start', 'basin'), road('basin', 'crest'), road('crest', 'field'), road('field', 'crater'), road('basin', 'town'), road('field', 'pan'), road('pan', 'fuel'), road('fuel', 'yard'),
  road('crater', 'yard'), road('crater', 'reactor'), road('crater', 'steam'), road('field', 'battery'), road('battery', 'steam'), road('steam', 'home'),
];

/** Sulphur and steam: small mounds along the ways, so that the land breathes */
const VENTS = ([
  [30, 700, 24], [230, 640, 28], [-60, 540, 20], [-250, 620, 34], [170, 400, 18], [-170, 170, 26], [150, 210, 22], [420, 700, 30], [-480, 420, 28], [560, 330, 26],
  // The steam works stands in the middle of them.
  [-900, -290, 30], [-880, -430, 26], [-760, -440, 22], [-740, -270, 28], [-950, -370, 34], [-690, -360, 20],
  [-280, -420, 20], [300, -760, 22], [-250, -840, 22], [1010, -330, 30], [560, -1180, 30], [-420, -1300, 26], [470, -1420, 24], [-1080, -820, 34], [1180, -980, 34],
] as const).map(([x, z, radius]) => ({ x, z, radius }));

const LAND: Works = {
  vents: VENTS,
  rooms: [],
  mouth: 0,
  shape(x, z, h) {
    const [dx, dz] = [x - CRATER.x, z - CRATER.z];
    const d = Math.hypot(dx, dz);
    for (const v of VENTS) {
      const r = Math.hypot(x - v.x, z - v.z) / v.radius;
      if (r < 1) h += (1 - r * r) * v.radius * 0.17;
    }
    // Along the way in there is nothing that hides the masts but the two rises.
    const along = (1 - smoothstep(170, 430, Math.abs(x - 40))) * smoothstep(-20, 90, z) * smoothstep(52, 120, Math.hypot(x - RIDGE.x, z - RIDGE.z));
    h += (11 + (h - 11) * 0.3 - h) * along * (1 - smoothstep(1480, 1600, z)) + swell(x, z) * (1 - smoothstep(520, 900, Math.abs(x)));
    if (d > 880) return h;
    // Inside it is flat, and outside its slope runs out into the hills.
    const floor = CRATER.floor + smoothstep(120, CRATER.inner, d) * 1.5;
    const inside = 1 - smoothstep(CRATER.inner - 30, CRATER.inner + 60, d);
    let y = h + (floor - h) * inside;
    // The rim is no circle: it swells and sinks, and roads are cut through it.
    const a = Math.atan2(dx, dz);
    const high = CRATER.high * (0.86 + 0.16 * Math.sin(a * 3 + 1.2) + 0.08 * Math.sin(a * 7));
    const crest = Math.exp(-(((d - CRATER.rim) / 86) ** 2)) * high;
    const cut = [SOUTH, ...[lineOf('steam'), lineOf('yard'), lineOf('reactor')].map((l) => gapTo(l.feeder))].reduce((k, g) => {
      const off = Math.cos(a - g) > 0 ? Math.abs(Math.sin(a - g)) * d : 999;
      return Math.min(k, smoothstep(22, 105, off));
    }, 1);
    y = y * (1 - cut * smoothstep(0, 1, crest / 30) * 0.6) + crest * cut;
    return y;
  },
};

const mast = (id: MastId): BuildingSpec[] => {
  const p = MASTS[id];
  // The cable of the line that comes over pylons ends at its transmitter.
  const line = LINES.find((l) => l.mast === id && l.pylons)!;
  return [at('dais', p.x, p.z, { team: 1, tag: `base:${id}` }), at('transmitter', p.x, p.z, { team: 1, tag: `line:${line.id}`, top: TOP, tall: 1 }), at('wheel', p.x, p.z, { team: 1, tag: `mast:${id}`, top: TOP + 12 })];
};
const line = (l: Line): BuildingSpec[] => {
  const pylons = way(l);
  const tag = `${l.pylons ? 'line' : 'buried'}:${l.id}`;
  return [at('feeder', l.feeder.x, l.feeder.z, { team: 1, tag, ...(l.id === 'fuel' && { hp: 90 }) }), ...pylons.map((p, i) => {
    const q = pylons[i + 1] ?? MASTS[l.mast];
    return at('pylon', p.x, p.z, { team: 1, tag, yaw: Math.atan2(p.x - q.x, p.z - q.z) });
  })];
};
/** What stands around a place, given from its middle */
const around = (p: Vec2, list: readonly (readonly [Parameters<typeof at>[0], number, number, Parameters<typeof at>[3]?])[]) => list.map(([kind, x, z, o]) => at(kind, p.x + x, p.z + z, o));
const wall = (x: number, z: number, turned = false) => at('rampart', x, z, { wide: 0.62, deep: 0.7, tall: 0.42, turned });

const BUILDINGS: BuildingSpec[] = [
  // Cables hang from each building of a line to the next, so their order matters.
  ...(['battery', 'yard', 'reactor'] as const).flatMap((id) => [...line(lineOf(id)), ...mast(lineOf(id).mast)]), ...line(lineOf('steam')), ...line(lineOf('fuel')),
  // Between the masts
  at('spire', TOWER.x, TOWER.z, { team: 1, tag: 'tower', hp: 900 }), at('dais', 0, -532, { wide: 0.62, deep: 0.36, tall: 0.6 }), at('dais', -58, -640, { wide: 0.3, tall: 0.5 }), at('dais', 58, -640, { wide: 0.3, tall: 0.5 }),
  // The rest stands near the rim, so that there is room to fight between them and the masts.
  at('dome', 250, -800, { team: 1 }), at('dome', 306, -752, { team: 1, wide: 0.6, tall: 0.6 }), at('cooler', -262, -770, { team: 1 }), at('cooler', -292, -748, { team: 1 }), at('cooler', -284, -792, { team: 1, tall: 0.85 }),
  at('shelter', -300, -560, { team: 1, turned: true }), at('shelter', 310, -520, { team: 1, turned: true }), at('shelter', -90, -930, { team: 1 }),
  ...([[-60, -300], [120, -290], [-330, -650], [352, -640], [110, -950], [-230, -880]] as const).map(([x, z]) => at('watch', x, z, { team: 1 })),
  at('sweeper', -110, -330, { team: 1, tag: 'light:west', yaw: Math.PI * 0.86 }), at('sweeper', 200, -350, { team: 1, tag: 'light:east', yaw: -Math.PI * 0.8 }), at('sweeper', 60, -900, { team: 1, tag: 'light:north', yaw: 0.2 }), at('sweeper', -330, -500, { team: 1, tag: 'light:west', yaw: Math.PI * 0.5 }), at('sweeper', 340, -700, { team: 1, tag: 'light:east', yaw: -Math.PI * 0.5 }),
  at('fuel', 262, -610, { team: 1 }), at('fuel', 278, -622, { team: 1 }), at('barracks', 210, -400, { team: 1, turned: true }), at('barracks', -240, -400, { team: 1, turned: true }), at('comms', 190, -890, { team: 1, tall: 0.6 }), at('bay', -58, -596, { tag: 'bay:tower' }),
  // Low walls to fight from; a mech looks over them, a tank does not.
  wall(-30, -390), wall(70, -400), wall(-190, -500, true), wall(196, -560, true), wall(-180, -700, true), wall(170, -716, true), wall(-60, -812), wall(50, -820), wall(-250, -620, true), wall(262, -690, true),
  at('crates', -120, -430), at('crates', 128, -452, { turned: true }), at('crates', -210, -590), at('crates', 150, -800, { turned: true }), at('crates', -130, -780), at('crates', 220, -480),
  // Battery yard: racks in a hollow, a bunker on each side
  ...around(lineOf('battery').feeder, [['crates', -30, 8], ['crates', -30, 26, { turned: true }], ['crates', 30, 12, { turned: true }], ['shed', 34, -20], ['rampart', 0, -46, { wide: 1.1, tall: 0.5 }]]),
  // Steam works: pipes, towers that steam, and huts for the crew
  ...around(lineOf('steam').feeder, [['cooler', 40, -14, { team: 1 }], ['cooler', 46, 22, { team: 1, tall: 0.8, wide: 0.8 }], ['cooler', -42, -26, { team: 1, tall: 1.15 }], ['barracks', -34, 40, { team: 1 }], ['watch', 18, 62, { team: 1 }], ['bay', -34, 28, { tag: 'bay:steam' }]]),
  // Fuel plant: six tanks around the generators
  ...around(lineOf('fuel').feeder, [['fuel', 25, 0, { team: 1 }], ['fuel', 25, 17, { team: 1 }], ['fuel', -25, -8, { team: 1 }], ['fuel', -25, 10, { team: 1 }], ['fuel', 6, -36, { team: 1 }], ['fuel', 42, -14, { team: 1 }], ['shelter', -58, -46, { team: 1 }], ['watch', 60, 44, { team: 1 }], ['crates', -46, 40]]),
  // Switchyard: walls with two gaps where gates once were
  ...ramparts({ ...YARD, tag: 'yard', half: 66, gates: ['west', 'south'] }).filter((x) => x.kind !== 'gate'), ...around(YARD, [['cooler', 34, -34, { team: 1, tall: 0.7, wide: 0.8 }], ['barracks', -34, -36, { team: 1 }], ['crates', 34, 30], ['comms', 40, 6, { team: 1, tall: 0.5 }]]),
  // Reactor: a dome that can be seen from far away
  ...around(REACTOR, [['dome', 62, -34, { team: 1, wide: 1.3, tall: 1.5 }], ['cooler', -48, -40, { team: 1, tall: 1.5, wide: 1.3 }], ['cooler', -80, -10, { team: 1, tall: 1.4, wide: 1.2 }], ['shelter', -50, 44, { team: 1, turned: true }], ['watch', 44, 48, { team: 1 }], ['rampart', 0, 66, { wide: 0.8, tall: 0.5 }]]),
  // The three relays
  ...RELAYS.map((n) => at('comms', n.x, n.z, { team: 1, tag: `net:${n.id}`, tall: 0.85 })),
  // A settlement that nobody has come back to, and a listening post on the crest
  at('dome', 190, 520, { wide: 0.55, tall: 0.55 }), at('ruin', 128, 500, { wide: 0.6, tall: 0.45 }), at('ruin', 232, 566, { wide: 0.5, tall: 0.3, turned: true }), at('ruin', 300, 540, { wide: 0.5, tall: 0.4 }), at('spire', 30, 500, { wide: 0.6, deep: 0.6, tall: 0.42 }), at('cooler', 150, 560, { tall: 0.6 }), at('crates', 84, 540), at('shed', -20, 590), at('ruin', -130, 470, { wide: 0.4, tall: 0.5 }),
  at('barracks', -250, 296, { team: 1 }), at('watch', -172, 300, { team: 1 }), at('watch', -262, 344, { team: 1 }), at('crates', -196, 284), at('rampart', -206, 366, { wide: 0.7, tall: 0.5 }),
  // Old wrecks and huts on the way
  at('ruin', -30, 220, { wide: 0.5, tall: 0.4 }), at('crates', 30, 90), at('ruin', 560, 110, { wide: 0.6, tall: 0.35, turned: true }), at('ruin', -520, 330, { wide: 0.5, tall: 0.4 }), at('dome', 700, 300, { wide: 0.5, tall: 0.5 }), at('ruin', 640, -1130, { wide: 0.6, tall: 0.5 }), at('ruin', -520, -1040, { wide: 0.5, tall: 0.4 }),
  at('shed', HOME.x - 40, HOME.z), at('crates', HOME.x + 28, HOME.z - 30),
];

/** Those who come to take the crater back: from where, and who. The gaps in the rim lead them in. */
const SIDES = { south: { x: 74, z: 70 }, east: { x: 660, z: -620 }, west: { x: -640, z: -400 }, north: { x: 140, z: -1260 } };
type Comer = VehicleId | 'lynx' | 'jackal' | 'commander';
const WAVES: readonly { say: string; from: readonly (readonly [keyof typeof SIDES, readonly Comer[]])[] }[] = [
  { say: 'Movement in the south and in the east. Use the walls between the masts.', from: [['south', ['tank', 'lynx', 'tank', 'scout']], ['east', ['warden', 'tank', 'scout']]] },
  { say: 'Second group, from the west and from the north. There is a Jackal with them, and somebody has brought infantry.', from: [['west', ['jackal', 'tank', 'truck']], ['north', ['apc', 'lynx', 'apc', 'heli']]] },
  { say: 'That is their watch commander, in a Condor. This is all they have left on this side of the moon.', from: [['south', ['commander', 'mender', 'jackal']], ['east', ['lynx', 'truck', 'heli']], ['west', ['tank', 'heli']]] },
];

function deadAir(): MissionScript {
  /** What the radio has to say on the way in */
  const steps: { at: Vec2; r: number; say: string }[] = [
    { at: BASIN, r: 70, say: 'Nobody has lived down here since the war. You cannot see the transmitters now, but watch the sky: every beam is a message.' },
    { at: CREST, r: 60, say: 'There they are again, and closer. Everything between here and that ridge is open ground, and they patrol it.' },
  ];
  /** Relays that are silent, lines without power, and whether the reactor below the tower has taken over */
  const mute = new Set<string>();
  const cut = new Set<string>();
  let reactor = 0;
  let sent = 0;
  let warned = false;
  /** Attacks that have come, and when the next one may */
  let wave = 0;
  let next = 0;
  let lights: Searchlights;
  const asleep: { unit: Unit; mast: MastId }[] = [];

  const power = (list: Building[], on: boolean) => {
    for (const x of list) x.idle = !on;
  };
  const machine = (b: Battle, id: MastId) => b.arena.buildings.filter((x) => !x.dead && (x.tag === `mast:${id}` || x.tag === `light:${id}` || x.tag === `base:${id}` || (x.kind === 'transmitter' && distance2d(x, MASTS[id]) < 5)));
  const broken = (b: Battle, l: Line) => b.site(l.id).done || b.arena.buildings.some((x) => x.dead && (x.tag === `line:${l.id}` || x.tag === `buried:${l.id}`));
  const felled = (b: Battle) => b.arena.buildings.filter((x) => x.kind === 'transmitter' && x.dead).length;
  const patrol = (b: Battle, kind: VehicleId, route: Vec2[], pace: number, tag: string, sight = 230) => drive(b.addVehicle(1, kind, route[0]!, { tag, sight }), route, pace);
  const mech = (b: Battle, who: 'rys' | 'sakal' | 'kondor', p: Vec2, o: { armor: number; skill: number; sight: number; tag: string; name?: string }) => b.addMech(1, variant(who, who === 'sakal' ? { la1: 'laserM' } : {}, o.armor), p, o);
  const closest = <T extends Vec2>(b: Battle, list: readonly T[]) => [...list].sort((p, q) => distance2d(p, b.player.mech) - distance2d(q, b.player.mech))[0] ?? null;
  const send = (u: Unit, to: Vec2, time: number) => Object.assign(u.ai!, { seen: { x: to.x, z: to.z }, search: Math.max(u.ai!.search, time) });

  /** A panel at which the mech is repaired, once */
  const bay = (b: Battle, id: string, say: string) => {
    const console = b.arena.buildings.find((x) => x.tag === `bay:${id}` && !x.dead);
    if (!console) return;
    b.panels.push({ console, door: 'service', held: 0, known: true });
    b.radio(say);
  };
  /** The relays fall silent, one after the other. */
  const listen = (b: Battle) => {
    for (const n of RELAYS) {
      if (mute.has(n.id)) continue;
      const mastDown = b.arena.buildings.some((x) => x.tag === `net:${n.id}` && x.dead);
      if (!mastDown && !b.site(n.id).done) continue;
      mute.add(n.id);
      b.site(n.id).open = false;
      power(b.arena.buildings.filter((x) => x.tag === `net:${n.id}`), false);
      b.report({ type: 'notice', text: b.alarms ? `${n.name.toUpperCase()} SILENT` : `${n.name.toUpperCase()} SILENT: NOBODY HEARD` });
      b.alarmReach = HEARD[mute.size]!;
      b.wordReach = WORD[mute.size]!;
      if (mute.size === RELAYS.length || !mastDown) continue;
      // A mast that falls is missed, unlike one that the engineers have quietly switched off.
      const look = b.hostiles('picket').filter((u) => u.ai && !u.target).sort((p, q) => distance2d(p.mech, n) - distance2d(q.mech, n)).slice(0, 2);
      for (const u of look) send(u, n, 70);
      if (look.length && mute.size === 1) b.radio('They have noticed that a relay is gone, and somebody is on the way to look. Do not stand there when they arrive, or wait for them.');
    }
  };
  const watch = (b: Battle) => {
    for (const l of LINES) {
      if (cut.has(l.id) || !broken(b, l)) continue;
      cut.add(l.id);
      b.site(l.id).open = false;
      power(b.arena.buildings.filter((x) => x.tag === `line:${l.id}` && x.kind !== 'transmitter'), false);
      if (l.id === 'steam') bay(b, 'steam', 'There is a repair bay in the steam works. It still has pressure, so use it.');
      b.report({ type: 'notice', text: `${l.name.toUpperCase()} CUT OFF` });
      if (LINES.some((o) => o.mast === l.mast && !cut.has(o.id))) {
        if (!warned) b.radio('Good. But that transmitter has a second line, and it runs on with half its power.');
        warned = true;
        continue;
      }
      power(machine(b, l.mast), false);
      for (const s of asleep) if (s.mast === l.mast && s.unit.deadFor === null) rouse(s.unit, false);
      const dark = (Object.keys(MASTS) as MastId[]).filter((id) => LINES.every((o) => o.mast !== id || cut.has(o.id))).length;
      if (dark === 1) b.radio('Look at the crater. The wheel is running down, and its lights and guns are going to sleep with it.');
      if (dark === 2) b.radio('Two of three are silent. They think it is the weather.');
    }
  };
  /** The next attack on the crater */
  const attack = (b: Battle) => {
    const w = WAVES[wave++]!;
    next = b.time + 160;
    b.report({ type: 'notice', text: `ATTACK ${wave}/${WAVES.length}` });
    b.radio(w.say);
    for (const [side, list] of w.from) list.forEach((kind, i) => {
      const p = { x: SIDES[side].x + ((i % 2) - 0.5) * 22, z: SIDES[side].z + Math.floor(i / 2) * 20 };
      const o = { sight: 2000, tag: 'relief' };
      if (kind === 'lynx') mech(b, 'rys', p, { ...o, armor: 0.9, skill: 0.45 });
      else if (kind === 'jackal') mech(b, 'sakal', p, { ...o, armor: 1, skill: 0.5 });
      else if (kind === 'commander') mech(b, 'kondor', p, { ...o, armor: 1, skill: 0.55, name: 'Watch commander' });
      else b.addVehicle(1, kind, p, o);
    });
  };
  /** While the relays work, an alarm brings somebody who hunts. */
  const hunt = (b: Battle) => {
    const from = { x: 66, z: -60 };
    const list: Unit[] = sent === 1 ? [b.addVehicle(1, 'heli', from, { sight: 420 }), b.addVehicle(1, 'scout', from, { sight: 400 })]
      : sent === 2 ? [mech(b, 'rys', from, { armor: 0.9, skill: 0.45, sight: 420, tag: 'hunt' }), b.addVehicle(1, 'scout', { x: 90, z: -60 }, { sight: 400 })]
        : [mech(b, 'sakal', from, { armor: 0.9, skill: 0.45, sight: 420, tag: 'hunt' }), b.addVehicle(1, 'heli', { x: 90, z: -60 }, { sight: 420 })];
    for (const u of list) send(u, b.player.mech, 120);
    b.report({ type: 'notice', text: `ALARM: HUNTING PARTY ${sent}/3` });
    b.radio(sent === 1 ? 'Now every outpost knows about you. The relays carry each alarm to all of them, and a hunting party is on its way.' : 'Another alarm, and another hunting party. As long as a relay works, this will not stop.');
  };

  return staged([
    {
      text: 'Silence the three relays between the outposts', how: 'Quiet: send the engineers (D-pad left) to the foot of a mast. Loud: shoot it down. Until all three are silent, an alarm brings a hunting party.',
      say: 'You are down, and nobody has noticed. Those lights in the north are the transmitters. Between them and you are outposts that talk to each other over three relays. While one relay works, an alarm anywhere is an alarm everywhere. Silence them first. The engineers do it quietly, a rocket does it quickly.',
      marker: (b) => closest(b, RELAYS.filter((n) => !mute.has(n.id)).map((n) => ({ x: n.x, z: n.z + 13 }))),
      label: (b) => closest(b, RELAYS.filter((n) => !mute.has(n.id)))?.name ?? '',
      progress: () => `${mute.size}/${RELAYS.length}`,
      update(b) {
        const k = steps.findIndex((s) => near(b, s.at, s.r));
        if (k >= 0) b.radio(steps.splice(0, k + 1).at(-1)!.say);
      },
      done: () => mute.size === RELAYS.length,
      after(b) {
        b.settle('unheard', sent === 0 ? 'done' : 'failed');
      },
    },
    {
      text: 'Reach the ridge above the transmitters', how: 'Go to the mark. You can also start with a station right away.', say: 'The outposts are deaf. From now on each of them is alone, and what happens at one stays there. Go up to the ridge and have a look.', marker: RIDGE, label: 'Ridge', checkpoint: true,
      done: (b) => near(b, RIDGE, 48) || cut.size > 0,
    },
    {
      text: 'Cut the power of all five stations', delay: 1, how: 'Destroy the feeder or a pylon of its line, or let the engineers switch it off. A transmitter falls silent when all its stations are cut.',
      say: 'There they are. Five stations feed them, and no two are alike. Batteries between bunkers in the south west. A steam works that looks almost empty, and I do not like that. A fuel plant that one shot sets on fire. A switchyard behind walls. And the reactor in the north, with something heavy in front of it. Where a line hangs on pylons, one pylon is enough.',
      marker: (b) => closest(b, LINES.filter((l) => !cut.has(l.id)).map((l) => l.feeder)),
      label: (b) => closest(b, LINES.filter((l) => !cut.has(l.id)).map((l) => ({ ...l.feeder, name: l.name })))?.name ?? '',
      progress: () => `${cut.size}/${LINES.length}`,
      done: () => cut.size === LINES.length,
    },
    {
      text: 'Copy the codes in the control tower', how: 'Stay at the CODES mark until the bar is full. The engineers are faster.', say: 'All quiet, all dark. The control tower stands between the masts. Bring the engineers to its foot, they need a moment with the codes.', marker: CODES, label: 'Control tower', progress: worked('codes'), delay: 3,
      begin: (b) => void (b.site('codes').open = true),
      done: (b) => b.site('codes').done,
      missed: (b) => b.arena.buildings.some((x) => x.tag === 'tower' && x.dead),
      after(b) {
        reactor = b.time + 7;
        if (!b.site('codes').done) return b.radio('The tower is gone, and the codes with it. Then at least nobody else will use them.');
        // Whoever has the codes also has the guns that sleep on the roofs.
        const guns = asleep.filter((s) => s.unit.deadFor === null);
        for (const { unit } of guns) unit.team = 0;
        if (guns.length) b.radio('We have the codes, and the codes open their guns too. The turrets on the roofs are ours now.');
        bay(b, 'tower', 'Their repair bay west of the tower obeys us as well. Use it now, you will need it.');
      },
    },
    {
      text: 'Hold the crater, or bring down all three transmitters', delay: 9, checkpoint: true, how: 'Three attacks. The turrets on the roofs fight for you.', marker: (b) => nearest('relief', TOWER)(b),
      say: 'A reactor under the tower has started by itself, and the masts are calling for help. Everybody who hears them is coming to you. Beat them off and we keep an ear in their network, or bring down all three masts and the calling stops.',
      progress: (b) => (felled(b) ? `${felled(b)}/3 down` : wave ? `attack ${wave}/${WAVES.length}, ${count('relief')(b)}` : ''),
      begin(b) {
        next = b.time + 14;
        b.addObjective({ id: 'ear', text: 'Beat off every attack and leave the masts standing', bonus: true });
      },
      update(b) {
        if (felled(b) && b.objective('ear').state === 'active') {
          b.settle('ear', 'failed');
          if (felled(b) < 3) b.radio('So that is your answer. Then finish it: one mast is enough for them to call.');
        }
        if (wave < WAVES.length && felled(b) < 3 && (b.time > next || (wave > 0 && left(b, 'relief') <= 2 && b.time > next - 135))) attack(b);
      },
      done: (b) => felled(b) === 3 || (wave === WAVES.length && felled(b) === 0 && left(b, 'relief') === 0),
      after(b) {
        b.decided.masts = felled(b) === 3 ? 'down' : 'listening';
        if (felled(b) === 3) return b.radio('Silence on every channel. Nobody else will come. Get out of there before those who are here regroup.');
        b.settle('ear', 'done');
        b.radio('That was everything they had. They are still talking, and from now on we are listening.');
      },
    },
    { text: 'Get to the extraction point', marker: HOME, label: 'Extraction', delay: 3, how: 'Leave through the western gap and go to the mark.', say: 'The dropship is waiting in the north west. Good work, now come home.', done: (b) => near(b, HOME, 45) },
  ], {
    mend: 0.3,
    start(b) {
      b.guarded = true;
      b.alarmReach = HEARD[0]!;
      b.wordReach = WORD[0]!;
      b.addCrew();
      lights = new Searchlights(b.arena);
      for (const n of RELAYS) b.addSite(n.id, n.name.toUpperCase(), { x: n.x, z: n.z + 13 }, n.work);
      for (const l of LINES) b.addSite(l.id, l.name.toUpperCase(), { x: l.feeder.x, z: l.feeder.z + 21 }, l.work);
      b.addSite('codes', 'CODES', CODES, 16, false);
      b.addObjective({ id: 'unheard', text: 'Silence the relays before anybody raises the alarm', bonus: true });
      const ring = (p: Vec2, r: number) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: p.x + i! * r, z: p.z + j! * r }));

      // The relays: people in the ruins, a post on high ground, and tanks on a plain without any cover
      patrol(b, 'scout', [{ x: 60, z: 470 }, { x: 250, z: 460 }, { x: 330, z: 580 }, { x: 110, z: 590 }], 0.26, 'picket', 200);
      for (const [x, z] of [[246, 530], [140, 520]] as const) b.addSquad(1, { x, z }, { tag: 'picket' });
      atop(b, 'turret', { x: -250, z: 296 }, { tag: 'post', sight: 260 });
      drive(mech(b, 'rys', { x: -190, z: 330 }, { armor: 0.8, skill: 0.4, sight: 230, tag: 'picket' }), [{ x: -190, z: 270 }, { x: -60, z: 296 }, { x: -120, z: 390 }, { x: -290, z: 380 }], 0.3);
      b.addSquad(1, { x: -196, z: 306 }, { tag: 'post' });
      const pan = ring(RELAYS[2]!, 62);
      patrol(b, 'tank', pan, 0.25, 'picket', 250);
      patrol(b, 'tank', [...pan.slice(2), ...pan.slice(0, 2)], 0.25, 'picket', 250);
      b.addVehicle(1, 'truck', { x: 396, z: 128 }, { tag: 'picket', sight: 280 });
      patrol(b, 'scout', [{ x: -420, z: 60 }, { x: -60, z: 120 }, { x: 160, z: 60 }], 0.3, 'picket');

      // Batteries: two bunkers that look at each other, and a gun carrier behind them
      const [battery, steam, fuel] = [lineOf('battery').feeder, lineOf('steam').feeder, lineOf('fuel').feeder];
      for (const [x, z] of [[-62, 34], [62, 30]] as const) b.addVehicle(1, 'pillbox', { x: battery.x + x, z: battery.z + z }, { tag: 'battery', sight: 260 });
      b.addVehicle(1, 'truck', { x: battery.x - 6, z: battery.z - 28 }, { tag: 'battery', sight: 240 });
      b.addSquad(1, { x: battery.x + 22, z: battery.z + 34 }, { tag: 'battery' });
      // Steam: nobody but people on foot, in rounds between the vents
      for (const [i, r] of [44, 70, 96].entries()) b.addSquad(1, { x: steam.x + r, z: steam.z }, { tag: 'steam', route: [...ring(steam, r), ...ring(steam, r), ...ring(steam, r)].slice(i) });
      b.addVehicle(1, 'scout', { x: steam.x - 40, z: steam.z + 62 }, { tag: 'steam', sight: 200 });
      drive(b.addMech(1, hunter(0.9), { x: steam.x + 60, z: steam.z - 80 }, { skill: 0.45, sight: 300, tag: 'steam', name: 'Hunter' }), ring(steam, 120), 0.3);
      // Mines on the short ways: across the field to the batteries, and before the southern gap of the switchyard
      b.fields.lay(b, { x: -400, z: 5, yaw: 1.55, long: 40, wide: 50 });
      b.fields.lay(b, { x: 540, z: -12, yaw: 1.57, long: 40, wide: 50 });
      // Fuel: a Jackal walks around the tanks, and does not shoot carefully
      drive(mech(b, 'sakal', { x: fuel.x + 80, z: fuel.z }, { armor: 0.9, skill: 0.45, sight: 260, tag: 'fuel' }), ring(fuel, 78), 0.28);
      b.addVehicle(1, 'flak', { x: fuel.x - 58, z: fuel.z + 10 }, { tag: 'fuel', sight: 260 });
      b.addSquad(1, { x: fuel.x + 10, z: fuel.z + 34 }, { tag: 'fuel' });
      // Switchyard: a real garrison
      garrison(b, { ...YARD, tag: 'yard', half: 66, gates: ['west', 'south'] }, { inside: ['tank', 'warden'], outside: ['tank', 'scout'], towers: 3, squads: 2, sight: 240 });
      // Reactor: a heavy mech with a repair carrier, and a gunship along the line
      post(mech(b, 'kondor', { x: REACTOR.x + 6, z: REACTOR.z + 90 }, { armor: 0.9, skill: 0.45, sight: 270, tag: 'reactor' }));
      b.addVehicle(1, 'mender', { x: REACTOR.x + 24, z: REACTOR.z + 40 }, { tag: 'reactor', sight: 200 });
      atop(b, 'turret', { x: REACTOR.x - 50, z: REACTOR.z + 44 }, { tag: 'reactor', sight: 280 });
      patrol(b, 'heli', [{ x: REACTOR.x, z: REACTOR.z + 60 }, { x: 110, z: -1080 }], 0.3, 'reactor', 250);

      // Inside: two rounds, guns that live on the power of the masts, and two mechs under the tower
      const round = (r: number, n: number, from: number, way = 1): Vec2[] => Array.from({ length: n }, (_, i) => from + (way * i * Math.PI * 2) / n).map((a) => ({ x: CRATER.x + Math.sin(a) * r, z: CRATER.z + Math.cos(a) * r }));
      patrol(b, 'tank', round(345, 9, 0.4), 0.25, 'crater');
      patrol(b, 'scout', round(385, 9, 3.4, -1), 0.3, 'crater');
      drive(mech(b, 'rys', { x: 0, z: -430 }, { armor: 0.85, skill: 0.4, sight: 250, tag: 'crater' }), round(205, 7, 0), 0.24);
      post(mech(b, 'sakal', { x: 40, z: -480 }, { armor: 0.9, skill: 0.45, sight: 250, tag: 'crater' }));
      for (const [m, p] of [['west', { x: -300, z: -560 }], ['east', { x: 310, z: -520 }], ['north', { x: -90, z: -930 }]] as const) asleep.push({ mast: m, unit: atop(b, 'turret', p, { tag: 'crater', sight: 280 }) });
      for (const [x, z] of [[-30, -400], [150, -640], [-60, -830]] as const) b.addSquad(1, { x, z }, { tag: 'crater' });
    },
    resume(b, c) {
      // What was done stays done; those who came after an alarm are gone, and nobody is on his way to look.
      sent = c.alarms;
      warned = true;
      steps.length = 0;
      listen(b);
      watch(b);
      for (const u of b.hostiles('picket')) if (u.ai) Object.assign(u.ai, { seen: null, search: 0 });
    },
    update(b, dt) {
      labour(b, dt);
      lights.step(b, dt);
      listen(b);
      watch(b);
      if (reactor && b.time > reactor) {
        reactor = 0;
        for (const id of Object.keys(MASTS) as MastId[]) power(machine(b, id), true);
        // The guns wake up too, for whoever has the codes.
        for (const { unit } of asleep) if (unit.deadFor === null) rouse(unit, true);
      }
      if (b.alarms > sent && mute.size < RELAYS.length) {
        sent++;
        if (sent <= 3) hunt(b);
      }
      for (const u of left(b, 'relief') ? b.hostiles('relief') : []) if (u.ai && !u.target) u.ai.seen = { x: b.player.mech.x, z: b.player.mech.z };
    },
  });
}

export const DEADAIR: MissionDef = {
  id: 'deadair', name: 'Dead Air', place: 'Verdigris, transmitter field', type: 'Infiltration', biome: 'verdigris', threat: 4, pay: 4_200_000,
  brief: 'Three transmitters in an old crater call every ship of the Directorate. Outposts guard the land around them, and relays carry each alarm from one to all. Silence the relays, cut five power stations, copy the codes in the control tower. Six engineers ride on your mech and do all of that without a sound, which takes longer. Shooting is quicker, but until the relays are silent every alarm brings a hunting party. Then hold the crater, or bring the transmitters down.',
  goals: ['Silence the three relays', 'Reach the ridge above the transmitters', 'Cut the power of all five stations', 'Copy the codes in the control tower', 'Hold the crater, or bring down all three transmitters', 'Get to the extraction point', 'Bonus: silence the relays without an alarm', 'Bonus: leave the transmitters standing'],
  start: START, heading: 0, wingman: null, seed: 21, size: 3456, ease: 0.5, route: [RELAYS[0]!, RIDGE, LINES[0]!.feeder, CODES, TOWER, HOME],
  flats: FLATS, roads: ROADS, works: LAND, buildings: BUILDINGS,
  script: deadAir,
};
