import { describe, expect, it } from 'vitest';
import { Arena } from '../src/sim/arena';
import { Battle, NO_INPUT, type BattleEvent } from '../src/sim/battle';
import { defaultLoadout, type Loadout } from '../src/sim/loadout';
import { MISSIONS, createArena } from '../src/sim/missions';
import { standing } from '../src/sim/infantry';
import { Terrain } from '../src/sim/terrain';
import { type Unit } from '../src/sim/unit';
import { distance2d, type Vec2 } from '../src/sim/vec';
import { PLOT, WOODS, type Grove, type Plot, type WoodsSpec } from '../src/sim/woods';
import { DT, idle, missionBattle, run } from './helpers';

const CALM = { heading: 0, strength: 0 };
/** A plain without any trees but the ones that are asked for */
const plain = (groves: Grove[], o: Omit<WoodsSpec, 'groves'> = {}) =>
  new Arena(new Terrain('desert', 1, [{ x: 0, z: 0, radius: 800, level: 0 }]), [], { groves: groves.map((g) => ({ kind: 'spruce', ...g })), wind: CALM, dry: 1, ...o });
function battle(arena: Arena, loadout: Loadout = defaultLoadout('sakal'), start: Vec2 = { x: 0, z: 0 }): Battle {
  return new Battle({ arena, loadout, start, heading: 0, script: idle, enemyPower: 0, seed: 1 });
}
/** Burn for some seconds without a battle. */
function burn(arena: Arena, seconds: number): Plot[] {
  const seen = new Set<Plot>();
  for (let i = 0; i < seconds * 60; i++) {
    arena.woods!.step(DT);
    for (const e of arena.woods!.takeEvents()) if (e.type === 'ignited') seen.add(e.plot);
  }
  return [...seen];
}
const on = (at: Vec2, y = 7) => ({ ...at, y });
/** Set a whole grove on fire at once and let it get going. */
function blaze(b: Battle, g: Grove): void {
  for (let x = g.x - g.radius; x <= g.x + g.radius; x += PLOT / 2) for (let z = g.z - g.radius; z <= g.z + g.radius; z += PLOT / 2) b.arena.woods!.heat(x, z, 3);
  run(b, NO_INPUT, 0.5);
}

describe('living woods', () => {
  it('exist only where a map asks for them', () => {
    expect(createArena(MISSIONS.timber).woods).toBeNull();
    const { woods, terrain } = createArena(MISSIONS.wildfire);
    expect(woods!.trees.length).toBeGreaterThan(3000);
    for (const t of woods!.trees) expect(terrain.track(t.x, t.z)).toBeLessThan(0.16);
    // Groves work on any biome, and nothing grows outside of them.
    const oasis = plain([{ x: 100, z: 100, radius: 40 }]).woods!;
    expect(oasis.trees.length).toBeGreaterThan(30);
    for (const t of oasis.trees) expect(distance2d(t, { x: 100, z: 100 })).toBeLessThan(40);
  });

  it('hide whoever stands behind enough of them, from both sides alike', () => {
    const g = { x: 0, z: -80, radius: 45 };
    const arena = plain([g]);
    const lines = [-20, -10, 0, 10, 20].map((x) => [on({ x, z: 0 }, 9), on({ x, z: -160 })] as const);
    expect(lines.filter(([p, q]) => !arena.clear(p, q)).length).toBeGreaterThanOrEqual(4);
    for (const [p, q] of lines) expect(arena.woods!.foliage(p, q, Infinity)).toBeCloseTo(arena.woods!.foliage(q, p, Infinity), 5);
    // Over the tops everything can be seen, and beside the grove too.
    expect(arena.clear(on({ x: 0, z: 0 }, 60), on({ x: 0, z: -160 }, 60))).toBe(true);
    expect(arena.clear(on({ x: 70, z: 0 }), on({ x: 70, z: -160 }))).toBe(true);
    // Trees do not count for the path of a ray, so that aiming and the camera stay calm.
    expect(arena.ray(on({ x: 0, z: 0 }), { x: 0, y: 0, z: -1 }, 160)).toBeNull();
  });

  it('keep an enemy from seeing the player, and the player knows it', () => {
    const b = battle(plain([{ x: 0, z: -80, radius: 45 }]));
    const u = b.addMech(1, defaultLoadout('sakal'), { x: 0, z: -160 });
    u.mobility.maxSpeed = 0;
    b.contacts.mark(u);
    run(b, NO_INPUT, 1);
    expect([u.ai!.canSee, b.covered]).toEqual([false, true]);
    for (const t of b.arena.woods!.trees) b.arena.woods!.fell(t, { x: 0, z: 0 }, null);
    run(b, NO_INPUT, 1);
    expect([u.ai!.canSee, b.covered]).toEqual([true, false]);
  });

  it('a trunk stops a shot and falls away from whoever fells it', () => {
    const b = battle(plain([{ x: 0, z: -60, radius: 14, thick: 0.5 }]));
    const { woods } = b.arena;
    const tree = woods!.trees[0]!;
    const from = on({ x: tree.x, z: tree.z + 40 }, tree.y + 2);
    const near = b.arena.shot(from, { x: 0, y: 0, z: -1 }, 200)!;
    expect(near.tree).toBeTruthy();
    expect(near.distance).toBeLessThan(40);
    woods!.damage(near.tree!, 3, from, null);
    expect(near.tree!.fallen).toBeNull();
    woods!.damage(near.tree!, 30, from, null);
    expect(near.tree!.fallen!.z).toBeLessThan(-0.99);
    expect(b.arena.shot(from, { x: 0, y: 0, z: -1 }, 200)?.tree).not.toBe(near.tree);
  });

  it('weapons hit the trunks in the way, and only the rail lance goes on through them', () => {
    const taken = (weapon: 'laserL' | 'lance', wood: boolean) => {
      const l = defaultLoadout('kolos');
      for (const k of Object.keys(l.weapons)) l.weapons[k] = null;
      l.weapons.ra1 = weapon;
      l.sets = [{ 1: 'ra1', 2: null, 3: null, 4: null }, { 1: 'ra1', 2: null, 3: null, 4: null }];
      // So thick that no line gets past the trunks
      const b = battle(plain(wood ? [{ x: 0, z: -60, radius: 9, thick: 16 }] : []), l);
      const u = b.addMech(1, defaultLoadout('kolos'), { x: 0, z: -110 });
      u.mobility.maxSpeed = 0;
      const { trees } = b.arena.woods!;
      const hp = () => trees.reduce((sum, t) => sum + t.hp, 0);
      const before = hp();
      const armor = () => Object.values(u.sections).reduce((sum, s) => sum + s.armor + s.core, 0);
      const whole = armor();
      run(b, { ...NO_INPUT, fire: [true, false, false, false] }, 1);
      return { trees: before - hp() > 1, enemy: whole - armor() > 1 };
    };
    expect(taken('laserL', false)).toEqual({ trees: false, enemy: true });
    expect(taken('laserL', true)).toEqual({ trees: true, enemy: false });
    expect(taken('lance', true)).toEqual({ trees: true, enemy: true });
  });

  it('machines knock over what they walk into, and an explosion what is around it', () => {
    const b = battle(plain([{ x: 0, z: -50, radius: 30 }]));
    const events = run(b, { ...NO_INPUT, controls: { ...NO_INPUT.controls, throttle: 1 } }, 6);
    const felled = events.filter((e): e is Extract<BattleEvent, { type: 'felled' }> => e.type === 'felled');
    expect(felled.length).toBeGreaterThan(1);
    expect(new Set(felled.map((e) => e.tree)).size).toBe(felled.length);
    for (const { tree, by } of felled) expect([Math.abs(tree.x) < 6, by]).toEqual([true, b.player]);
    const still = b.arena.woods!.trees.find((t) => !t.fallen)!;
    b.arena.woods!.blast(still, 13, 40, null);
    expect(still.fallen).not.toBeNull();
  });
});

describe('forest fire', () => {
  it('runs with the wind and stops where nothing grows', () => {
    const groves = [{ x: 0, z: 0, radius: 150, thick: 0.6 }, { x: 0, z: 260, radius: 60 }];
    const arena = plain(groves, { wind: { heading: Math.PI / 2, strength: 0.7 } });
    const woods = arena.woods!;
    woods.heat(40, 0, 2);
    const plots = burn(arena, 75);
    // The wind blows to the west, where x falls.
    const [west, east] = [40 - Math.min(...plots.map((p) => p.x)), Math.max(...plots.map((p) => p.x)) - 40];
    expect(west).toBeGreaterThan(60);
    expect(west).toBeGreaterThan(east * 2);
    burn(arena, 240);
    // The second grove stands 50 m away behind bare ground.
    expect(woods.trees.filter((t) => t.z > 190 && t.burnt)).toEqual([]);
    expect(woods.trees.filter((t) => t.z < 160 && t.burnt).length).toBeGreaterThan(40);
    expect(woods.burning).toEqual([]);
  });

  it('a road of the forest map stops it as well', () => {
    const arena = createArena(MISSIONS.wildfire);
    const { terrain, woods } = arena;
    for (const p of [...woods!.trees.map((t) => woods!.plotAt(t.x, t.z)!)]) if (terrain.track(p.x, p.z) > 0.04) expect(p.fuel).toBe(0);
  });

  it('smoke hides while it burns, and what has burnt down hides nobody', () => {
    const g = { x: 0, z: -80, radius: 45 };
    const arena = plain([g]);
    const [p, q] = [on({ x: 0, z: 0 }, 9), on({ x: 0, z: -160 })];
    for (const t of arena.woods!.trees) arena.woods!.fell(t, { x: 0, z: 0 }, null);
    expect(arena.clear(p, q)).toBe(true);
    for (const t of arena.woods!.trees) arena.woods!.heat(t.x, t.z, 3);
    burn(arena, 8);
    expect(arena.clear(p, q)).toBe(false);
    burn(arena, 60);
    expect(arena.woods!.trees.every((t) => t.burnt)).toBe(true);
    expect(arena.clear(p, q)).toBe(true);
  });

  it('never burns in more places at once than the phone can draw', () => {
    const arena = plain([{ x: 0, z: 0, radius: 250 }]);
    for (const t of arena.woods!.trees) arena.woods!.heat(t.x, t.z, 3);
    let most = 0;
    for (let i = 0; i < 20; i++) {
      burn(arena, 1);
      most = Math.max(most, arena.woods!.burning.length);
    }
    expect(most).toBe(WOODS.most);
  });

  it('a flamethrower starts it, but not under its own feet', () => {
    const l = defaultLoadout('sakal');
    for (const k of Object.keys(l.weapons)) l.weapons[k] = null;
    l.weapons.ra1 = 'flame';
    l.sets = [{ 1: 'ra1', 2: null, 3: null, 4: null }, { 1: 'ra1', 2: null, 3: null, 4: null }];
    const b = battle(plain([{ x: 0, z: -60, radius: 40 }]), l);
    const events = run(b, { ...NO_INPUT, fire: [true, false, false, false] }, 5);
    const lit = events.filter((e): e is Extract<BattleEvent, { plot: unknown }> => e.type === 'ignited');
    expect(lit.length).toBeGreaterThan(0);
    expect(lit[0]!.plot.by).toBe(b.player);
    expect(b.arena.woods!.hot(b.player.mech.x, b.player.mech.z)).toBe(0);
  });

  it('shuts a mech down by its heat, and lets it start again', () => {
    const g = { x: 0, z: 0, radius: 40 };
    const b = battle(plain([g]));
    blaze(b, g);
    const events = run(b, NO_INPUT, 45).map((e) => e.type);
    expect(events).toContain('shutdown');
    expect(events.indexOf('restart')).toBeGreaterThan(events.indexOf('shutdown'));
    // Fire does not hurt the armour of a mech.
    expect(b.player.sections.ct!.armor).toBe(b.player.sections.ct!.maxArmor);
  });

  it('wears down vehicles and people on foot', () => {
    const g = { x: 0, z: -100, radius: 40 };
    const b = battle(plain([g]));
    const tank = b.addVehicle(1, 'tank', g);
    tank.mobility.maxSpeed = 0;
    const squad = b.addSquad(1, { x: 12, z: -100 });
    const men = standing(squad);
    blaze(b, g);
    run(b, NO_INPUT, 6);
    expect(tank.sections.ct!.armor).toBeLessThan(tank.sections.ct!.maxArmor);
    expect(standing(squad)).toBeLessThan(men);
  });

  it('machines leave it, whatever they were told, and wait until the way is free', () => {
    const g = { x: 0, z: -200, radius: 34 };
    const leaves = (prepare: (u: Unit) => void) => {
      const b = battle(plain([g]));
      const u = b.addMech(1, defaultLoadout('sakal'), g, { sight: 0 });
      prepare(u);
      blaze(b, g);
      for (let i = 0; i < 15 * 60; i++) {
        b.step(NO_INPUT, DT);
        if (b.arena.woods!.hot(u.mech.x, u.mech.z) === 0 && i > 60) return true;
      }
      return false;
    };
    expect(leaves(() => {})).toBe(true);
    expect(leaves((u) => (u.ai!.order = 'hold'))).toBe(true);

    const b = battle(plain([{ x: 0, z: -200, radius: 60 }]));
    const u = b.addMech(1, defaultLoadout('sakal'), { x: 0, z: -330 }, { sight: 0 });
    u.ai!.post = { x: 0, z: -60 };
    for (const t of b.arena.woods!.trees) b.arena.woods!.heat(t.x, t.z, 3);
    let hottest = 0;
    let there = 0;
    for (let i = 0; i < 110 * 60 && !there; i++) {
      b.step(NO_INPUT, DT);
      hottest = Math.max(hottest, u.heat / u.heatCap);
      if (distance2d(u.mech, u.ai!.post) < 30) there = i / 60;
    }
    expect(there).toBeGreaterThan(5);
    expect(hottest).toBeLessThan(0.6);
  });

  it('is the same each time, and the luck of the battle does not depend on it', () => {
    const play = () => {
      const b = missionBattle('wildfire', defaultLoadout('sakal'), 3);
      for (const t of b.arena.woods!.trees.slice(0, 40)) b.arena.woods!.heat(t.x, t.z, 3);
      run(b, { ...NO_INPUT, controls: { ...NO_INPUT.controls, throttle: 1 } }, 25);
      return [b.arena.woods!.trees.filter((t) => t.burnt).length, ...b.units.flatMap((u) => [u.mech.x, u.mech.z, u.heat])];
    };
    expect(play()).toEqual(play());
  });

  it('can be held for the performance test', () => {
    const b = battle(createArena(MISSIONS.wildfire), undefined, { x: 60, z: -20 });
    for (const n of [20, 60, 0]) {
      for (let i = 0; i < 20 * 60; i++) {
        b.arena.woods!.hold(n, { x: 60, z: -20 });
        b.step(NO_INPUT, DT);
      }
      expect(b.arena.woods!.burning.length).toBe(n);
    }
    expect(b.arena.woods!.trees.some((t) => t.burnt)).toBe(false);
  });
});
