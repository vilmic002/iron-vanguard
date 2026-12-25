import { expect, it } from 'vitest';
import type { Pool } from '../src/sim/arena';
import { NO_INPUT } from '../src/sim/battle';
import { freeze, weather } from '../src/sim/hazards';
import { defaultLoadout } from '../src/sim/loadout';
import { alive, centre } from '../src/sim/unit';
import { distance2d } from '../src/sim/vec';
import { WEAPONS } from '../src/sim/weapons';
import type { Works } from '../src/sim/works';
import { FLOOR, field, go, shoot, texts } from './field';
import { missionBattle, run } from './helpers';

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

it('a block moves only while it is pulled, and past the plate as well', () => {
  const b = field([{ kind: 'block', x: 0, z: -40 }, { kind: 'plate', x: 0, z: 0 }], { start: { x: 0, z: 30 } });
  const block = b.arena.buildings[0]!;
  shoot(b, { x: 0, y: FLOOR + 3, z: -34 });
  run(b, NO_INPUT, 6);
  expect(b.hook.work).toBe('drag');
  expect(block.z).toBe(-40);
  expect(b.hook.slack(b.player)).toBeGreaterThan(0.5);
  for (let i = 0; i < 80 && block.z < 30; i++) run(b, go(-1), 0.5);
  expect(block.z).toBeGreaterThan(29);
  run(b, NO_INPUT, 1);
  const { z } = block;
  run(b, NO_INPUT, 3);
  expect(block.z).toBeCloseTo(z, 5);
});

it('where the claw holds a block decides how it moves', () => {
  const pull = (side: number, up: number) => {
    const b = field([{ kind: 'block', x: 0, z: -40 }]);
    const block = b.arena.buildings[0]!;
    shoot(b, { x: side, y: FLOOR + up, z: -34 });
    let lean = 0;
    for (let i = 0; i < 160; i++) {
      run(b, go(-1), 0.1);
      lean = Math.max(lean, block.lean?.angle ?? 0);
    }
    return { way: block.z + 40, turn: block.yaw, lean };
  };
  const [low, left, right, high] = [pull(0, 2), pull(-4.5, 2), pull(4.5, 2), pull(0, 8)];
  expect(Math.abs(low.turn)).toBeLessThan(0.02);
  expect(low.lean).toBe(0);
  // The held corner turns towards whoever pulls.
  expect(Math.abs(left.turn)).toBeGreaterThan(0.2);
  expect(left.turn * right.turn).toBeLessThan(0);
  expect(high.lean).toBeGreaterThan(0.03);
  expect(high.way).toBeLessThan(low.way * 0.85);
});

it.each(['lelek', 'sakal', 'kondor'] as const)('%s: the cable hangs loose, swings the mech across a gorge into the wall, and only pulling saves the legs', (id) => {
  const gorge: Works['shape'] = (_x, z, h) => (z < -40 && z > -100 ? h - 90 : h);
  const cross = (pull: boolean) => {
    const b = field([], { shape: gorge, loadout: defaultLoadout(id), start: { x: 0, z: -20 } });
    const { mech, sections } = b.player;
    shoot(b, { x: 0, y: FLOOR + 0.1, z: -104 });
    run(b, NO_INPUT, 1);
    expect(b.hook.work).toBe('rope');
    expect(b.hook.slack(b.player)).toBeGreaterThan(2);
    expect(mech.z).toBeCloseTo(-20, 0);
    const legs = () => sections.ll!.armor + sections.rl!.armor + sections.ll!.core + sections.rl!.core;
    const before = legs();
    let low = mech.y;
    for (let i = 0; i < 240 && mech.hang === null && b.hook.work; i++) {
      run(b, pull || !mech.airborne ? go(1) : NO_INPUT, 0.05);
      low = Math.min(low, mech.y);
    }
    return { b, low, lost: before - legs() };
  };
  const good = cross(true);
  expect(good.b.player.mech.hang).not.toBeNull();
  expect(good.low).toBeLessThan(FLOOR - 4);
  const bad = cross(false);
  expect(bad.low).toBeLessThan(good.low);
  expect(bad.lost).toBeGreaterThan(good.lost);
});

it('the cable does not pull a mech over level ground by itself', () => {
  const cliff: Works['shape'] = (_x, z, h) => (z < -70 ? h + 30 : h);
  const b = field([], { shape: cliff, start: { x: 0, z: 0 } });
  shoot(b, { x: 0, y: FLOOR + 20, z: -72 });
  run(b, NO_INPUT, 5);
  expect(b.hook.work).toBe('rope');
  expect(b.player.mech.z).toBeCloseTo(0, 1);
  for (let i = 0; i < 15; i++) {
    run(b, go(1), 0.1);
    expect(b.player.mech.airborne).toBe(false);
  }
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
  let high = 0;
  for (let i = 0; i < 90 && b.player.mech.y < FLOOR + 29; i++) {
    run(b, go(1), 0.1);
    high = Math.max(high, b.player.mech.y);
  }
  run(b, NO_INPUT, 1);
  expect(high).toBeLessThan(FLOOR + 30.5);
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

it('a sneaking light mech climbs a wall and stands on its top', () => {
  const b = field([{ kind: 'rampart', x: 0, z: -40 }], { loadout: defaultLoadout('lelek') });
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

it('a comms tower comes down on the cable', () => {
  const b = missionBattle('dustline', defaultLoadout('sakal'), 1);
  run(b, NO_INPUT, 1);
  const tower = b.arena.buildings.find((x) => x.kind === 'comms')!;
  const { mech } = b.player;
  Object.assign(mech, { x: tower.x + 20, z: tower.z + 45, heading: Math.atan2(20, 45), torsoPitch: 0 });
  mech.y = b.arena.terrain.height(mech.x, mech.z);
  run(b, NO_INPUT, 0.3);
  expect(b.hook.offer(b)).toBe('AIM HIGHER');
  mech.torsoPitch = 0.25;
  run(b, NO_INPUT, 0.1);
  expect(b.hook.offer(b)).toBe('PULL DOWN');
  b.hook.use(b);
  run(b, NO_INPUT, 5);
  expect(tower.dead).toBe(true);
});

it('a searchlight comes down on the cable, and its light goes out at once', () => {
  const b = field([{ kind: 'sweeper', x: 0, z: -50, team: 1 }], { loadout: defaultLoadout('kondor') });
  const tower = b.arena.buildings.find((x) => x.kind === 'sweeper')!;
  shoot(b, { x: 0, y: tower.y + 24, z: -50 });
  let dark = false;
  for (let i = 0; i < 300; i++) {
    run(b, NO_INPUT, 1 / 60);
    dark ||= !!tower.idle && !tower.dead;
  }
  expect(dark).toBe(true);
  expect(tower.dead).toBe(true);
});

it('whoever is too heavy to climb is told so, but not all the time', () => {
  const b = field([{ kind: 'bastion', x: 0, z: -40 }], { loadout: defaultLoadout('kondor') });
  const said = texts(run(b, go(1), 12)).filter((s) => s.startsWith('TOO HEAVY TO CLIMB'));
  expect(said).toEqual(['TOO HEAVY TO CLIMB: STEP BACK AND USE THE CABLE']);
});
