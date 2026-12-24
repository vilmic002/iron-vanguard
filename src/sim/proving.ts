import type { BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import { VEHICLES, type ChassisId, type VehicleId } from './chassis';
import { standing } from './infantry';
import type { Field } from './minefield';
import type { MissionDef } from './missions';
import { HUNTER } from './stealth';
import { at, drive, hunter, near, plates, post, variant } from './stages';
import { alive, type Unit } from './unit';
import { clamp, distance2d, type Vec2 } from './vec';
import type { Works } from './works';

/**
 * The proving ground: a station for each thing that has to be tried by hand. Everybody sleeps until the player comes
 * to his station, and whoever is left behind stands in his place again. What a task asks for depends on the mech.
 */

const LEVEL = 10;
/** A rock with sheer walls and a ramp behind it, and a gorge with a way out at its western end */
const ROCK = { west: -66, east: 66, south: -66, north: -150, ramp: -252, high: 36 };
const GORGE = { west: -390, flat: -290, east: -170, south: -50, north: -110, deep: 40 };
const shape: Works['shape'] = (x, z, h) => {
  if (x > ROCK.west && x < ROCK.east && z < ROCK.south && z > ROCK.ramp) return LEVEL + ROCK.high * clamp((z - ROCK.ramp) / (ROCK.north - ROCK.ramp), 0, 1);
  if (x > GORGE.west && x < GORGE.east && z < GORGE.south && z > GORGE.north) return LEVEL - GORGE.deep * clamp((x - GORGE.west) / (GORGE.flat - GORGE.west), 0, 1);
  return h;
};

const INFANTRY = 'proving-infantry';
/** The pressure plate of the yard */
const PLATE = { x: -150, z: 112 };
const POST = { x: 0, z: -480 };
const MINES: Field = { x: -330, z: 110, yaw: 0, long: 40, wide: 60 };

interface Guest extends Vec2 {
  kind: VehicleId | ChassisId;
  /** How far it sees while its station is awake; without it, it is only a target */
  sight?: number;
  way?: Vec2[];
  name?: string;
  cloak?: boolean;
}
/** What has to be remembered from one step to the next */
interface Memory {
  /** Greatest height while the mech was hanging on the cable */
  high: number;
  /** How many mines lay there */
  mines: number;
}
interface Task {
  how: string;
  done(b: Battle, own: readonly Unit[], was: Memory): boolean;
  /** Only for some mechs */
  when?(u: Unit): boolean;
}
interface Station extends Vec2 {
  name: string;
  /** Within this distance it is awake, and 60 m farther away it goes back to sleep */
  radius: number;
  guests?: Guest[];
  squads?: Vec2[];
  /** Tag of its squads; they are there only while it is awake */
  tag?: string;
  /** They know that the player has come and fight at once, instead of having to notice him */
  hot?: boolean;
  tasks: Task[];
}

const laid = (b: Battle) => b.mines.filter((m) => m.team === 1).length;
const tons = (u: Unit) => u.chassis.tons;
const winch = (u: Unit) => tons(u) <= 70;
const claws = (u: Unit) => tons(u) <= 50;
const jumps = (u: Unit) => tons(u) <= 30;
const dead = (b: Battle, tag: string) => b.arena.buildings.some((x) => x.tag === tag && x.dead);
const onRock = ({ player: { mech: m } }: Battle) => !m.airborne && m.hang === null && m.y > LEVEL + ROCK.high - 4 && Math.abs(m.x) < ROCK.east && m.z < ROCK.south && m.z > ROCK.north;

const STATIONS: readonly Station[] = [
  {
    name: 'Cable: the rock', x: 0, z: 10, radius: 120,
    tasks: [
      { how: 'Hold RB and choose CABLE. Aim at the rock face, press D-pad ↓. The cable hangs loose; left stick forward pulls you to the rock.', when: winch, done: (b) => b.player.mech.hang !== null },
      { how: 'While you hang, the left stick moves you up and down. Go down 5 m.', when: winch, done: (b, _, was) => b.player.mech.hang !== null && was.high - b.player.mech.y > 5 },
      { how: 'Let go (D-pad ↓), step back, aim at most 6 m under the edge and keep pulling: up the wall and over it.', when: winch, done: onRock },
      { how: 'Hold RB, choose CABLE and aim at the rock: this mech is too heavy, and the display says so.', when: (u) => !winch(u), done: (b) => b.tool === 'hook' && b.hook.offer(b) === 'TOO HEAVY' },
    ],
  },
  {
    name: 'Cable: the gorge', x: -255, z: -10, radius: 105,
    tasks: [
      { how: 'Fire the cable at the far edge of the gorge and run off this side with the left stick forward. You swing.', when: winch, done: (b) => b.hook.work === 'rope' && b.player.mech.airborne && b.player.mech.y < LEVEL - 3 },
      { how: 'Keep pulling until your feet hit the far wall. If you do not pull, you hit it lower and hurt your legs.', when: winch, done: (b) => b.player.mech.hang !== null && b.player.mech.z < GORGE.north + 20 && b.player.mech.y < LEVEL },
      { how: 'This mech is too heavy to swing. Pull the derrick down instead: it becomes a bridge.', when: (u) => !winch(u), done: (b) => b.arena.buildings.some((x) => x.kind === 'derrick' && x.bridge) },
    ],
  },
  {
    name: 'Cable: the yard', x: -130, z: 85, radius: 110,
    guests: [{ kind: 'turret', x: -112, z: -72 }, { kind: 'tank', x: -92, z: 62 }, { kind: 'heli', x: -128, z: 20, way: [{ x: -108, z: 10 }, { x: -146, z: 10 }] }],
    tasks: [
      { how: 'Fire the cable at the steel block and walk backwards, onto the plate. Hit a corner: it turns. Hit it high: it digs in.', done: (b) => b.plates.some((x) => x.down) },
      { how: 'Fire the cable at the upper part of a comms tower and wait: it tips over. Too low, and it only trembles.', done: (b) => dead(b, 'pull') },
      { how: 'The derrick stands at the gorge. Pull it down: it falls across and becomes a bridge.', done: (b) => b.arena.buildings.some((x) => x.kind === 'derrick' && x.bridge) },
      { how: 'Fire the cable at the tank: it is dragged to you.', done: (b) => b.hook.work === 'yank' && b.hook.prey?.chassis.kind !== 'air' },
      { how: 'Fire the cable at the turret: its head comes off.', done: (_, own) => own[0]!.disabled || !alive(own[0]!) },
      { how: 'Fire the cable at the helicopter.', done: (b, own) => !alive(own[2]!) || (b.hook.work === 'yank' && b.hook.prey === own[2]) },
    ],
  },
  {
    name: 'Climb and jump', x: 145, z: 95, radius: 110,
    guests: [{ kind: 'tank', x: 150, z: 22 }, { kind: 'truck', x: 80, z: -90 }, { kind: 'tank', x: 80, z: -120 }],
    tasks: [
      { how: 'Walk against the high wall and keep pushing: the mech takes hold of it and climbs.', when: claws, done: (b) => b.player.mech.cling !== null },
      { how: 'Climb over the top of the wall and stand on it.', when: claws, done: (b) => !b.player.mech.airborne && b.player.mech.cling === null && b.player.mech.hang === null && b.player.mech.y > LEVEL + 15 && b.arena.buildings.some((x) => x.tag === 'wall' && distance2d(x, b.player.mech) < x.w / 2 + 4) },
      { how: 'Press A to jump onto the shed, the containers or the barracks.', when: jumps, done: (b) => !b.player.mech.airborne && b.player.mech.cling === null && b.arena.buildings.some((x) => x.tag === 'step' && b.player.mech.y > x.y + x.h - 1 && distance2d(x, b.player.mech) < x.w / 2 + 2) },
      { how: 'Land on a tank from above. Two more stand below the eastern edge of the rock: the higher the fall, the harder the blow.', done: (b, own) => own.some((u) => u.stagger > 1.5 && distance2d(u.mech, b.player.mech) < 16) },
    ],
  },
  {
    name: 'Mines and bombs', x: -330, z: 190, radius: 150,
    tasks: [
      { how: 'Mines lie under the scrub to the north. Thermal vision (View) and a scan show them; the eye finds loose earth from near.', done: (b) => b.mines.some((m) => m.team === 1 && distance2d(m, b.player.mech) < 60) },
      { how: 'Shoot a mine from a distance. Under your feet, one takes most of the armor of a leg.', done: (b, _, was) => laid(b) < was.mines },
      { how: 'Hold D-pad ↓ and draw an air strike over the houses. The view from above says what will fall, and what the rest will lose.', done: (b) => dead(b, 'house') },
      { how: 'Fire at the bunker behind the houses with every weapon: each of them leaves a mark of its own.', done: (b) => b.arena.buildings.some((x) => x.tag === 'butt' && x.hp < x.maxHp) },
    ],
  },
  {
    name: 'Infantry', x: 370, z: 90, radius: 170, tag: INFANTRY, hot: true,
    squads: [{ x: 350, z: 60 }, { x: 395, z: 40 }, { x: 410, z: 100 }],
    tasks: [
      { how: 'Wait until a squad takes aim: a thin line shows where from. Step aside before it fires.', done: (b) => b.infantry.of(1).some((q) => q.aim > 0 && q.target?.player) },
      { how: 'Beat two squads. They run for cover; a flamethrower burns everybody in its cone.', done: (b) => b.infantry.squads.filter((q) => q.tag === INFANTRY && standing(q) <= 2).length >= 2 },
    ],
  },
  {
    name: 'Outpost: stealth', ...POST, radius: 390, tag: 'proving-outpost',
    guests: [
      { kind: 'sakal', x: 0, z: -500, sight: 260 }, { kind: 'tank', x: -60, z: -470, sight: 230 }, { kind: 'scout', x: 60, z: -430, sight: 230, way: [{ x: 90, z: -420 }, { x: -90, z: -420 }] },
      { kind: 'truck', x: 42, z: -520 },
    ],
    squads: [{ x: 20, z: -455 }],
    tasks: [
      { how: 'From the top of the rock, hit a guard once and stay hidden: it looks to where the shot came from, then goes there.', done: (_, own) => own.some((u) => alive(u) && u.ai !== null && u.ai.shock > 0 && u.ai.from !== null) },
      { how: 'Blow up the fuel or the truck from afar and watch who comes to look.', done: (b, own) => dead(b, 'lure') || !alive(own[3]!) },
      { how: 'Walk slowly from cover to cover and stand between the houses of the outpost while nobody fights you.', done: (b, own) => near(b, POST, 55) && own.every((u) => u.target === null) },
    ],
  },
  {
    name: 'Hunter in a cloak', x: 0, z: 430, radius: 170, hot: true,
    guests: [{ kind: 'lelek', x: 10, z: 520, sight: HUNTER, name: 'Hunter', cloak: true }],
    tasks: [
      { how: 'Select the hunter with X. It runs at you with a blade, then cloaks and slips away; the lock breaks, and thermal vision (View) may help.', done: (_, own) => (own[0]!.devices.cloak?.active ?? 0) > 0 },
      { how: 'Destroy it. It has to drop the cloak before it fires.', done: (_, own) => !alive(own[0]!) },
    ],
  },
];

const BUILT: BuildingSpec[] = [
  at('hangar', -58, 200), at('hangar', 58, 200),
  // The yard: a gate that a plate opens, towers to pull down, and a derrick at the gorge
  at('block', -150, 45), at('plate', PLATE.x, PLATE.z, { tag: 'plate:way' }), at('door', -215, 100, { turned: true, tall: 0.65, tag: 'way' }), at('rampart', -215, 58, { turned: true }), at('rampart', -215, 142, { turned: true }),
  at('comms', -185, 0, { tag: 'pull' }), at('comms', -98, -18, { tag: 'pull' }), at('derrick', -250, -34, { falls: 0 }),
  // Walls for claws, and steps for jumps
  at('rampart', 110, 38, { tag: 'wall' }), at('rampart', 158, 38, { tag: 'wall' }), at('bastion', 197, 38, { tag: 'wall' }), at('shed', 90, 80, { wide: 2, tag: 'step' }), at('crates', 122, 76, { wide: 1.4, tall: 0.85, tag: 'step' }), at('barracks', 205, 100, { turned: true, tall: 0.7, tag: 'step' }),
  // Houses to bomb, and a bunker to shoot at
  at('barracks', -352, 34, { team: 1, tag: 'house' }), at('barracks', -308, 34, { team: 1, tag: 'house' }), at('shed', -330, 52, { team: 1, tag: 'house' }), at('bunker', -330, -8, { team: 1, tag: 'butt', hp: 4000 }),
  // Cover for people on foot
  at('barracks', 350, 34), at('crates', 385, 62), at('crates', 330, 78, { turned: true }), at('shed', 412, 72), at('ruin', 425, 125, { wide: 0.6, tall: 0.5, turned: true }),
  // The outpost, and cover on the way to it
  at('rampart', -50, -555, { team: 1 }), at('rampart', 0, -555, { team: 1 }), at('rampart', 50, -555, { team: 1 }), at('barracks', -28, -512, { team: 1 }), at('barracks', 34, -474, { team: 1, turned: true }), at('comms', -78, -520, { team: 1, tall: 0.7 }),
  at('fuel', 72, -505, { team: 1, tag: 'lure' }), at('fuel', 88, -494, { team: 1, tag: 'lure' }), at('crates', -34, -448), at('crates', 8, -440, { turned: true }),
  at('crates', -30, -330), at('ruin', 45, -345, { wide: 0.6, tall: 0.4 }), at('barracks', -85, -375), at('crates', 85, -385), at('shed', -20, -392),
  // Where the hunter waits
  at('ruin', -55, 470, { wide: 0.7, tall: 0.6 }), at('ruin', 70, 505, { wide: 0.7, tall: 0.6, turned: true }), at('crates', 5, 450), at('barracks', -20, 540),
];

function proving(): MissionScript {
  const stands = STATIONS.map((s, i) => ({ s, id: `station${i}`, own: [] as Unit[], awake: false, open: [] as Task[], all: 0 }));
  type Stand = (typeof stands)[number];
  const was: Memory = { high: -Infinity, mines: 0 };
  let here: Stand | null = null;
  let how = '';
  /** Seconds since somebody last fought the player */
  let calm = 0;
  /** For how many seconds each target has been out of use */
  const gone = new Map<Unit, number>();

  /** Everybody of a station in his place, asleep; whoever was there before is cleared away without a wreck. */
  const people = (b: Battle, st: Stand) => {
    for (const u of st.own) u.deadFor = 999;
    st.own = (st.s.guests ?? []).map((g) => guest(b, g));
    if (st.s.tag) b.infantry.squads = b.infantry.squads.filter((q) => q.tag !== st.s.tag);
  };
  const wake = (b: Battle, st: Stand, on: boolean) => {
    st.awake = on;
    if (!on) return people(b, st);
    b.alarm = 0;
    st.s.guests?.forEach((g, i) => (st.own[i]!.ai!.sight = g.sight ?? 0));
    for (const p of st.s.squads ?? []) b.addSquad(1, p, { tag: st.s.tag });
  };
  /** A mere target comes back while the player is still there, as soon as he is not standing on its place. */
  const restore = (b: Battle, st: Stand, dt: number) => {
    st.s.guests?.forEach((g, i) => {
      const u = st.own[i]!;
      if (g.sight || (alive(u) && !u.disabled)) return;
      const t = (gone.get(u) ?? 0) + dt;
      gone.set(u, t);
      if (t < 12 || near(b, g, 20)) return;
      gone.delete(u);
      u.deadFor = 999;
      st.own[i] = guest(b, g);
    });
  };
  const guest = (b: Battle, g: Guest): Unit => {
    const u = g.kind in VEHICLES
      ? b.addVehicle(1, g.kind as VehicleId, g, { sight: 0 })
      : b.addMech(1, g.cloak ? hunter() : variant(g.kind as ChassisId), g, { sight: 0, skill: g.cloak ? 0.55 : 0.35, name: g.name });
    if (g.way) drive(u, g.way, 0.3);
    else post(u, g);
    return u;
  };
  const mine = (b: Battle) => {
    b.mines = b.mines.filter((m) => m.team === 0);
    b.fields.lay(b, MINES);
    was.mines = laid(b);
  };
  /** The line under the main goal: what to try next at this station */
  const guide = (b: Battle) => {
    const main = b.objective('main');
    main.text = here ? here.s.name : 'Walk to a station';
    main.how = how = here ? (here.open[0]?.how ?? 'You have tried everything here. Pause and press A on your mech to build it all up again.') : 'Their names stand above them. Hold View for the list of what can be tried.';
    main.progress = here ? `${here.all - here.open.length}/${here.all}` : '';
  };

  return {
    start(b) {
      b.guarded = true;
      b.sparring = true;
      b.safe = true;
      // Every mech has an air strike here, on the button for support. The loadout itself belongs to the player.
      const { loadout } = b.player;
      if (loadout) b.player.loadout = { ...loadout, tools: ['strike', ...loadout.tools.filter((k) => k !== 'strike')] };
      b.fauna.herds.length = 0;
      plates(b);
      mine(b);
      b.addObjective({ id: 'main', text: 'Walk to a station', step: 1, steps: 1 });
      for (const st of stands) {
        st.open = st.s.tasks.filter((k) => !k.when || k.when(b.player));
        st.all = st.open.length;
        people(b, st);
        b.addObjective({ id: st.id, text: st.s.name, label: st.s.name, how: st.open[0]!.how, marker: { x: st.s.x, z: st.s.z }, progress: `0/${st.all}`, bonus: true });
      }
      guide(b);
    },
    update(b, dt) {
      const p = b.player;
      const m = p.mech;
      was.high = m.hang === null ? -Infinity : Math.max(was.high, m.y);
      let best: Stand | null = null;
      for (const st of stands) {
        const d = distance2d(st.s, m) - st.s.radius;
        if (d < 0 !== st.awake && (d < 0 || d > 60)) wake(b, st, d < 0);
        if (d < 0 && (!best || d / st.s.radius < (distance2d(best.s, m) - best.s.radius) / best.s.radius)) best = st;
        restore(b, st, dt);
        if (st.awake && st.s.hot) for (const q of b.infantry.squads) if (q.tag === st.s.tag) Object.assign(q, { notice: 1, told: true });
        const done = st.open.filter((k) => k.done(b, st.own, was));
        if (!done.length) continue;
        st.open = st.open.filter((k) => !done.includes(k));
        const o = b.objective(st.id);
        o.progress = `${st.all - st.open.length}/${st.all}`;
        if (st.open.length) o.how = st.open[0]!.how;
        else b.settle(st.id, 'done');
        b.report({ type: 'notice', text: st.open.length ? 'DONE, ON TO THE NEXT' : 'STATION COMPLETE' });
        for (const k of done) b.journal.push({ at: b.time, text: `${st.s.name}: ${st.all - st.open.length}/${st.all}. ${k.how}`, from: 'note' });
      }
      const before = how;
      if (best !== here) {
        // Whoever stands there needs no marker any more.
        for (const st of stands) b.objective(st.id).marker = st === best ? null : { x: st.s.x, z: st.s.z };
        here = best;
        guide(b);
        if (here) b.report({ type: 'stage', step: stands.indexOf(here) + 1, steps: stands.length, text: here.s.name, how });
      } else {
        guide(b);
        if (here && how !== before) b.report({ type: 'hint', text: how });
      }

      // Nothing here ends the visit or runs out.
      const fought = b.units.some((u) => u.team === 1 && alive(u) && u.target === p) || b.infantry.of(1).some((q) => q.target === p);
      calm = fought ? 0 : calm + dt;
      for (const part of Object.values(p.sections)) {
        part.core = Math.min(part.maxCore, part.core + part.maxCore * dt * 0.25);
        if (calm > 4) part.armor = Math.min(part.maxArmor, part.armor + part.maxArmor * dt * 0.25);
      }
      p.coolant = Math.min(p.modules.includes('coolant') ? 2 : 1, p.coolant + dt * 0.1);
      b.kit.supportTimer += dt * 8;
      b.kit.special = Math.min(1, b.kit.special + dt * 0.1);
      for (const d of Object.values(p.devices)) if (d.active <= 0) d.charge = Math.min(1, d.charge + dt * 0.15);
      if (laid(b) < 6 && distance2d(MINES, m) > 260) mine(b);
    },
  };
}

export const PROVING: MissionDef = {
  id: 'proving', name: 'Proving ground', place: 'Desert, eight stations', type: 'Training', biome: 'desert', threat: 0, pay: 0,
  brief: 'Eight stations for what has to be tried by hand. Each one tells you what to do and ticks it off. Nobody moves until you come to his station, and you cannot be destroyed. Pause to change your mech or to build everything up again.',
  goals: ['Cable: the rock, the gorge and the yard', ...STATIONS.slice(3).map((s) => s.name)],
  start: { x: 0, z: 118 }, heading: 0, wingman: null, squad: 0, seed: 21, size: 1440, ease: 0.6, route: STATIONS.map(({ x, z }) => ({ x, z })),
  flats: [{ x: 0, z: 0, radius: 420, level: LEVEL }, { x: 0, z: POST.z, radius: 190, level: LEVEL }, { x: 0, z: 460, radius: 170, level: LEVEL }], roads: [],
  works: { rooms: [], mouth: 0, shape }, buildings: BUILT,
  script: proving,
};
