import type { Building, BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import type { VehicleId } from './chassis';
import type { MissionDef } from './missions';
import { rouse } from './sparring';
import { at, atop, drive, labour, left, near, post, staged, variant, worked } from './stages';
import { Searchlights } from './sweep';
import { smoothstep, type Flat, type Road } from './terrain';
import type { Unit } from './unit';
import { distance2d, type Vec2 } from './vec';
import type { Works } from './works';

/** Dead Air: three great transmitters in an old crater, a long walk from the landing place. Cut their power from outside, copy the codes of the control tower, and decide whether they ever send again. */

const START = { x: 150, z: 890 };
const CRATER = { x: 0, z: -600, floor: 6, inner: 300, rim: 430, high: 46 };
const RIDGE = { x: -96, z: -160 };
const TOWER = { x: 0, z: -600 };
const CODES = { x: 26, z: -628 };
const HOME = { x: -700, z: -1150 };

interface Line { id: string; name: string; feeder: Vec2; mast: Vec2; /** Where the pylons stand, from the feeder to the mast */ way: Vec2[]; /** Direction in which its road leaves the crater */ gap: number }
const LINES: readonly Line[] = [
  { id: 'west', name: 'West', feeder: { x: -650, z: -340 }, mast: { x: -84, z: -550 }, way: [{ x: -540, z: -388 }, { x: -430, z: -432 }, { x: -320, z: -476 }, { x: -205, z: -516 }], gap: Math.atan2(-600, 230) },
  { id: 'east', name: 'East', feeder: { x: 650, z: -490 }, mast: { x: 84, z: -550 }, way: [{ x: 540, z: -512 }, { x: 430, z: -528 }, { x: 320, z: -542 }, { x: 205, z: -550 }], gap: Math.atan2(600, 90) },
  { id: 'north', name: 'North', feeder: { x: 110, z: -1240 }, mast: { x: 0, z: -698 }, way: [{ x: 84, z: -1130 }, { x: 64, z: -1025 }, { x: 44, z: -920 }, { x: 24, z: -815 }], gap: Math.atan2(80, -560) },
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

const FLATS: Flat[] = [
  { ...START, radius: 55, level: 12 }, { ...RIDGE, radius: 34, level: 47 }, { x: 60, z: 20, radius: 40, level: 12 }, { ...HOME, radius: 60, level: 14 },
  ...LINES.map((l) => ({ ...l.feeder, radius: 74, level: 12 })), { x: CRATER.x, z: CRATER.z, radius: 210, level: CRATER.floor }, { x: -420, z: -30, radius: 40 }, { x: 560, z: -20, radius: 44 }, { x: -640, z: -780, radius: 40 },
  { ...BASIN, radius: 46, level: 9 }, { ...CREST, radius: 26, level: 12 },
];
const ROADS: Road[] = [[0, 11], [11, 12], [12, 2], [2, 8], [8, 4], [2, 9], [9, 5], [4, 10], [10, 3]];

/** Sulphur and steam: small mounds along the ways, so that the land breathes */
const VENTS = [[30, 700, 24], [230, 600, 28], [-60, 540, 20], [-250, 620, 34], [180, 430, 18], [-170, 150, 26], [110, 170, 22], [420, 700, 30], [-480, 420, 28], [-190, 110, 26], [170, 160, 20], [-330, -120, 30], [330, -150, 24], [-60, -260, 20], [230, -320, 24], [-262, -410, 22], [-520, -590, 32], [480, -680, 28], [250, -970, 26], [-240, -1010, 30], [700, -270, 34], [-760, -120, 30], [-420, -1190, 22], [380, -1210, 26]].map(([x, z, radius]) => ({ x: x!, z: z!, radius: radius! }));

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
    const along = (1 - smoothstep(170, 430, Math.abs(x - 40))) * smoothstep(-260, -140, z) * smoothstep(52, 120, Math.hypot(x - RIDGE.x, z - RIDGE.z));
    h += (11 + (h - 11) * 0.3 - h) * along * (1 - smoothstep(1250, 1340, z)) + swell(x, z) * (1 - smoothstep(520, 900, Math.abs(x)));
    if (d > 640) return h;
    // Inside it is flat, and outside its slope runs out into the hills.
    const floor = CRATER.floor + smoothstep(120, CRATER.inner, d) * 1.5;
    const inside = 1 - smoothstep(CRATER.inner - 30, CRATER.inner + 60, d);
    let y = h + (floor - h) * inside;
    // The rim is no circle: it swells and sinks, and roads are cut through it.
    const a = Math.atan2(dx, dz);
    const high = CRATER.high * (0.86 + 0.16 * Math.sin(a * 3 + 1.2) + 0.08 * Math.sin(a * 7));
    const crest = Math.exp(-(((d - CRATER.rim) / 78) ** 2)) * high;
    const cut = [SOUTH, ...LINES.map((l) => l.gap)].reduce((k, g) => {
      const off = Math.cos(a - g) > 0 ? Math.abs(Math.sin(a - g)) * d : 999;
      return Math.min(k, smoothstep(22, 105, off));
    }, 1);
    y = y * (1 - cut * smoothstep(0, 1, crest / 30) * 0.6) + crest * cut;
    return y;
  },
};

const mast = (l: Line): BuildingSpec[] => {
  const o = { team: 1, tag: `mast:${l.id}` } as const;
  return [at('dais', l.mast.x, l.mast.z, { team: 1, tag: `base:${l.id}` }), at('transmitter', l.mast.x, l.mast.z, { ...o, tag: `line:${l.id}`, top: TOP, tall: 1 }), at('wheel', l.mast.x, l.mast.z, { ...o, top: TOP + 12 })];
};
const line = (l: Line): BuildingSpec[] => [
  at('feeder', l.feeder.x, l.feeder.z, { team: 1, tag: `line:${l.id}` }),
  ...l.way.map((p, i) => {
    const q = l.way[i + 1] ?? l.mast;
    return at('pylon', p.x, p.z, { team: 1, tag: `line:${l.id}`, yaw: Math.atan2(p.x - q.x, p.z - q.z) });
  }),
];
const BUILDINGS: BuildingSpec[] = [
  // Cables hang from each building of a line to the next, so their order matters.
  ...LINES.flatMap((l) => [...line(l), ...mast(l)]),
  // Between the masts
  at('spire', TOWER.x, TOWER.z, { team: 1, tag: 'tower', hp: 900 }), at('dais', 0, -532, { wide: 0.62, deep: 0.36, tall: 0.6 }), at('dais', -58, -640, { wide: 0.3, tall: 0.5 }), at('dais', 58, -640, { wide: 0.3, tall: 0.5 }),
  at('dome', 128, -682, { team: 1 }), at('dome', 172, -646, { team: 1, wide: 0.6, tall: 0.6 }), at('cooler', -122, -662, { team: 1 }), at('cooler', -148, -646, { team: 1 }), at('cooler', -140, -678, { team: 1, tall: 0.85 }),
  at('shelter', -190, -578, { team: 1, turned: true }), at('shelter', 206, -480, { team: 1 }), at('shelter', -112, -750, { team: 1 }),
  ...([[-40, -410], [96, -426], [-172, -464], [228, -590], [92, -780], [-212, -688]] as const).map(([x, z]) => at('watch', x, z, { team: 1 })),
  at('sweeper', -60, -364, { team: 1, tag: 'light:west', yaw: Math.PI * 0.86 }), at('sweeper', 160, -384, { team: 1, tag: 'light:east', yaw: -Math.PI * 0.8 }), at('sweeper', 40, -840, { team: 1, tag: 'light:north', yaw: 0.2 }), at('sweeper', -236, -546, { team: 1, tag: 'light:west', yaw: Math.PI * 0.5 }), at('sweeper', 252, -640, { team: 1, tag: 'light:east', yaw: -Math.PI * 0.5 }),
  at('fuel', 170, -540, { team: 1 }), at('fuel', 184, -552, { team: 1 }), at('crates', -20, -436), at('crates', 24, -426, { turned: true }), at('crates', -150, -510), at('crates', 150, -750, { turned: true }), at('crates', -60, -780), at('barracks', 128, -450, { team: 1, turned: true }), at('barracks', -130, -424, { team: 1, turned: true }), at('comms', 190, -712, { team: 1, tall: 0.6 }),
  // Each feeder is a small station of its own.
  ...LINES.flatMap(({ feeder: f }) => [at('cooler', f.x + 34, f.z - 18, { team: 1, tall: 0.7, wide: 0.8 }), at('crates', f.x - 26, f.z + 26), at('watch', f.x - 34, f.z - 26, { team: 1 }), at('rampart', f.x, f.z - 50, { wide: 0.8, tall: 0.6 })]),
  // A settlement that nobody has come back to, and a listening post beside the crest
  at('dome', 190, 520, { wide: 0.55, tall: 0.55 }), at('ruin', 128, 500, { wide: 0.6, tall: 0.45 }), at('ruin', 226, 566, { wide: 0.5, tall: 0.3, turned: true }), at('spire', 30, 500, { wide: 0.6, deep: 0.6, tall: 0.42 }), at('cooler', 150, 560, { tall: 0.6 }), at('crates', 84, 540), at('shed', -20, 590), at('ruin', -130, 470, { wide: 0.4, tall: 0.5 }),
  at('comms', -210, 318, { team: 1, tag: 'ear', tall: 0.55 }), at('barracks', -240, 290, { team: 1 }), at('watch', -170, 300, { team: 1 }), at('crates', -196, 280),
  // Old wrecks and huts on the way
  at('ruin', -30, 170, { wide: 0.5, tall: 0.4 }), at('watch', 110, 30), at('crates', 30, 2), at('ruin', 330, 110, { wide: 0.6, tall: 0.35, turned: true }), at('ruin', -520, 70, { wide: 0.5, tall: 0.4 }), at('dome', 620, 20, { wide: 0.5, tall: 0.5 }),
  at('shed', HOME.x - 40, HOME.z), at('crates', HOME.x + 28, HOME.z - 30),
];

function deadAir(): MissionScript {
  /** What the radio has to say on the way in */
  const steps: { at: Vec2; r: number; say: string }[] = [
    { at: BASIN, r: 70, say: 'Nobody has lived down here since the war. You cannot see the transmitters now, but watch the sky: every beam is a message.' },
    { at: CREST, r: 60, say: 'There they are again, and closer. Everything between here and that ridge is open ground, and they patrol it.' },
    { at: { x: 60, z: 100 }, r: 90, say: 'From here on they can hear you. Walk, do not run.' },
  ];
  /** Lines without power, and whether the reactor below the tower has taken over */
  const cut = new Set<string>();
  let reactor = 0;
  let sent = 0;
  let warned = false;
  let lights: Searchlights;
  const asleep: { unit: Unit; line: string }[] = [];

  const of = (b: Battle, id: string) => b.arena.buildings.filter((x) => x.tag.endsWith(`:${id}`));
  const broken = (b: Battle, id: string) => of(b, id).some((x) => x.dead && (x.kind === 'feeder' || x.kind === 'pylon' || x.kind === 'transmitter')) || b.site(id).done;
  const felled = (b: Battle) => b.arena.buildings.filter((x) => x.kind === 'transmitter' && x.dead).length;
  const power = (list: Building[], on: boolean) => {
    for (const x of list) x.idle = !on;
  };
  const patrol = (b: Battle, kind: VehicleId, way: Vec2[], pace: number, tag: string, sight = 230) => drive(b.addVehicle(1, kind, way[0]!, { tag, sight }), way, pace);

  const watch = (b: Battle) => {
    for (const l of LINES) {
      if (cut.has(l.id) || !broken(b, l.id)) continue;
      cut.add(l.id);
      b.site(l.id).open = false;
      power(of(b, l.id), false);
      for (const s of asleep) if (s.line === l.id && s.unit.deadFor === null) rouse(s.unit, false);
      b.report({ type: 'notice', text: `${l.name.toUpperCase()} LINE CUT` });
      if (cut.size === 1) b.radio('Look at the crater. The wheel is running down, and its lights and guns are going to sleep with it.');
      if (cut.size === 2) b.radio('Two of three are silent. They think it is the weather.');
    }
  };

  return staged([
    {
      text: 'Reach the ridge above the transmitters', say: 'You are down, and nobody has noticed. Those three lights in the north are the transmitters that call every ship of the Directorate. It is a long walk. Use it to have a good look.',
      marker: RIDGE,
      update(b) {
        const k = steps.findIndex((s) => near(b, s.at, s.r));
        if (k >= 0) b.radio(steps.splice(0, k + 1).at(-1)!.say);
      },
      done: (b) => near(b, RIDGE, 48) || cut.size > 0,
    },
    {
      text: 'Cut the power of the three transmitters', say: 'There they are. Each one has its own power line, with a station outside the crater. Bring down a pylon, blow up the station, or let the engineers switch it off without a sound.', delay: 1,
      marker: (b) => LINES.filter((l) => !cut.has(l.id)).map((l) => l.feeder).sort((p, q) => distance2d(p, b.player.mech) - distance2d(q, b.player.mech))[0] ?? null,
      progress: () => `${cut.size}/3`,
      done: () => cut.size === 3,
    },
    {
      text: 'Copy the codes in the control tower', say: 'All quiet, all dark. The control tower stands between the masts. Bring the engineers to its foot, they need a moment with the codes.', marker: CODES, progress: worked('codes'), delay: 3,
      begin: (b) => void (b.site('codes').open = true),
      done: (b) => b.site('codes').done,
      missed: (b) => b.arena.buildings.some((x) => x.tag === 'tower' && x.dead),
      after(b) {
        if (!b.site('codes').done) return b.radio('The tower is gone, and the codes with it. Then at least nobody else will use them.');
        b.settle('quiet', b.alarms === 0 ? 'done' : 'failed');
        reactor = b.time + 9;
      },
    },
    {
      text: 'Get to the extraction point', marker: HOME, delay: 14,
      say: 'We have the codes, and we have left an ear in their network. Your decision: leave the masts standing and we hear every word they say, or bring all three down and nobody here calls for help again. Then get to the extraction point in the north west.',
      begin(b) {
        b.addObjective({ id: 'down', text: 'Or first bring down all three transmitters', bonus: true, marker: TOWER });
        const from = { x: 180, z: -30 };
        for (const [i, kind] of (['tank', 'scout', 'warden'] as const).entries()) b.addVehicle(1, kind, { x: from.x + i * 18, z: from.z }, { tag: 'relief', sight: 2000 });
        b.addMech(1, variant('rys', {}, 0.8), { x: from.x, z: from.z + 26 }, { skill: 0.4, sight: 2000, tag: 'relief', name: 'Watch commander' });
      },
      update(b) {
        const n = felled(b);
        b.objective('down').progress = `${n}/3`;
        if (n && n < 3 && !warned) {
          warned = true;
          b.radio('So that is your answer. Then finish it: one mast is enough for them to call.');
        }
        if (n === 3 && b.objective('down').state === 'active') {
          b.settle('down', 'done');
          b.radio('Silence on every channel. Nobody will come when they call. Get out of there.');
        }
      },
      done: (b) => near(b, HOME, 45) && (felled(b) === 0 || felled(b) === 3),
      after(b) {
        if (felled(b) === 0) b.radio('They are still talking, and we are listening. Good night, Verdigris.');
      },
    },
  ], {
    mend: 0.3,
    start(b) {
      b.guarded = true;
      b.alarmReach = 480;
      b.addCrew();
      lights = new Searchlights(b.arena);
      for (const l of LINES) b.addSite(l.id, `${l.name.toUpperCase()} STATION`, { x: l.feeder.x, z: l.feeder.z + 21 }, 9);
      b.addSite('codes', 'CODES', CODES, 14, false);
      b.addObjective({ id: 'quiet', text: 'Copy the codes before anybody raises the alarm', bonus: true });
      // Outside: a picket on the road, and a small watch at each station
      patrol(b, 'scout', [{ x: 60, z: 20 }, { x: -200, z: 50 }, { x: -420, z: -30 }], 0.28, 'picket');
      patrol(b, 'tank', [{ x: 560, z: -20 }, { x: 330, z: 0 }, { x: 80, z: -10 }], 0.26, 'picket');
      patrol(b, 'scout', [{ x: -170, z: 250 }, { x: 60, z: 230 }, { x: 300, z: 280 }], 0.22, 'picket', 190);
      b.addSquad(1, { x: -186, z: 300 }, { tag: 'picket' });
      LINES.forEach(({ feeder: f, id }, i) => {
        const r = 52;
        const way = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => ({ x: f.x + p! * r, z: f.z + q! * r }));
        patrol(b, i === 1 ? 'warden' : 'tank', way, 0.24, `station:${id}`, 210);
        b.addSquad(1, { x: f.x + 24, z: f.z + 34 }, { tag: `station:${id}` });
      });
      // Inside: two rounds, guns that live on the power of the masts, and one mech under the tower
      const round = (r: number, n: number, from: number, way = 1): Vec2[] => Array.from({ length: n }, (_, i) => from + (way * i * Math.PI * 2) / n).map((a) => ({ x: CRATER.x + Math.sin(a) * r, z: CRATER.z + Math.cos(a) * r }));
      patrol(b, 'tank', round(242, 8, 0.4), 0.25, 'crater');
      patrol(b, 'scout', round(262, 8, 3.4, -1), 0.3, 'crater');
      post(b.addMech(1, variant('rys', {}, 0.75), { x: 30, z: -480 }, { skill: 0.35, sight: 250, tag: 'crater' }));
      for (const [l, p] of [['west', { x: -190, z: -578 }], ['east', { x: 206, z: -480 }], ['north', { x: -112, z: -750 }]] as const) asleep.push({ line: l, unit: atop(b, 'turret', p, { tag: 'crater', sight: 280 }) });
      for (const [x, z] of [[-30, -390], [150, -620], [-60, -810]] as const) b.addSquad(1, { x, z }, { tag: 'crater' });
      for (const [x, z] of [[-260, 190], [420, 190], [-560, -970]] as const) b.fauna.add(b, 'birds', { x, z });
    },
    update(b, dt) {
      labour(b, dt);
      lights.step(b, dt);
      watch(b);
      if (reactor && b.time > reactor) {
        reactor = 0;
        for (const l of LINES) power(of(b, l.id).filter((x) => !x.dead && x.kind !== 'feeder'), true);
        b.radio('The reactor under the tower has taken over. The masts are waking up.');
      }
      if (b.alarms > sent) {
        sent = b.alarms;
        if (sent > 2) return;
        const { mech } = b.player;
        // While a mast still sends, help comes from far away.
        const calls = felled(b) < 3 && b.arena.buildings.some((x) => x.kind === 'transmitter' && !x.dead && !x.idle);
        if (!calls) return b.radio('They are shouting for help, but nobody can hear them.');
        const u = b.addVehicle(1, 'heli', { x: mech.x > 0 ? -760 : 760, z: mech.z - 200 }, { sight: 420 });
        Object.assign(u.ai!, { seen: { x: mech.x, z: mech.z }, search: 90 });
        b.radio('That was an alarm, and their masts carry it a long way. A gunship is coming.');
      }
      for (const u of left(b, 'relief') ? b.hostiles('relief') : []) if (u.ai && !u.target) u.ai.seen = { x: b.player.mech.x, z: b.player.mech.z };
    },
  });
}

export const DEADAIR: MissionDef = {
  id: 'deadair', name: 'Dead Air', place: 'Verdigris, transmitter field', type: 'Infiltration', biome: 'verdigris', threat: 3, pay: 3_200_000,
  brief: 'Three transmitters in an old crater call every ship of the Directorate, and each has its own power line. We set you down far to the south, out of their hearing. Cut the lines outside, and the masts, lights and guns inside fall asleep one after the other. Then the engineers copy the codes in the control tower. Whether the transmitters ever send again is up to you.',
  goals: ['Reach the ridge above the transmitters', 'Cut the three power lines', 'Copy the codes in the control tower', 'Leave the transmitters standing, or bring down all three', 'Bonus: copy the codes without an alarm'],
  start: START, heading: 0, wingman: null, seed: 21, size: 2880, ease: 0.7, route: [RIDGE, LINES[0]!.feeder, CODES, HOME],
  flats: FLATS, roads: ROADS, works: LAND, buildings: BUILDINGS,
  script: deadAir,
};
