import type { Battle, MissionScript } from './battle';
import type { ChassisId, VehicleId } from './chassis';
import type { MissionDef } from './missions';
import { clock, drive, intact, post, staged, variant } from './stages';
import { alive } from './unit';
import { distance2d, type Vec2 } from './vec';

/** Places on the map of Timberline */
interface Places {
  village: Vec2;
  fork: Vec2;
  west: Vec2;
  east: Vec2;
  hq: Vec2;
}

/** Pilots who go with the player and take orders from above */
const LANCE: readonly { name: string; chassis: ChassisId; skill: number }[] = [
  { name: 'EMBER', chassis: 'rys', skill: 0.55 }, { name: 'ANVIL', chassis: 'sakal', skill: 0.55 }, { name: 'TALON', chassis: 'kondor', skill: 0.55 },
];

/** Seconds in which the second battery packs up once the first one has fallen */
const PACKING = 80;
/** Seconds for which the three positions have to be held */
const WATCH = 220;
/** How near somebody has to be to a position, and in how many seconds an undefended one is lost */
const POSITION = { reach: 85, fall: 40 } as const;

interface Position {
  id: string;
  name: string;
  at: Vec2;
  /** Where the enemy comes from */
  from: Vec2;
  /** 1 is firmly held, at 0 it is lost for good */
  grip: number;
}

function script({ village, fork, west, east, hq }: Places): MissionScript {
  const positions: Position[] = [
    { id: 'p-west', name: 'Western battery', at: { x: west.x + 10, z: west.z + 45 }, from: { x: -700, z: -330 }, grip: 1 },
    { id: 'p-fork', name: 'Crossroads', at: { x: fork.x, z: fork.z - 20 }, from: { x: 45, z: -400 }, grip: 1 },
    { id: 'p-east', name: 'Eastern battery', at: { x: east.x - 10, z: east.z + 45 }, from: { x: 720, z: -300 }, grip: 1 },
  ];
  const guns = (b: Battle, side: string) => b.hostiles(side).filter((u) => u.chassis.id === 'truck');
  const lost = () => positions.filter((p) => p.grip <= 0).length;
  let shells = 14;
  let packing = 0;
  let escaped = 0;
  let watch = WATCH;
  let wave = 0;

  /** The battery that nobody of the lance has been sent to */
  const alone = (b: Battle): Vec2 | null => {
    const left = [west, east].filter((p) => guns(b, p === west ? 'west' : 'east').length);
    const sent = (p: Vec2) => b.lance.roster(b).filter((u) => distance2d(b.lance.steps(u).at(-1)?.to ?? u.mech, p) < 150).length;
    return left.sort((p, q) => sent(p) - sent(q) || distance2d(b.player.mech, p) - distance2d(b.player.mech, q))[0] ?? null;
  };

  /** A few machines that want one of the positions */
  const send = (b: Battle, p: Position, kinds: (VehicleId | ChassisId)[]) => kinds.forEach((kind, i) => {
    const at = { x: p.from.x + (i % 2) * 18, z: p.from.z - (i >> 1) * 18 };
    const mech = kind === 'rys' || kind === 'sakal' || kind === 'kondor';
    const u = mech ? b.addMech(1, variant(kind), at, { skill: 0.4, sight: 260, tag: 'attack' }) : b.addVehicle(1, kind as VehicleId, at, { sight: 240, tag: 'attack' });
    post(u, { x: p.at.x + (i % 3) * 16 - 16, z: p.at.z - 6 });
  });
  const WAVES: readonly { at: number; send: readonly [position: number, ...kinds: (VehicleId | ChassisId)[]][] }[] = [
    { at: 30, send: [[1, 'tank', 'scout'], [0, 'tank']] },
    { at: 75, send: [[2, 'tank', 'tank', 'rys']] },
    { at: 120, send: [[0, 'sakal', 'tank'], [1, 'apc', 'tank']] },
    { at: 165, send: [[1, 'sakal', 'heli'], [2, 'apc', 'tank'], [0, 'scout', 'tank']] },
  ];

  return staged([
    {
      text: 'Silence both batteries at the same time', marker: alone,
      say: 'Two batteries, and one mech cannot be at both. Send your lance against one and take the other. Whichever is left alone will pack up and leave.',
      progress: (b) => (packing > 0 ? clock(PACKING - packing) : `${Number(!guns(b, 'west').length) + Number(!guns(b, 'east').length)}/2`),
      begin(b) {
        b.addObjective({ id: 'g-west', text: 'Western battery', marker: west });
        b.addObjective({ id: 'g-east', text: 'Eastern battery', marker: east });
      },
      update(b, dt) {
        const [w, e] = [guns(b, 'west'), guns(b, 'east')];
        if (!w.length) b.settle('g-west', 'done');
        if (!e.length) b.settle('g-east', 'done');
        if (!w.length !== !e.length) {
          if (packing === 0) b.radio('One battery is down. The other one is packing up. Hurry!');
          packing += dt;
        }
        shells -= dt;
        const all = [...w, ...e];
        if (shells > 0 || !all.length) return;
        shells = 11 + b.random() * 5;
        // Whoever keeps moving is safe.
        const { x, z } = b.player.mech;
        for (let i = 0; i < 4; i++) b.bombard({ x: x + (b.random() - 0.5) * 64, z: z + (b.random() - 0.5) * 64 }, all[0]!, 90 + i * 45);
      },
      done: (b) => !guns(b, 'west').length && !guns(b, 'east').length,
      missed: () => packing > PACKING,
      after(b) {
        const gone = [...guns(b, 'west'), ...guns(b, 'east')];
        b.settle('both', gone.length ? 'failed' : 'done');
        for (const side of ['west', 'east']) b.settle(`g-${side}`, guns(b, side).length ? 'failed' : 'done');
        if (!gone.length) return;
        // They turn up again in front of the headquarters.
        escaped = gone.length;
        b.units = b.units.filter((u) => !gone.includes(u));
        b.radio('They got away. You will meet those guns again at the headquarters.');
      },
    },
    {
      text: 'Hold the three positions', delay: 5,
      say: 'Now they want it all back. You have half a minute before they come. Three positions, four mechs. Put somebody on each of them and go where it burns. If two of them fall, we are finished here.',
      // The position that falls, or else the one that most of them are heading for
      marker(b) {
        const held = positions.filter((p) => p.grip > 0);
        const weak = [...held].sort((p, q) => p.grip - q.grip)[0];
        if (!weak || weak.grip < 0.99) return weak?.at ?? null;
        const near = (p: Position) => b.hostiles('attack').filter((u) => distance2d(u.mech, p.at) < 320).length;
        return (held.sort((p, q) => near(q) - near(p)).find(near) ?? positions[1]!).at;
      },
      progress: () => clock(watch),
      begin(b) {
        for (const p of positions) b.addObjective({ id: p.id, text: p.name, marker: p.at });
      },
      update(b, dt) {
        const next = WAVES[wave];
        if (next && WATCH - watch >= next.at) {
          wave++;
          for (const [i, ...kinds] of next.send) send(b, positions[i]!, kinds);
        }
        watch = Math.max(0, watch - dt);
        for (const p of positions) {
          if (p.grip <= 0) continue;
          // Guards of a battery who are still there do not take anything back, only those who come for it.
          const close = (team: 0 | 1) => b.units.some((u) => u.team === team && alive(u) && u.hologram === null && (team === 0 || u.tag === 'attack') && distance2d(u.mech, p.at) < POSITION.reach);
          const friend = close(0);
          const before = p.grip;
          if (close(1) && !friend) p.grip -= dt / POSITION.fall;
          else if (friend) p.grip = Math.min(1, p.grip + dt / (POSITION.fall * 1.5));
          b.objective(p.id).progress = `${Math.max(0, Math.round(p.grip * 100))} %`;
          if (before === 1 && p.grip < 1) b.report({ type: 'notice', text: 'A POSITION IS FALLING' });
          if (p.grip > 0) continue;
          b.settle(p.id, 'failed');
          b.settle('all', 'failed');
          if (lost() < 2) b.radio('We have lost a position. Not another one!');
          else {
            b.radio('Two positions are gone. Fall back, it is over.');
            b.finish('lost');
          }
        }
      },
      done: (b) => b.phase === 'fighting' && watch <= 0,
      after(b) {
        for (const p of positions) if (p.grip > 0) b.settle(p.id, 'done');
        b.settle('all', lost() ? 'failed' : 'done');
        // Whoever is left breaks off and goes back where they came from.
        for (const u of b.hostiles('attack')) post(u, [...positions].sort((p, q) => distance2d(p.from, u.mech) - distance2d(q.from, u.mech))[0]!.from);
        for (let i = 0; i < escaped; i++) b.addVehicle(1, 'truck', { x: hq.x - 20 + i * 24, z: hq.z + 20 }, { sight: 330 });
      },
    },
    {
      text: 'Destroy the headquarters', delay: 4, marker: hq,
      say: 'They have nothing left to send. The turrets of the headquarters look down the road, so do not all come from there. Strike from two sides.',
      progress: (b) => `${3 - intact(b, 'hq').length}/3`,
      done: (b) => intact(b, 'hq').length === 0,
    },
  ], {
    mend: 0.5,
    start(b) {
      LANCE.forEach(({ name, chassis, skill }, i) => {
        const { x, z } = b.player.mech;
        const u = b.addMech(0, { ...variant(chassis), paint: 1 }, { x: x + [-26, 26, 0][i]!, z: z + [8, 8, 30][i]! }, { skill, name });
        u.ai!.leader = b.player;
        u.mech.heading = 0;
      });
      b.addObjective({ id: 'both', text: 'Let neither battery escape', bonus: true });
      b.addObjective({ id: 'all', text: 'Lose no position', bonus: true });
      for (const [tag, p] of [['west', west], ['east', east]] as const) {
        for (const dx of [-14, 14]) b.addVehicle(1, 'truck', { x: p.x + dx, z: p.z - 8 }, { tag, sight: 330 });
        b.addVehicle(1, 'turret', { x: p.x, z: p.z + 24 });
        b.addVehicle(1, 'tank', { x: p.x + 30, z: p.z + 34 }, { sight: 280 });
        for (const dx of [-18, 18]) b.addSquad(1, { x: p.x + dx, z: p.z + 12 });
      }
      b.addVehicle(1, 'tank', { x: village.x + 10, z: village.z - 25 }, { sight: 260 });
      b.addSquad(1, village);
      drive(b.addVehicle(1, 'scout', fork, { sight: 260 }), [fork, village], 0.45);
      const boss = b.addMech(1, variant('kolos', { la2: null }, 0.6), { x: hq.x, z: hq.z + 40 }, { skill: 0.35, tag: 'boss', sight: 200 });
      post(boss, { x: hq.x, z: hq.z + 40 });
      for (const x of [-45, 40]) b.addVehicle(1, 'turret', { x: hq.x + x, z: hq.z + 65 });
      for (const [x, z] of [[-30, 60], [30, 75]] as const) b.addSquad(1, { x: hq.x + x, z: hq.z + z });
    },
  });
}

export const divided = (map: MissionDef, places: Places): MissionDef => ({
  ...map, id: 'divided', name: 'Divided Front', type: 'Command', place: 'Forest, morning', threat: 3, pay: 4_200_000, wingman: null, lance: LANCE,
  brief: 'The land of Timberline once more, but this time you lead a lance of three mechs and not a company. D-pad left opens the view from above, where you tell each of them where to go, whom to attack and from which side. The enemy is in several places at once, and so must you be.',
  goals: ['Silence both batteries at the same time', 'Hold three positions', 'Destroy the headquarters', 'Bonus: let neither battery escape, lose no position'],
  route: [places.west, places.fork, places.hq], script: () => script(places),
});
