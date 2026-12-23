import { describe, expect, it } from 'vitest';
import type { Building } from '../src/sim/arena';
import { NO_INPUT, PANEL, type Battle } from '../src/sim/battle';
import { defaultLoadout } from '../src/sim/loadout';
import { condition } from '../src/sim/unit';
import { DT, missionBattle, run } from './helpers';

/** The mission without enemies, so that only the doors and walls matter. */
function empty(): Battle {
  const b = missionBattle('vault', defaultLoadout('sakal'), 1);
  b.units = [b.player];
  return b;
}
const tagged = (b: Battle, tag: string): Building[] => b.arena.buildings.filter((x) => x.tag === tag);
const stand = (b: Battle, x: number, z: number) => Object.assign(b.player.mech, { x, z, y: b.arena.ground(x, z, -40), vx: 0, vy: 0, vz: 0, airborne: false });
const way = (b: Battle, from: [number, number], to: [number, number]) => b.arena.pathLength('test', { x: from[0], z: from[1] }, { x: to[0], z: to[1] }, 0);

describe('Cold Vault', () => {
  it('a panel moves its door, and moves it back only after stepping away', () => {
    const b = empty();
    const door = tagged(b, 'shutter')[0]!;
    const panel = tagged(b, 'panel:shutter')[0]!;
    expect(door.open).toBe(true);
    stand(b, panel.x, panel.z - 8);
    run(b, NO_INPUT, PANEL.time + 1);
    expect(door.open).toBe(false);
    run(b, NO_INPUT, PANEL.time + 1);
    expect(door.open).toBe(false);
    stand(b, panel.x, panel.z - 40);
    run(b, NO_INPUT, 0.2);
    stand(b, panel.x, panel.z - 8);
    run(b, NO_INPUT, PANEL.time + 1);
    expect(door.open).toBe(true);
  });

  it('a door does not close on somebody below it', () => {
    const b = empty();
    const door = tagged(b, 'shutter')[0]!;
    stand(b, door.x, door.z);
    expect(b.moveDoors('shutter', false)).toBe(false);
    expect(door.open).toBe(true);
  });

  it('a cracked wall hides a shorter way', () => {
    const b = empty();
    const crack = tagged(b, 'crack')[0]!;
    const ends: [[number, number], [number, number]] = [[crack.x + 24, crack.z], [crack.x - 18, crack.z]];
    const before = way(b, ...ends) ?? Infinity;
    b.damageBuilding(crack, 9999);
    const after = way(b, ...ends)!;
    expect(after).toBeLessThan(80);
    expect(before).toBeGreaterThan(after * 2);
  });

  it('without the generators it is dark and every door lets go', () => {
    const b = empty();
    expect(tagged(b, 'lock')[0]!.open).toBeFalsy();
    b.moveDoors('side', false);
    b.moveDoors('shutter', false);
    for (const g of tagged(b, 'power')) b.damageBuilding(g, 9999);
    b.step(NO_INPUT, DT);
    expect(b.dark).toBe(true);
    for (const door of ['lock', 'side', 'shutter']) expect(tagged(b, door)[0]!.open).toBe(true);
  });

  it('a service panel repairs once', () => {
    const b = empty();
    const panel = tagged(b, 'panel:service').at(-1)!;
    for (const s of Object.values(b.player.sections)) s.armor *= 0.4;
    const hurt = condition(b.player);
    stand(b, panel.x - 9, panel.z);
    run(b, NO_INPUT, PANEL.time + 1);
    const fixed = condition(b.player);
    expect(fixed).toBeGreaterThan(hurt);
    stand(b, panel.x - 40, panel.z + 40);
    run(b, NO_INPUT, 0.2);
    stand(b, panel.x - 9, panel.z);
    run(b, NO_INPUT, PANEL.time + 1);
    expect(condition(b.player)).toBeLessThanOrEqual(fixed);
  });

  it('guards of the far side look for cover and flanks only within their yard', () => {
    const b = missionBattle('vault', defaultLoadout('sakal'), 1);
    const guards = b.units.filter((u) => u.ai?.zone);
    expect(guards.length).toBeGreaterThan(1);
    stand(b, 0, 300);
    b.player.mech.y = b.arena.ground(0, 300, 30);
    b.guarded = false;
    const plans: string[] = [];
    for (let i = 0; i < 60 * 40; i++) {
      for (const s of Object.values(b.player.sections)) Object.assign(s, { armor: s.maxArmor, core: s.maxCore });
      b.step(NO_INPUT, DT);
      for (const u of guards) {
        const { plan, zone } = u.ai!;
        if (plan && zone && (plan.to.x < zone.west || plan.to.x > zone.east || plan.to.z < zone.north || plan.to.z > zone.south)) plans.push(plan.maneuver.id);
      }
    }
    expect(plans).toEqual([]);
  });

  it('no support reaches underground', () => {
    const b = empty();
    expect(b.buried()).toBe(false);
    stand(b, 0, -230);
    expect(b.buried()).toBe(true);
  });
});
