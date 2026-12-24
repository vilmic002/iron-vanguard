import { describe, expect, it } from 'vitest';
import { BARRAGE, BOMBS, MINES } from '../src/sim/abilities';
import { NO_INPUT, type Battle } from '../src/sim/battle';
import { at } from '../src/sim/stages';
import { defaultLoadout } from '../src/sim/loadout';
import { FIELD, FUEL, razes } from '../src/sim/minefield';
import { MISSIONS, createArena, type MissionId } from '../src/sim/missions';
import { alive, condition, type Unit } from '../src/sim/unit';
import { distance2d, wrapAngle } from '../src/sim/vec';
import { WEAPONS, type WeaponId } from '../src/sim/weapons';
import { FLOOR, field, go } from './field';
import { missionBattle, run } from './helpers';

const mine = (b: Battle, x: number, z: number, team: 0 | 1 = 1) => b.mines.push({ x, y: FLOOR, z, age: 99, team });
const fire = (b: Battle, weapon: WeaponId, x: number, z: number, by: Unit = b.player) =>
  (b as never as { impact(...a: unknown[]): void }).impact(weapon, WEAPONS[weapon], { x, y: FLOOR, z }, by, null, null);
const armor = (u: Unit, ids: readonly string[]) => ids.reduce((n, id) => n + (u.sections as Record<string, { armor: number; core: number }>)[id]!.armor + (u.sections as Record<string, { armor: number; core: number }>)[id]!.core, 0);
const LEGS = ['ll', 'rl'];

describe('mines', () => {
  it('a laser sets off the one it strikes, an explosion all within its reach, and none sets off the next', () => {
    const b = field();
    for (const x of [-20, -10, 0, 10, 20]) mine(b, x, -200);
    fire(b, 'laserM', 1, -200.6);
    run(b, NO_INPUT, 1);
    expect(b.mines.length).toBe(4);
    fire(b, 'laserM', 5, -200);
    run(b, NO_INPUT, 1);
    expect(b.mines.length).toBe(4);
    fire(b, 'mortar', 14, -200);
    run(b, NO_INPUT, 1);
    expect(b.mines.length).toBe(2);
  });

  it('those of the enemy hurt mostly the legs of the player, on every difficulty the same', () => {
    const loss = [0.1, 1].map((power) => {
      const b = field();
      Object.assign(b, { enemyPower: power });
      const { player: u } = b;
      const [legs, rest] = [armor(u, LEGS), armor(u, ['ct', 'lt', 'rt', 'la', 'ra', 'head'])];
      mine(b, 0, -9);
      run(b, go(0.6), 3);
      expect(b.mines.length).toBe(0);
      const [a, c] = [legs - armor(u, LEGS), rest - armor(u, ['ct', 'lt', 'rt', 'la', 'ra', 'head'])];
      expect(a).toBeGreaterThan(c * 2);
      return a + c;
    });
    expect(loss[0]).toBeCloseTo(loss[1]!, 3);
    expect(loss[0]).toBeGreaterThan(MINES.damage * 0.5);
  });

  it.each(['lelek', 'rys', 'sakal', 'kondor', 'kolos'] as const)('%s: one takes most of the armor of a leg and does not slow the mech down', (id) => {
    const b = field([], { loadout: defaultLoadout(id) });
    const { player: u } = b;
    const leg = Math.max(...LEGS.map((l) => u.sections[l as 'll']!.maxArmor));
    const before = armor(u, LEGS);
    mine(b, 0, -16);
    let speed = 0;
    for (let i = 0; i < 80 && b.mines.length; i++) {
      speed = u.mech.speed;
      run(b, go(1), 0.05);
    }
    const lost = before - armor(u, LEGS);
    expect(lost).toBeGreaterThan(leg * 0.45);
    expect(lost).toBeLessThan(leg * 2.4);
    expect(alive(u)).toBe(true);
    expect(u.mech.speed).toBeGreaterThan(speed * 0.9);
  });

  it('scrub hides a field, thins out where one goes off, and grows no second time', () => {
    const b = field();
    const f = { x: 0, z: -120, yaw: 0, long: 40, wide: 40 };
    b.fields.lay(b, f);
    const { scrub } = b.fields;
    const n = scrub.length;
    expect(n).toBeGreaterThan(b.mines.length * 2);
    b.fields.lay(b, f);
    expect(scrub.length).toBe(n);
    const m = b.mines.find((x) => scrub.some((p) => distance2d(p, x) < 4))!;
    fire(b, 'laserL', m.x, m.z);
    run(b, NO_INPUT, 1);
    expect(scrub.length).toBeLessThan(n);
  });

  it('machines of the enemy walk over their own and are hurt when one goes off beside them', () => {
    const b = field([], { start: { x: 0, z: 300 } });
    const u = b.addVehicle(1, 'tank', { x: 0, z: 0 }, { sight: 0 });
    mine(b, 1, 1);
    run(b, NO_INPUT, 1);
    expect(b.mines.length).toBe(1);
    const before = condition(u);
    fire(b, 'laserM', 1, 1);
    run(b, NO_INPUT, 0.5);
    expect(b.mines.length).toBe(0);
    expect(condition(u)).toBeLessThan(before);
  });

  it('those of the player spare neither him nor his side when they are set off', () => {
    const b = field();
    mine(b, 0, -5, 0);
    run(b, NO_INPUT, 1);
    expect(b.mines.length).toBe(1);
    const before = condition(b.player);
    fire(b, 'laserM', 0, -5);
    run(b, NO_INPUT, 0.5);
    expect(condition(b.player)).toBeLessThan(before);
  });

  it('guards go to the blast and not to the player, and care less for a second one', () => {
    const b = field([], { start: { x: 0, z: 400 } });
    b.guarded = true;
    const u = b.addVehicle(1, 'tank', { x: -150, z: 0 }, { sight: 200 });
    mine(b, 120, 0);
    mine(b, 128, 0);
    fire(b, 'laserM', 120, 0);
    let near = Infinity;
    for (let i = 0; i < 60; i++) {
      run(b, NO_INPUT, 0.5);
      near = Math.min(near, distance2d(u.mech, { x: 120, z: 0 }));
    }
    expect(near).toBeLessThan(110);
    expect(b.alarms).toBe(0);
    expect(distance2d(u.mech, b.player.mech)).toBeGreaterThan(200);
    const calm = b.addVehicle(1, 'tank', { x: 300, z: 0 }, { sight: 200 });
    fire(b, 'laserM', 128, 0);
    run(b, NO_INPUT, 0.4);
    expect(calm.ai!.notice).toBeLessThan(0.3);
  });

  it('those of the enemy do not run out', () => {
    const b = field();
    mine(b, 200, 0);
    mine(b, -200, 0, 0);
    run(b, NO_INPUT, MINES.time - 95);
    expect(b.mines.map((m) => m.team)).toEqual([1]);
  });
});

describe('minefields of missions', () => {
  it.each(['dustline', 'valley'] as MissionId[])('%s: they lie on open ground, and the radio only speaks once one has gone off', (id) => {
    const b = missionBattle(id, defaultLoadout('kondor'), 1);
    const m = MISSIONS[id];
    const arena = createArena(m);
    expect(b.mines.length).toBeGreaterThan(8);
    expect(b.mines.length).toBeLessThan(220);
    for (const p of b.mines) {
      expect(p.team).toBe(1);
      expect(Math.abs(p.y - arena.ground(p.x, p.z, 999))).toBeLessThan(0.6);
      expect(distance2d(p, m.start)).toBeGreaterThan(150);
    }
    const first = b.mines[0]!;
    const said = () => run(b, NO_INPUT, 1).filter((e) => e.type === 'radio').map((e) => JSON.stringify(e)).join();
    Object.assign(b.player.mech, { x: first.x + 40, z: first.z + 30 });
    expect(said()).not.toContain('Mines');
    first.fuse = 0;
    expect(said()).toContain('Mines! They are buried');
  });

  it.each([
    ['dustline', [[-60, 1080], [-300, 809]]], ['dustline', [[-290, 330], [270, 420]]], ['dustline', [[270, 420], [640, -140]]], ['dustline', [[330, -400], [20, -526]]], ['dustline', [[-414, -190], [-201, -681]]], ['dustline', [[-201, -681], [-960, -560]]],
    ['valley', [[0, 940], [0, -540]]], ['valley', [[-560, 430], [-600, -200]]], ['valley', [[600, 430], [680, -140]]], ['valley', [[-600, 160], [-860, 640]]],
    ['deadair', [[-150, -45], [-560, 111]]], ['deadair', [[-150, -45], [770, -19]]], ['longhaul', [[-470, 720], [236, -72]]], ['longhaul', [[-330, 330], [236, -72]]],
    ['candles', [[40, 560], [-520, 40]]], ['candles', [[40, 560], [600, -92]]], ['lastlight', [[70, 850], [0, 90]]],
  ] as [MissionId, [number, number][]][])('%s: whoever runs the shortest way %j treads on them and loses his legs', (id, [from, to]) => {
    const b = missionBattle(id, defaultLoadout('kondor'), 1);
    run(b, NO_INPUT, 0.1);
    const u = b.player;
    b.units = [u];
    const goal = { x: to![0], z: to![1] };
    Object.assign(u.mech, { x: from![0], z: from![1], y: b.arena.footing(from![0], from![1]) });
    const [mines, legs] = [b.mines.length, armor(u, LEGS)];
    for (let t = 0; t < 120 && b.phase === 'fighting' && distance2d(u.mech, goal) > 20; t += 0.1) {
      const h = b.arena.pathHeading('shortest', u.mech, goal, b.time);
      const off = wrapAngle((h ?? u.mech.heading) - u.mech.heading);
      run(b, go(Math.abs(off) > 1 ? 0.2 : 1, Math.max(-1, Math.min(1, -off * 3))), 0.1);
    }
    expect(mines - b.mines.length).toBeGreaterThan(1);
    expect(armor(u, LEGS)).toBeLessThan(legs * 0.55);
  });
});

describe('bombs and buildings', () => {
  const raid = (spec: Parameters<typeof field>[0], kind: 'strike' | 'shells' = 'strike', yaw = 0) => {
    const b = field(spec, { start: { x: 0, z: 200 } });
    const o = b.arena.buildings[0]!;
    const full = o.hp;
    const promised = b.razed(kind, { x: 0, z: 0 }, yaw)[0];
    b.callSupport(kind, { x: 0, z: 0 }, yaw);
    run(b, NO_INPUT, 7);
    return { lost: 1 - o.hp / full, promised: promised?.falls ?? false };
  };
  it.each(['fuel', 'barracks', 'hangar'] as const)('one air strike destroys: %s, and the view from above says so', (kind) => {
    for (const yaw of [0, Math.PI / 2]) expect(raid([at(kind, 0, 0, { team: 1 })], 'strike', yaw)).toEqual({ lost: 1, promised: true });
  });
  it('a keep survives with about half, and a thick wall hardly notices', () => {
    const { lost, promised } = raid([at('keep', 0, 0, { team: 1 })]);
    expect(promised).toBe(false);
    expect(lost).toBeGreaterThan(0.35);
    expect(lost).toBeLessThan(0.95);
    expect(raid([at('rampart', 0, 0, { team: 1 })]).lost).toBeLessThan(0.3);
  });
  it('the view from above names every building it would hit, also one that belongs to nobody', () => {
    const b = field([at('comms', 0, 0), at('rampart', 0, 30), at('plate', 20, 0)], { start: { x: 0, z: 200 } });
    const list = b.razed('strike', { x: 0, z: 0 }, 0);
    expect(list.map((e) => [e.building.kind, e.falls])).toEqual([['comms', true], ['rampart', false]]);
    const wall = list[1]!;
    b.callSupport('strike', { x: 0, z: 0 }, 0);
    run(b, NO_INPUT, 7);
    expect(list[0]!.building.dead).toBe(true);
    expect(1 - wall.building.hp / wall.building.maxHp).toBeCloseTo(wall.loss, 1);
  });
  it('a barrage does less', () => {
    const b = field([at('barracks', 0, 0, { team: 1 })]);
    const o = b.arena.buildings[0]!;
    expect(razes(o, { x: 0, z: 0 }, 'shells', BARRAGE.damage, BARRAGE.blast)).toBeLessThan(razes(o, { x: 0, z: 0 }, 'strike', BOMBS.damage, BOMBS.blast) / 3);
  });
  it('a fuel tank that blows up hurts whoever stands beside it', () => {
    const b = field([at('fuel', 0, -60, { team: 1 })], { start: { x: 0, z: 100 } });
    const close = b.addVehicle(1, 'tank', { x: 12, z: -60 }, { sight: 0 });
    const far = b.addVehicle(1, 'tank', { x: 12 + FUEL.radius * 2, z: -60 }, { sight: 0 });
    b.damageBuilding(b.arena.buildings[0]!, 999);
    expect(condition(close)).toBeLessThan(1);
    expect(condition(far)).toBe(1);
    expect(alive(b.player)).toBe(true);
    expect(FIELD.struck).toBeLessThan(2);
  });
});

it('a sandstorm hides machines from the sight of the player as well', () => {
  const b = field([], { start: { x: 0, z: 150 } });
  const u = b.addVehicle(1, 'tank', { x: 0, z: -150 }, { sight: 0 });
  Object.assign(b.player.mech, { torsoPitch: Math.atan2(u.mech.y + 1.5 - b.player.mech.y - b.player.chassis.hip - b.player.chassis.eye.y, 300) });
  b.arena.haze = 150;
  run(b, NO_INPUT, 0.1);
  expect(b.aimed).toBeNull();
  b.arena.haze = Infinity;
  run(b, NO_INPUT, 0.1);
  expect(b.aimed).toBe(u);
});
