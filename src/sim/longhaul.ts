import type { BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import type { VehicleId } from './chassis';
import type { MissionDef } from './missions';
import { Track, moveRig, placeOn, plough, rigOf, rigged, seenFrom, type Rig } from './rigs';
import { at, atop, clock, count, drive, hunter, labour, left, near, nearest, post, staged, variant } from './stages';
import { smoothstep, type Flat, type Road } from './terrain';
import { alive, type Unit } from './unit';
import { distance2d, type Vec2 } from './vec';
import type { Works } from './works';

/** Long Haul: a salt harvester as long as a street, with siege guns on its deck, crawls over the plain towards the mine where the company hides. Stop it by its tracks, from its own deck, or with the bridge it has to cross. */

const LEVEL = 10;
/** The way of the harvester; its last corner lies where its guns reach the mine. */
const WAY = [{ x: -1310, z: -590 }, { x: -640, z: -480 }, { x: -60, z: -120 }, { x: 680, z: -120 }, { x: 1230, z: 320 }];
const TRACK = new Track(WAY, 150);
const LONG = 128;
const FROM = 120;
const RANGE = TRACK.length - 130;
/** Metres per second with four tracks */
const PACE = 3.5;
/** Seconds that the mine stands once it is under fire */
const LAST = 80;

const START = { x: -470, z: 720 };
const WORKS = { x: -330, z: 270 };
const RIFT = { x: 300, z: -120, wide: 44, deep: 42 };
const PIERS = [283, 317];
const CHARGES = { x: 236, z: -72 };
const MINE = { x: 1300, z: 500 };
const HOME = { x: 1090, z: 560 };

/** The middle of the rift for each z, and how much of it is there */
const riftAt = (z: number) => RIFT.x + (Math.abs(z - RIFT.z) < 70 ? 0 : Math.sin((z - RIFT.z) / 90) * 34 * Math.min(1, (Math.abs(z - RIFT.z) - 70) / 90));
const riftDeep = (z: number) => RIFT.deep * smoothstep(-820, -560, z) * (1 - smoothstep(330, 560, z));

const LAND: Works = {
  rooms: [],
  mouth: 0,
  vents: [[-820, 60, 26], [-700, 160, 20], [-150, -420, 28], [520, 330, 26], [620, 410, 18], [860, -520, 30], [-1100, 240, 28], [40, 480, 20]].map(([x, z, radius]) => ({ x: x!, z: z!, radius: radius! })),
  shape(x, z, h) {
    for (const v of this.vents!) {
      const r = Math.hypot(x - v.x, z - v.z) / v.radius;
      if (r < 1) h += (1 - r * r) * v.radius * 0.17;
    }
    // A pan of salt, almost level, with the hills around it
    const near = TRACK.nearest({ x, z });
    const p = TRACK.point(near);
    const off = Math.hypot(x - p.x, z - p.z);
    const pan = 1 - smoothstep(330, 720, off);
    h += (LEVEL + (h - LEVEL) * 0.2 - h) * pan;
    h += (LEVEL - h) * (1 - smoothstep(46, 120, off));
    // The mine lies behind a shoulder of rock.
    h += 70 * smoothstep(330, 60, Math.hypot(x - 1430, z - 560)) * smoothstep(60, 150, Math.hypot(x - MINE.x, z - MINE.z));
    const rift = Math.abs(x - riftAt(z));
    if (rift < 90) h -= riftDeep(z) * (1 - smoothstep(RIFT.wide - 9, RIFT.wide + 3, rift));
    return h;
  },
};

const PLACES: Flat[] = [
  { ...START, radius: 60, level: 34 }, { ...WORKS, radius: 90, level: 14 }, { x: CHARGES.x - 40, z: 0, radius: 50, level: 11 }, { ...MINE, radius: 90, level: 16 }, { ...HOME, radius: 50, level: 14 }, { x: 400, z: 0, radius: 50, level: 11 },
];
const ROADS: Road[] = [[0, 1], [1, 2], [5, 4], [4, 3]];

/** The harvester, from its bow to its stern */
const HULL = rigged('harvester', { ...TRACK.pose(FROM, LONG), y: LEVEL }, [
  ['hull', 0, 0, 0, { bridge: true, tag: 'hull' }],
  ...Array.from({ length: 12 }, (_, i) => ['tread', 0, 0, 64 + (i + 0.5) * 3.4, { bridge: true, tall: 11 - (i + 0.6) * (11 / 12.4), tag: 'hull' }] as const),
  ...([[-31, -40], [31, -40], [-31, 38], [31, 38]] as const).map(([x, z]) => ['track', x, 0, z, { team: 1, tag: 'track' }] as const),
  ['helm', 0, 11, -56, { team: 1, tag: 'deck' }],
  ['siege', -16, 11, -36, { team: 1, tag: 'siege' }], ['siege', 16, 11, -30, { team: 1, tag: 'siege' }],
  ['works', -12.5, 11, 4, { team: 1, tag: 'deck' }], ['works', 15.5, 11, -4, { team: 1, tag: 'deck', wide: 0.68, tall: 0.72 }],
  ['silo', 17, 11, 20, { team: 1, tag: 'deck' }], ['silo', 17, 11, 35, { team: 1, tag: 'deck', tall: 0.9 }], ['silo', 17, 11, 50, { team: 1, tag: 'deck', tall: 0.8 }],
  ['boiler', -14.5, 11, 40, { team: 1, tag: 'boiler', hp: 90000 }],
  ['crates', 4, 11, -20, { tall: 0.6 }],
]);

const BUILDINGS: BuildingSpec[] = [
  ...HULL,
  // The bridge over the rift
  ...[266, 300, 334].map((x) => at('span', x, RIFT.z, { yaw: Math.PI / 2, top: LEVEL + 0.1, bridge: true, tag: 'bridge' })),
  ...PIERS.map((x) => at('trestle', x, RIFT.z, { yaw: Math.PI / 2, top: LEVEL - 5, tag: 'pier' })),
  at('watch', 226, -196, { team: 1 }), at('watch', 226, -44, { team: 1 }), at('barracks', 180, -20, { team: 1 }), at('crates', 206, -66), at('rampart', 160, 40, { wide: 0.7, tall: 0.45 }),
  // The old salt works, where nothing has been harvested for years
  at('shelter', WORKS.x, WORKS.z, { turned: true }), at('silo', WORKS.x + 48, WORKS.z - 20), at('silo', WORKS.x + 48, WORKS.z - 2, { tall: 0.9 }), at('silo', WORKS.x + 48, WORKS.z + 16, { tall: 1.1 }), at('works', WORKS.x - 56, WORKS.z + 24, { tall: 0.8 }), at('crane', WORKS.x + 10, WORKS.z - 58), at('ruin', WORKS.x - 40, WORKS.z - 50, { wide: 0.7, tall: 0.5 }),
  at('wagon', WORKS.x + 80, WORKS.z + 60, { yaw: 0.6 }), at('wagon', WORKS.x + 97, WORKS.z + 36, { yaw: 0.64 }), at('wagon', WORKS.x + 118, WORKS.z + 14, { yaw: 1.1 }), at('bay', WORKS.x + 26, WORKS.z + 34, { tag: 'bay:works' }),
  // What stands on a plain where nobody lives: pylons without wires, wrecks, and a second harvester that never came home
  ...[0, 1, 2, 3, 4].map((i) => at('pylon', -900 + i * 210, 470 - i * 30, { yaw: 1.4 })),
  at('hull', -40, 640, { yaw: 0.9, wide: 0.7, tall: 0.8 }), at('works', -54, 630, { yaw: 0.9, wide: 0.7, tall: 0.55, top: 48 }),
  at('ruin', -820, -160, { wide: 0.6, tall: 0.4 }), at('ruin', 60, 120, { wide: 0.6, tall: 0.45, turned: true }), at('ruin', -330, -520, { wide: 0.6, tall: 0.5 }), at('dome', 560, 120, { wide: 0.5, tall: 0.5 }), at('ruin', 760, 90, { wide: 0.6, tall: 0.5 }), at('crates', 480, -20), at('crates', -500, -240), at('crates', -210, -40, { turned: true }),
  // The mine
  at('gate', 1366, 516, { turned: true, team: 0, tag: 'mine' }), at('shelter', 1290, 566, { team: 0 }), at('watch', 1230, 470, { team: 0 }), at('watch', 1262, 408, { team: 0 }), at('rampart', 1200, 430, { yaw: 0.8, wide: 0.7, tall: 0.5, team: 0 }), at('crane', 1330, 440, { team: 0 }), at('fuel', 1340, 580, { team: 0 }),
];

function longHaul(): MissionScript {
  let rig: Rig;
  /** How far its middle has come, how fast it is, and whether it can still move */
  let gone = FROM;
  let speed = PACE;
  let halted: 'tracks' | 'drive' | 'bridge' | 'range' | null = null;
  /** Seconds since the bridge gave way under it */
  let fall: number | null = null;
  let scrap = false;
  let doom = 0;
  let shelling = 0;
  let sirens = 0;
  let salvo = 9;
  let wave = 0;
  let next = 0;
  let armed = false;
  let air = 0;
  const said = new Set<string>();
  const once = (b: Battle, id: string, say: string) => {
    if (said.has(id)) return;
    said.add(id);
    b.radio(say);
  };
  /** Escorts and their places beside the harvester */
  const guard: { u: Unit; x: number; z: number }[] = [];
  const tracks = (b: Battle) => b.arena.buildings.filter((x) => x.tag === 'track' && !x.dead).length;
  const bridge = (b: Battle) => b.arena.buildings.filter((x) => x.tag === 'bridge').every((x) => !x.dead);
  const boiler = (b: Battle) => b.arena.buildings.find((x) => x.tag === 'boiler')!;
  const middle = (): Vec2 => ({ x: rig.x, z: rig.z });
  const over = (s: number) => {
    const p = TRACK.point(s);
    return Math.abs(p.x - RIFT.x) < 46 && Math.abs(p.z - RIFT.z) < 60;
  };
  const stopped = () => halted !== null && halted !== 'range';

  const mech = (b: Battle, who: 'rys' | 'sakal' | 'kondor', p: Vec2, o: { armor: number; skill: number; sight: number; tag: string; name?: string }) => b.addMech(1, variant(who, who === 'sakal' ? { la1: 'laserM' } : {}, o.armor), p, o);
  const beside = (u: Unit, x: number, z: number) => {
    guard.push({ u, x, z });
    post(u, placeOn(rig, x, z));
  };

  /** The harvester breaks up: everything on its deck burns, and whoever is near feels it. */
  const wreck = (b: Battle) => {
    if (scrap) return;
    scrap = true;
    b.decided.harvester = 'scrap';
    for (const s of ['drive', 'fuel']) b.site(s).open = false;
    for (const { b: o } of rig.parts) if (o.kind !== 'hull' && o.kind !== 'tread') b.damageBuilding(o, o.hp);
    for (const u of b.units) {
      const d = distance2d(u.mech, rig);
      if (!alive(u) || d > 130) continue;
      if (u.player) b.scorch(u, 55 * (1 - d / 150));
      else b.scorch(u, 260 * (1 - d / 150), 'ct');
    }
    b.report({ type: 'thud', at: { x: rig.x, y: rig.y, z: rig.z }, weight: 1 });
    b.disturb(rig, 500, 0.6);
  };

  const step = (b: Battle, dt: number) => {
    if (fall !== null) {
      // The bridge has given way under it: the bow goes first.
      fall += dt;
      const k = Math.min(1, fall / 3.4);
      moveRig(b, rig, { x: rig.x, z: rig.z, heading: rig.heading, y: LEVEL - RIFT.deep * 0.72 * k * k });
      rig.pitch = 0.34 * k * k;
      if (k === 1) wreck(b);
      return;
    }
    if (halted) return;
    const share = tracks(b) / 4;
    if (!share) {
      halted = 'tracks';
      return b.radio('No belts, no harvester. It has stopped.');
    }
    if (b.site('drive').done) {
      halted = 'drive';
      return b.radio('The drives are locked. It is running out, listen to it. It has stopped.');
    }
    if (over(gone + LONG * 0.2) && !bridge(b)) {
      halted = 'bridge';
      fall = 0;
      return b.radio('The bridge is gone, and it is still on it! Get off that deck!');
    }
    if (over(gone + LONG * 0.95) && !bridge(b)) {
      halted = 'bridge';
      return b.radio('It has stopped at the edge. No bridge, no way on, and going round would take it until tomorrow.');
    }
    if (gone >= RANGE) {
      halted = 'range';
      shelling = LAST;
      return b.radio('It has the mine in range! They have a minute, perhaps a little more. Silence those guns, or stop its boiler, anything!');
    }
    speed += (PACE * (0.25 + 0.75 * share) - speed) * Math.min(1, dt * 0.4);
    gone += speed * dt;
    moveRig(b, rig, { ...TRACK.pose(gone, LONG), y: LEVEL });
    for (const u of plough(b, rig, 74, LONG + 6, dt, 14)) if (u.player) once(b, 'crush', 'Get away from the belts! It will not stop for you.');
  };

  /** Its siege guns look for the player on open ground; close to it they cannot. */
  const guns = (b: Battle, dt: number) => {
    if (scrap || fall !== null) return;
    const alive = b.arena.buildings.filter((x) => x.tag === 'siege' && !x.dead);
    if (!alive.length || (salvo -= dt) > 0) return;
    if (halted === 'range') {
      salvo = 1.6;
      for (let i = 0; i < 3; i++) b.bombard({ x: MINE.x + (b.random() - 0.5) * 130, z: MINE.z + (b.random() - 0.5) * 130 }, b.hostiles()[0] ?? b.player, 180 + i * 60);
      return;
    }
    const d = distance2d(b.player.mech, rig);
    const from = alive[0]!;
    salvo = 1;
    if (d < 230 || d > 1050 || !b.arena.clear({ x: from.x, y: from.y + 14, z: from.z }, { x: b.player.mech.x, y: b.player.mech.y + 7, z: b.player.mech.z })) return;
    const owner = b.hostiles('deck')[0] ?? b.hostiles()[0];
    if (!owner) return;
    salvo = alive.length > 1 ? 9 : 14;
    b.report({ type: 'notice', text: 'SHELLS INCOMING' });
    once(b, 'guns', 'Siege guns! Keep moving, and get close: they cannot aim at anybody who stands beside them.');
    // They aim where the player will be if he does not turn.
    const { mech: m } = b.player;
    const lead = 3.2;
    for (let i = 0; i < 4; i++) b.bombard({ x: m.x - Math.sin(m.heading) * m.speed * lead + (b.random() - 0.5) * 46, z: m.z - Math.cos(m.heading) * m.speed * lead + (b.random() - 0.5) * 46 }, owner, 420 + i * 34);
  };

  const RELIEF: readonly (readonly [Vec2, readonly (VehicleId | 'lynx' | 'jackal' | 'commander' | 'hunter')[]])[] = [
    [{ x: -380, z: -60 }, ['tank', 'jackal', 'scout', 'tank']], [{ x: 0, z: 380 }, ['lynx', 'apc', 'truck', 'hunter']], [{ x: 260, z: -720 }, ['commander', 'tank', 'mender']],
  ];
  const relief = (b: Battle) => {
    const [from, kinds] = RELIEF[wave++]!;
    next = b.time + 75;
    const p = { x: from.x + rig.x * 0.5, z: from.z + rig.z * 0.3 };
    kinds.forEach((kind, i) => {
      const spot = { x: p.x + ((i % 2) - 0.5) * 24, z: p.z + (i >> 1) * 22 };
      const o = { sight: 2000, tag: 'relief' };
      if (kind === 'lynx') mech(b, 'rys', spot, { ...o, armor: 0.9, skill: 0.45 });
      else if (kind === 'jackal') mech(b, 'sakal', spot, { ...o, armor: 1, skill: 0.45 });
      else if (kind === 'commander') mech(b, 'kondor', spot, { ...o, armor: 1, skill: 0.5, name: 'Convoy commander' });
      else if (kind === 'hunter') b.addMech(1, hunter(0.9), spot, { ...o, skill: 0.45, name: 'Hunter' });
      else b.addVehicle(1, kind, spot, o);
    });
  };

  const ending = (b: Battle) => scrap || b.site('fuel').done;
  return staged([
    {
      text: 'Catch the harvester', marker: middle, how: 'Go to the mark. Its siege guns aim at whoever stands far away in the open.',
      say: (b) => (b.past.masts === 'listening'
        ? 'There it is, that light on the plain. Ninety thousand tons, and its guns will reach our mine in eleven minutes. We have been listening to their network all night, so you have its route and every escort on your map.'
        : 'There it is, that light on the plain. A salt harvester, ninety thousand tons, and they have put siege guns on its deck. In eleven minutes it will have our mine in range. We do not know what is escorting it.'),
      begin: (b) => void (rig = rigOf(b.arena, 'harvester')),
      progress: () => `${clock(Math.max(0, (RANGE - gone) / speed))} to range`,
      done: (b) => near(b, middle(), 260) || near(b, CHARGES, 60) || halted !== null,
    },
    {
      text: 'Stop the harvester', delay: 1, how: 'Shoot its four track units, drive up the ramp at its stern to the DRIVE CONTROL below the bridge, or use the bridge over the rift.',
      say: 'Three ways to stop it. It runs on four track units, and without all of them it stands still. There is a ramp at its stern: walk up, cross the deck, and lock its drives below the helm. Or go ahead to the bridge over the rift. If a pier falls before it gets there, it stops. If it falls while it is on it, well.',
      marker: (b) => (armed ? CHARGES : distance2d(b.player.mech, CHARGES) < 320 && !b.site('charges').done ? CHARGES : middle()),
      progress: (b) => (halted === 'range' ? `mine under fire, ${clock(shelling)}` : `${clock(Math.max(0, (RANGE - gone) / speed))} to range, ${tracks(b)}/4 tracks`),
      update(b) {
        const at = seenFrom(rig, b.player.mech);
        if (b.player.mech.y > rig.y + 9 && Math.abs(at.x) < 26 && Math.abs(at.z) < 66) once(b, 'deck', 'You are on its deck. I did not think I would ever say that. The drive control is at the far end, below the helm.');
        if (tracks(b) === 2) once(b, 'half', 'Two belts gone. It is dragging itself along.');
        if (gone > 1050) once(b, 'rift', 'It is coming to the rift. If you want to use the bridge, then now.');
      },
      done: () => stopped() || scrap,
      after: (b) => b.settle('mine', 'done'),
    },
    {
      text: 'Take its fuel, or blow it up', delay: 4, how: 'FUEL: let the engineers pump it out, or stand there yourself. Or shoot the boiler, and run.',
      say: () => (scrap ? '' : 'It stands. Now it is your decision. There are four hundred tons of reactor fuel in it, and our ship at the mine has nothing to fly with. The engineers can pump it over if you hold them off that long. Or shoot the boiler. Then nobody uses these guns again, and nobody uses that fuel.'),
      marker: (b) => (ending(b) ? middle() : left(b, 'relief') ? nearest('relief', b.site('fuel'))(b) : b.site('fuel')),
      progress: (b) => `fuel ${Math.round((b.site('fuel').worked / b.site('fuel').time) * 100)} %${left(b, 'relief') ? `, ${count('relief')(b)}` : ''}`,
      begin(b) {
        if (scrap) return;
        b.site('fuel').open = true;
        b.site('drive').open = false;
        Object.assign(boiler(b), { hp: 460, maxHp: 460 });
        next = b.time + 12;
      },
      update(b) {
        if (scrap) return;
        if (wave < RELIEF.length && b.time > next) {
          relief(b);
          if (wave === 1) b.radio('They have turned round for it. Company from the west. Do not let them reach the deck.');
          if (wave === 3) b.radio('That is the last of the convoy, with its commander. After that there is nobody left out here.');
        }
        if (boiler(b).dead && !doom) {
          doom = b.time + 11;
          b.report({ type: 'notice', text: 'BOILER CRITICAL' });
          b.radio('The boiler is going! Get away from there, a hundred and fifty metres, now!');
        }
      },
      done: ending,
      after(b) {
        if (scrap) return b.radio('Look at that. They will see it from orbit. No more siege guns, and somebody down there will have to explain it.');
        b.decided.harvester = 'fuel';
        b.site('fuel').open = false;
        b.radio('The tanks are full. That is two minutes less on the pad when we have to leave, and we will have to leave.');
      },
    },
    { text: 'Get back to the mine', marker: HOME, delay: 4, how: 'Go to the mark in the east. The rift can be crossed at its ends.', say: 'Come home. The gate of the mine will open for you, and for nobody else.', done: (b) => near(b, HOME, 55) },
  ], {
    mend: 0.3,
    start(b) {
      b.addCrew();
      b.addSite('charges', 'CHARGES', CHARGES, 9);
      b.addSite('drive', 'DRIVE CONTROL', placeOn(rig, 0, -42), 10);
      b.addSite('fuel', 'FUEL', placeOn(rig, 3, 30), 46, false);
      rig.sites = [{ site: b.site('drive'), x: 0, z: -42 }, { site: b.site('fuel'), x: 3, z: 30 }];
      b.addObjective({ id: 'mine', text: 'Stop it before the mine is under fire', bonus: true });
      b.addObjective({ id: 'guns', text: 'Destroy both siege guns while it is moving', bonus: true });

      // On its deck: guns on the roofs, people between the pipes
      for (const [x, z] of [[-19.5, -4], [17, 50], [10.7, -9.4]] as const) atop(b, 'turret', placeOn(rig, x, z), { tag: 'deck', sight: 330 });
      for (const [x, z] of [[2, 14], [0, -24], [1, -44]] as const) b.addSquad(1, placeOn(rig, x, z), { tag: 'deck' });
      // Around it: scouts ahead, tanks and a Jackal at its sides, a Lynx behind it, and ore carriers with soldiers
      for (const [x, z] of [[-40, -190], [40, -210]] as const) beside(b.addVehicle(1, 'scout', placeOn(rig, x, z), { tag: 'escort', sight: 260 }), x, z);
      for (const [x, z] of [[-95, -60], [-90, 50], [98, 20]] as const) beside(b.addVehicle(1, 'tank', placeOn(rig, x, z), { tag: 'escort', sight: 300 }), x, z);
      beside(mech(b, 'sakal', placeOn(rig, 105, -70), { armor: 0.95, skill: 0.45, sight: 320, tag: 'escort' }), 105, -70);
      beside(mech(b, 'rys', placeOn(rig, -30, 170), { armor: 0.9, skill: 0.45, sight: 300, tag: 'escort' }), -30, 170);
      beside(b.addVehicle(1, 'flak', placeOn(rig, 60, 130), { tag: 'escort', sight: 260 }), 60, 130);
      // The old works, on the way there
      drive(b.addVehicle(1, 'tank', { x: WORKS.x - 90, z: WORKS.z - 40 }, { tag: 'picket', sight: 260 }), [{ x: WORKS.x - 90, z: WORKS.z - 50 }, { x: WORKS.x + 90, z: WORKS.z - 80 }, { x: WORKS.x + 120, z: WORKS.z + 60 }], 0.3);
      b.addVehicle(1, 'truck', { x: WORKS.x + 20, z: WORKS.z - 34 }, { tag: 'picket', sight: 280 });
      b.addSquad(1, { x: WORKS.x + 26, z: WORKS.z + 18 }, { tag: 'picket' });
      b.addSquad(1, { x: WORKS.x - 26, z: WORKS.z - 30 }, { tag: 'picket' });
      // The bridge: two bunkers, a gun, mines on the shortest way there, and somebody who does not show himself
      for (const [x, z] of [[206, -214], [214, -20]] as const) b.addVehicle(1, 'pillbox', { x, z }, { tag: 'bridge', sight: 280 });
      b.addSquad(1, { x: 226, z: -84 }, { tag: 'bridge' });
      b.addSquad(1, { x: 190, z: -160 }, { tag: 'bridge' });
      b.addMech(1, hunter(0.85), { x: 120, z: 60 }, { skill: 0.45, sight: 260, tag: 'bridge', name: 'Hunter' });
      b.fields.lay(b, { x: 75, z: 173, yaw: -0.79, long: 40, wide: 50 });
      b.fields.lay(b, { x: 70, z: -2, yaw: 1.57, long: 40, wide: 50 });
      // Our people at the mine
      for (const [x, z] of [[1230, 470], [1262, 408]] as const) Object.assign(b.addVehicle(0, 'turret', { x, z }).mech, { x, z, y: b.arena.ground(x, z, 999) });
      b.addSquad(0, { x: 1220, z: 446 });
      const console = b.arena.buildings.find((x) => x.tag === 'bay:works')!;
      b.panels.push({ console, door: 'service', held: 0, known: true });
      if (b.past.masts === 'listening') for (const u of b.hostiles()) b.contacts.mark(u);
      air = b.past.masts === 'down' ? Infinity : 150;
      sirens = 0;
    },
    update(b, dt) {
      labour(b, dt);
      if (b.site('charges').done && !armed) {
        armed = true;
        b.radio('Charges are on the piers. I will blow them when it stands in the middle. If you would rather have it in one piece, shoot a pier before it gets there.');
      }
      step(b, dt);
      if (armed && over(gone) && halted === null) for (const o of b.arena.buildings) if (o.tag === 'pier') b.damageBuilding(o, o.hp);
      guns(b, dt);
      if (doom && b.time > doom && !scrap) wreck(b);
      const lost = b.arena.buildings.filter((x) => x.tag === 'siege' && x.dead).length;
      if (lost === 2 && !halted) b.settle('guns', 'done');
      else if (halted) b.settle('guns', lost === 2 ? 'done' : 'failed');
      // The escort keeps its places while nobody disturbs it.
      if ((sirens -= dt) < 0) {
        sirens = 1.5;
        if (!stopped()) for (const g of guard) if (alive(g.u) && g.u.ai) g.u.ai.post = placeOn(rig, g.x, g.z);
      }
      if (b.time > air && !scrap) {
        air = Infinity;
        for (let i = 0; i < 2; i++) b.addVehicle(1, 'heli', { x: rig.x - 700 + i * 30, z: rig.z - 200 }, { sight: 2000, tag: 'air' });
        b.radio('Gunships from the west. Their transmitters still work, so somebody has heard the harvester call.');
      }
      if (halted === 'range' && !scrap) {
        b.settle('mine', 'failed');
        // Without guns it is only a very large tractor.
        if (lost === 2 || !tracks(b) || b.site('drive').done) {
          halted = 'drive';
          b.radio('Its guns are silent. The mine is still there, most of it.');
        } else if ((shelling -= dt) <= 0) {
          b.radio('The gate has come down. There is nobody left at the mine to talk to.');
          b.finish('lost');
        }
      }
      for (const u of b.hostiles('relief')) if (u.ai && !u.target) u.ai.seen = { x: b.player.mech.x, z: b.player.mech.z };
    },
  });
}

export const LONGHAUL: MissionDef = {
  id: 'longhaul', name: 'Long Haul', place: 'Verdigris, salt plain', type: 'Pursuit', biome: 'verdigris', threat: 4, pay: 4_600_000,
  brief: 'A salt harvester of ninety thousand tons crawls across the plain with siege guns on its deck. In eleven minutes it will have the mine in range, and everybody who is hiding there. It runs on four tracks, it has a ramp at its stern that a mech can walk up, and it has to cross one bridge. Choose.',
  goals: ['Catch the harvester', 'Stop it: tracks, drive control, or the bridge', 'Take its fuel, or blow it up', 'Get back to the mine', 'Bonus: stop it before the mine is under fire', 'Bonus: destroy both siege guns while it is moving'],
  echo: (c) => (c.masts === 'down' ? ['The transmitters are down: no air support for the convoy.'] : c.masts === 'listening' ? ['We listen to their network: the route and the escort are on your map, but the convoy can call for gunships.'] : []),
  start: START, heading: 0.44, wingman: null, seed: 34, size: 3456, ease: 0.5, route: [TRACK.point(FROM), TRACK.point(FROM + 700), { x: RIFT.x, z: RIFT.z }, HOME],
  flats: PLACES, roads: ROADS, works: LAND, buildings: BUILDINGS,
  script: longHaul,
};
