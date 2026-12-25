import { describe, expect, it } from 'vitest';
import { NO_INPUT, type Battle } from '../src/sim/battle';
import { cameraPose } from '../src/sim/camera';
import type { ChassisId } from '../src/sim/chassis';
import { chapters } from '../src/sim/journal';
import { defaultLoadout } from '../src/sim/loadout';
import { supportsOf } from '../src/sim/tools';
import { alive, centre } from '../src/sim/unit';
import { distance2d, type Vec2 } from '../src/sim/vec';
import { WEAPONS } from '../src/sim/weapons';
import { go, shoot } from './field';
import { missionBattle, run } from './helpers';

const visit = (id: ChassisId = 'kondor', seed = 1) => {
  const b = missionBattle('proving', defaultLoadout(id), seed);
  run(b, NO_INPUT, 0.5);
  return b;
};
const put = (b: Battle, p: Vec2, look: Vec2 = { x: p.x, z: p.z - 10 }) => {
  const { mech } = b.player;
  Object.assign(mech, { x: p.x, z: p.z, y: b.arena.footing(p.x, p.z), heading: Math.atan2(p.x - look.x, p.z - look.z), torsoYaw: 0, torsoPitch: 0, airborne: false, vx: 0, vy: 0, vz: 0, speed: 0 });
  run(b, NO_INPUT, 0.2);
};
const at = (b: Battle, name: string) => b.objectives.find((o) => o.label?.startsWith(name))!;
const how = (b: Battle) => b.objective('main').how!;
const hit = (b: Battle, ...a: unknown[]) => (b as never as { impact(...a: unknown[]): void }).impact(...a);
const building = (b: Battle, tag: string) => b.arena.buildings.find((x) => x.tag === tag || x.kind === tag)!;
const face = (o: { x: number; y: number; z: number; h: number }, up = 0.5) => ({ x: o.x, y: o.y + o.h * up, z: o.z });

describe('proving ground', () => {
  it('nobody fights until the player comes to him, and nothing can destroy the player', () => {
    const b = visit();
    run(b, NO_INPUT, 20);
    expect(b.units.some((u) => u.target === b.player)).toBe(false);
    for (let i = 0; i < 30; i++) for (const id of ['ct', 'head', 'll', 'la'] as const) b.hurt(b.player, id, 500, b.hostiles()[0]!);
    run(b, NO_INPUT, 6);
    expect(b.phase).toBe('fighting');
    expect(b.player.fallen).toBeNull();
    expect(Object.values(b.player.sections).every((s) => s.core > s.maxCore * 0.8)).toBe(true);
  });

  it('every mech has an air strike there, and the loadout of the player stays as it is', () => {
    const l = { ...defaultLoadout('sakal'), tools: ['mines' as const, 'smoke' as const] };
    const b = missionBattle('proving', l, 1);
    expect(supportsOf(b.player)).toEqual(['strike', 'mines']);
    expect(l.tools).toEqual(['mines', 'smoke']);
  });

  it('the log lists all stations, and what they ask for depends on the mech', () => {
    const list = chapters(visit());
    expect(list.length).toBe(9);
    expect(list.every((c) => c.how.length > 20 && c.how.length < 150)).toBe(true);
    const tasks = (id: ChassisId, name: string) => at(visit(id), name).progress;
    expect([tasks('lelek', 'Cable: the rock'), tasks('kolos', 'Cable: the rock')]).toEqual(['0/3', '0/1']);
    expect([tasks('lelek', 'Cable: the gorge'), tasks('kolos', 'Cable: the gorge')]).toEqual(['0/2', '0/1']);
    expect([tasks('lelek', 'Climb'), tasks('sakal', 'Climb'), tasks('kolos', 'Climb')]).toEqual(['0/4', '0/3', '0/1']);
  });

  it.each(['lelek', 'rys', 'sakal', 'kondor'] as const)('the rock: %s hangs, goes down, and gets to the top', (id) => {
    const b = visit(id);
    put(b, { x: 0, z: 0 });
    shoot(b, { x: 0, y: 10 + 20, z: -68 });
    run(b, NO_INPUT, 2);
    expect(at(b, 'Cable: the rock').progress).toBe('0/3');
    run(b, go(1), 12);
    expect(at(b, 'Cable: the rock').progress).toBe('1/3');
    expect(how(b)).toContain('up and down');
    // The pilot never looks at the rock from the inside, however it leans.
    for (let i = 0; i < 16; i++) {
      const eye = cameraPose(b.player.mech, b.player.chassis, 'cockpit', b.arena);
      expect(b.arena.terrain.height(eye.x, eye.z - 0.5), `at ${b.player.mech.y}`).toBeLessThan(eye.y);
      run(b, go(-1), 0.25);
    }
    expect(at(b, 'Cable: the rock').progress).toBe('2/3');
    b.hook.use(b);
    run(b, NO_INPUT, 4);
    put(b, { x: 0, z: -10 });
    shoot(b, { x: 0, y: 10 + 33, z: -69 });
    for (let i = 0; i < 120 && at(b, 'Cable: the rock').state === 'active'; i++) run(b, go(1), 0.1);
    expect(at(b, 'Cable: the rock').state).toBe('done');
    run(b, NO_INPUT, 4);
    put(b, { x: -230, z: -20 });
    shoot(b, { x: -230, y: 10.1, z: -118 });
    run(b, go(1), 8);
    expect(at(b, 'Cable: the gorge').state).toBe('done');
  });

  it('the rock: the Colossus learns that it is too heavy', () => {
    const b = visit('kolos');
    put(b, { x: 0, z: 0 });
    b.player.mech.torsoPitch = 0.1;
    run(b, NO_INPUT, 0.2);
    b.hook.use(b);
    run(b, NO_INPUT, 0.2);
    expect(at(b, 'Cable: the rock').state).toBe('done');
  });

  it.each(['lelek', 'kolos'] as const)('the yard: %s can do everything', (id) => {
    const b = visit(id);
    const o = at(b, 'Cable: the yard');
    put(b, { x: -150, z: 95 });
    const [turret, tank, heli] = (['turret', 'tank', 'heli'] as const).map((k) => b.hostiles().filter((u) => u.chassis.id === k).sort((p, q) => distance2d(p.mech, { x: -150, z: 60 }) - distance2d(q.mech, { x: -150, z: 60 }))[0]!);
    const pull = (target: { x: number; y: number; z: number }, from: Vec2, seconds = 6) => {
      put(b, from, target);
      shoot(b, target);
      run(b, NO_INPUT, seconds);
      if (b.hook.work) b.hook.use(b);
      run(b, NO_INPUT, 4);
    };
    pull(centre(tank!), { x: -120, z: 110 });
    expect(o.progress).toBe('1/6');
    pull(centre(turret!), { x: -112, z: -5 });
    expect(turret!.disabled).toBe(true);
    pull(centre(heli!), { x: -128, z: 80 });
    expect(o.progress).toBe('3/6');
    const tower = building(b, 'pull');
    pull(face(tower), { x: tower.x + 10, z: tower.z + 45 });
    expect(o.progress).toBe('4/6');
    pull(face(building(b, 'derrick')), { x: -235, z: 30 }, 8);
    expect(o.progress).toBe('5/6');
    const block = building(b, 'block');
    put(b, { x: block.x, z: block.z + 24 }, block);
    shoot(b, face(block));
    run(b, NO_INPUT, 1);
    expect(b.hook.work).toBe('drag');
    for (let i = 0; i < 120 && o.state === 'active'; i++) run(b, go(-1), 0.5);
    expect(o.state).toBe('done');
    expect(building(b, 'way').open).toBe(true);
  });

  it('climb and jump: a wall, a step, and a tank to land on', () => {
    const b = visit('lelek');
    const o = at(b, 'Climb');
    put(b, { x: 110, z: 58 });
    for (let i = 0; i < 40 && !['2/4', '3/4'].includes(o.progress!); i++) run(b, go(1), 0.25);
    expect(o.progress).toBe('2/4');
    const shed = building(b, 'shed');
    put(b, { x: shed.x, z: shed.z + 14 }, shed);
    run(b, { ...go(1), controls: { ...go(1).controls, jets: true } }, 0.1);
    for (let i = 0; i < 30 && o.progress === '2/4'; i++) run(b, b.player.mech.z > shed.z + 3 ? go(1) : NO_INPUT, 0.1);
    expect(o.progress).toBe('3/4');
    // From the edge of the rock, once this station has gone back to sleep
    put(b, { x: 40, z: -120 });
    const tank = b.hostiles().filter((u) => u.chassis.id === 'tank').sort((p, q) => distance2d(p.mech, { x: 80, z: -120 }) - distance2d(q.mech, { x: 80, z: -120 }))[0]!;
    Object.assign(b.player.mech, { x: tank.mech.x, z: tank.mech.z, y: 40, airborne: true, vx: 0, vy: 0, vz: 0 });
    run(b, NO_INPUT, 4);
    expect(o.progress).toBe('4/4');
    expect(o.state).toBe('done');
  });

  it('a destroyed target comes back while the player waits', () => {
    const b = visit();
    put(b, { x: -130, z: 85 });
    const tanks = () => b.hostiles().filter((u) => u.chassis.id === 'tank' && distance2d(u.mech, { x: -92, z: 62 }) < 20);
    b.hurt(tanks()[0]!, 'ct', 9999, b.player);
    run(b, NO_INPUT, 1);
    expect(tanks().length).toBe(0);
    run(b, NO_INPUT, 13);
    expect(tanks().length).toBe(1);
  });

  it('mines and bombs: mines are seen and shot, houses fall, and the field is laid again', () => {
    const b = visit();
    const o = at(b, 'Mines');
    put(b, { x: -330, z: 170 });
    expect(o.progress).toBe('1/4');
    const n = b.mines.length;
    const mine = b.mines[0]!;
    hit(b, 'laserL', WEAPONS.laserL, { ...mine }, b.player, null, null);
    run(b, NO_INPUT, 2);
    expect(b.mines.length).toBeLessThan(n);
    expect(b.callSupport('strike', { x: -330, z: 34 }, Math.PI / 2)).toBe(true);
    run(b, NO_INPUT, 12);
    hit(b, 'cannonH', WEAPONS.cannonH, face(building(b, 'butt')), b.player, null, building(b, 'butt'));
    run(b, NO_INPUT, 0.2);
    expect(o.state).toBe('done');
    b.mines = b.mines.slice(0, 2);
    put(b, { x: 0, z: 118 });
    expect(b.mines.length).toBeGreaterThan(20);
  });

  it('infantry is there only while the player is, and takes aim', () => {
    const b = visit();
    expect(b.infantry.of(1).length).toBe(0);
    put(b, { x: 370, z: 160 }, { x: 370, z: 60 });
    expect(b.infantry.of(1).length).toBe(3);
    for (let i = 0; i < 60 && at(b, 'Infantry').progress === '0/2'; i++) run(b, NO_INPUT, 0.5);
    expect(at(b, 'Infantry').progress).toBe('1/2');
    put(b, { x: 0, z: 118 });
    expect(b.infantry.of(1).length).toBe(0);
  });

  it('outpost: a hit makes a guard look for the shooter, and one can stand among them unseen', () => {
    const b = visit('lelek');
    const o = at(b, 'Outpost');
    put(b, { x: 0, z: -140 }, { x: 0, z: -480 });
    const guard = b.hostiles().find((u) => u.chassis.id === 'sakal' && u.mech.z < -400)!;
    b.damageBuilding(building(b, 'lure'), 500);
    hit(b, 'sniper', WEAPONS.sniper, centre(guard), b.player, guard, null);
    run(b, NO_INPUT, 2);
    expect(o.progress).toBe('2/3');
    expect(alive(guard)).toBe(true);
  });

  it('the hunter comes close and hurts even a mech that stands still beside it', () => {
    for (const far of [20, 45]) {
      // One fight alone depends on luck.
      const seeds = [1, 2, 3, 4, 5, 6];
      const damage = seeds.map((seed) => {
        const b = visit('kondor', seed);
        put(b, { x: 0, z: 400 });
        run(b, NO_INPUT, 1);
        const hunter = b.hostiles().find((u) => u.name === 'Hunter')!;
        put(b, { x: hunter.mech.x, z: hunter.mech.z - far }, hunter.mech);
        const before = b.record.damageTaken;
        run(b, NO_INPUT, 12);
        return b.record.damageTaken - before;
      });
      expect(damage.reduce((a, d) => a + d) / seeds.length, `from ${far} m`).toBeGreaterThan(20);
    }
  });

  it('the hunter cloaks, and whoever is left behind stands in his place again', () => {
    const b = visit('kolos');
    const o = at(b, 'Hunter');
    put(b, { x: 0, z: 310 }, { x: 0, z: 430 });
    for (let i = 0; i < 60 && o.progress === '0/2'; i++) run(b, NO_INPUT, 0.5);
    expect(o.progress).toBe('1/2');
    const hunter = b.hostiles().find((u) => u.name === 'Hunter')!;
    put(b, { x: 0, z: 118 });
    run(b, NO_INPUT, 1);
    expect(alive(hunter)).toBe(false);
    const next = b.hostiles().find((u) => u.name === 'Hunter')!;
    run(b, NO_INPUT, 20);
    expect(next.target).toBeNull();
    expect(distance2d(next.mech, { x: 10, z: 520 })).toBeLessThan(25);
  });
});
