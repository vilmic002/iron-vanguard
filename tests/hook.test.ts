import { expect, it } from 'vitest';
import { Arena, type BuildingSpec, type Pool } from '../src/sim/arena';
import { Battle, NO_INPUT, type PlayerInput } from '../src/sim/battle';
import { freeze, weather } from '../src/sim/hazards';
import { defaultLoadout, type Loadout } from '../src/sim/loadout';
import { Terrain, type Flat } from '../src/sim/terrain';
import { alive, centre } from '../src/sim/unit';
import { distance2d } from '../src/sim/vec';
import { WEAPONS } from '../src/sim/weapons';
import type { Works } from '../src/sim/works';
import { idle, run } from './helpers';

const FLOOR = 10;
/** A level field; `shape` can cut something into it. */
function field(buildings: BuildingSpec[] = [], o: { shape?: Works['shape']; pools?: Pool[]; loadout?: Loadout; start?: { x: number; z: number } } = {}): Battle {
  const flats: Flat[] = [{ x: 0, z: 0, radius: 420, level: FLOOR }];
  const terrain = new Terrain('desert', 3, flats, [], 1152, o.shape ? { rooms: [], mouth: 0, shape: o.shape } : null);
  const b = new Battle({ arena: new Arena(terrain, buildings, null, [], o.pools), loadout: o.loadout ?? defaultLoadout('kondor'), start: o.start ?? { x: 0, z: 0 }, heading: 0, script: idle, enemyPower: 1, seed: 2 });
  b.fauna.herds.length = 0;
  return b;
}
const go = (throttle: number, turn = 0): PlayerInput => ({ ...NO_INPUT, controls: { ...NO_INPUT.controls, throttle, turn } });
const texts = (events: ReturnType<typeof run>) => events.flatMap((e) => (e.type === 'notice' || e.type === 'denied' ? [e.text] : []));

/** Aim by hand and fire the cable. */
function shoot(b: Battle, at: { x: number; y: number; z: number }): void {
  const { mech, chassis } = b.player;
  mech.torsoYaw = Math.atan2(mech.x - at.x, mech.z - at.z) - mech.heading;
  mech.torsoPitch = Math.atan2(at.y - mech.y - chassis.hip - chassis.eye.y, distance2d(mech, at));
  run(b, NO_INPUT, 0.05);
  b.hook.use(b);
}

it('a block follows on the cable, holds a plate down and keeps its door open', () => {
  const b = field([{ kind: 'block', x: 0, z: -50 }, { kind: 'plate', x: 0, z: 26 }, { kind: 'door', x: 120, z: 0, tag: 'way' }]);
  const [block, plate, door] = b.arena.buildings as [never, never, never] as unknown as typeof b.arena.buildings;
  b.plates.push({ building: plate!, door: 'way', down: false });
  shoot(b, { x: 0, y: FLOOR + 5, z: -44 });
  run(b, NO_INPUT, 1);
  expect(b.hook.work).toBe('drag');
  for (let i = 0; i < 90 && block!.z < 25; i++) run(b, go(-1), 0.5);
  expect(Math.abs(block!.z - 26)).toBeLessThan(6);
  b.hook.use(b);
  expect(b.hook.work).toBeNull();
  run(b, NO_INPUT, 0.5);
  expect(door!.open).toBe(true);
});

it('a block fills a pit, and its top becomes the way across', () => {
  const pit: Works['shape'] = (_x, z, h) => (z < -80 && z > -96 ? h - 9 : h);
  const b = field([{ kind: 'block', x: 0, z: -40 }], { shape: pit });
  const block = b.arena.buildings[0]!;
  Object.assign(block, { z: -88, y: FLOOR + 1 });
  b.arena.sort(block);
  b.hook.block = block;
  (b.hook as unknown as { dropping: Map<unknown, number> }).dropping.set(block, 0);
  run(b, NO_INPUT, 2);
  expect(block.y).toBeCloseTo(FLOOR - 9, 0);
  expect(block.bridge).toBe(true);
  expect(b.arena.footing(0, -88)).toBeCloseTo(FLOOR, 0);
});

it('hauls the mech up a cliff', () => {
  const cliff: Works['shape'] = (_x, z, h) => (z < -60 ? h + 30 : h);
  const b = field([], { shape: cliff });
  shoot(b, { x: 0, y: FLOOR + 27, z: -62 });
  run(b, NO_INPUT, 5);
  expect(b.player.mech.y).toBeGreaterThan(FLOOR + 28);
  expect(b.player.mech.airborne).toBe(false);
});

it('a derrick falls across a gorge and carries mechs', () => {
  const gorge: Works['shape'] = (_x, z, h) => (z < -60 && z > -120 ? h - 70 : h);
  const b = field([{ kind: 'derrick', x: 0, z: -46, falls: 0 }, { kind: 'crates', x: 200, z: 0 }], { shape: gorge, start: { x: 60, z: 0 } });
  expect(b.arena.pathHeading('t', { x: 0, z: 0 }, { x: 0, z: -200 }, 0)).toBeDefined();
  shoot(b, { x: 2, y: FLOOR + 40, z: -44 });
  const said = texts(run(b, NO_INPUT, 6));
  expect(said).toContain('IT IS COMING DOWN');
  const d = b.arena.buildings[0]!;
  expect([d.bridge, d.dead]).toEqual([true, false]);
  Object.assign(b.player.mech, { x: 0, z: -30, heading: 0, torsoYaw: 0, y: FLOOR });
  run(b, go(1), 9);
  expect(b.player.mech.z).toBeLessThan(-125);
  expect(b.player.mech.y).toBeGreaterThan(FLOOR - 2);
});

it('tears the head off a turret, pulls light machines close and helicopters down', () => {
  const b = field();
  const turret = b.addVehicle(1, 'turret', { x: 0, z: -80 });
  shoot(b, centre(turret));
  run(b, NO_INPUT, 2.5);
  expect(turret.disabled).toBe(true);
  run(b, NO_INPUT, 5);
  const tank = b.addVehicle(1, 'tank', { x: 60, z: -60 });
  tank.shutdown = true;
  tank.heat = tank.heatCap * 9;
  shoot(b, centre(tank));
  run(b, NO_INPUT, 4);
  expect(distance2d(tank.mech, b.player.mech)).toBeLessThan(26);
  run(b, NO_INPUT, 4);
  const heli = b.addVehicle(1, 'heli', { x: -40, z: -60 });
  heli.stagger = 99;
  heli.mech.y = FLOOR + 20;
  shoot(b, centre(heli));
  run(b, NO_INPUT, 3);
  expect(alive(heli)).toBe(false);
});

it('a sneaking mech climbs a wall and stands on its top', () => {
  const b = field([{ kind: 'rampart', x: 0, z: -40 }]);
  b.toggleSilent();
  const said = texts(run(b, go(1), 14));
  expect(said).toContain('CLIMBING');
  expect(b.player.mech.y).toBeGreaterThanOrEqual(FLOOR);
  // Over the rampart to the other side
  expect(b.player.mech.z).toBeLessThan(-34);
});

it('water slows, drowns whoever stands too deep, and falls to its goal', () => {
  const pool: Pool = { id: 'p', west: -200, east: 200, north: -200, south: 200, kind: 'water', level: FLOOR + 14, goal: FLOOR + 14, rate: 2 };
  const b = field([], { pools: [pool] });
  const before = b.player.sections.ct!.armor;
  run(b, NO_INPUT, 12);
  expect(b.player.sections.ct!.armor).toBeLessThan(before);
  b.arena.pools[0]!.goal = FLOOR + 3;
  run(b, NO_INPUT, 6);
  expect(b.arena.pools[0]!.level).toBe(FLOOR + 3);
  expect(b.player.drowning).toBeLessThan(7);
});

it('ice carries a mech over water', () => {
  const pit: Works['shape'] = (_x, z, h) => (z < -40 && z > -120 ? h - 30 : h);
  const pool: Pool = { id: 'p', west: -200, east: 200, north: -120, south: -40, kind: 'water', level: FLOOR, goal: FLOOR, rate: 1 };
  const b = field([], { shape: pit, pools: [pool] });
  for (let z = -40; z > -120; z -= 8) freeze(b, { x: 0, y: FLOOR + 6, z: z + 6 }, { x: 0, y: -0.707, z: -0.707 }, 60);
  expect(b.floes.length).toBeGreaterThan(5);
  run(b, go(0.8), 7);
  expect(b.player.mech.y).toBeGreaterThan(FLOOR - 3);
  expect(b.player.mech.z).toBeLessThan(-60);
});

it('engineers get off, work, and come back aboard', () => {
  const b = field();
  const crew = b.addCrew();
  const site = b.addSite('a', 'CHARGE', { x: 30, z: -40 }, 4);
  expect(crew.next(b)).toBe('work');
  b.orderNext();
  run(b, NO_INPUT, 26);
  expect(site.done).toBe(true);
  run(b, NO_INPUT, 14);
  expect(crew.aboard).toBe(true);
  expect(crew.count).toBe(6);
});

it('a storm hides what is far away', () => {
  const b = field();
  b.weather = weather({ wait: 1, sight: 100 });
  run(b, NO_INPUT, 9);
  expect(b.weather.force).toBe(1);
  const p = b.player.mech;
  expect(b.arena.clear({ x: p.x, y: p.y + 9, z: p.z }, { x: p.x, y: p.y + 9, z: p.z - 160 })).toBe(false);
});

it('a bunker opens up to breaching rounds only', () => {
  const hit = (ammo: 'standard' | 'breaching') => {
    const b = field();
    const box = b.addVehicle(1, 'pillbox', { x: 0, z: -90 });
    box.shutdown = true;
    box.heat = 1e6;
    b.ammo = ammo;
    const full = box.sections.ct!.armor + box.sections.ct!.core;
    b.explode('cannonH', { ...WEAPONS.cannonH, blast: 0 }, { x: 0, y: 0, z: 0 }, b.player);
    for (let i = 0; i < 700; i++) {
      const m = b.player.mounts.find((x) => x.spec.shot === 'rocket' || x.spec.shot === 'shell');
      if (m && m.cooldown <= 0) (b as unknown as { trigger(u: unknown, m: unknown): void }).trigger(b.player, m);
      b.player.mech.torsoPitch = -0.05;
      b.player.heat = 0;
      b.step(NO_INPUT, 1 / 60);
    }
    return full - box.sections.ct!.armor - box.sections.ct!.core;
  };
  const [plain, breach] = [hit('standard'), hit('breaching')];
  expect(breach).toBeGreaterThan(plain * 1.8);
});
