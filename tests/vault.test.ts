import { describe, expect, it } from 'vitest';
import type { Building } from '../src/sim/arena';
import { NO_INPUT, PANEL, type Battle } from '../src/sim/battle';
import { defaultLoadout } from '../src/sim/loadout';
import type { SectionId } from '../src/sim/chassis';
import { condition, type Unit } from '../src/sim/unit';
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

/** Cold Vault together with the tools and with mechs that are put out of action */
describe('Cold Vault with the other parts of the game', () => {
  const lose = (b: Battle, u: Unit, ...ids: SectionId[]) => {
    for (const id of ids) (b as never as { damageUnit(...a: unknown[]): void }).damageUnit(u, id, 1e4, b.player, 'laserL');
  };

  it('mechs, towers and vehicles that are out of action count as cleared', () => {
    const b = missionBattle('vault', defaultLoadout('sakal'), 1);
    b.step(NO_INPUT, DT);
    const goal = b.objectives.find((o) => o.step === 1)!;
    for (const u of b.hostiles('rim')) lose(b, u, u.sections.head ? 'head' : 'ct');
    for (const s of b.infantry.of(1)) if (s.tag === 'rim') for (const p of s.soldiers) p.down = 0;
    expect(b.hostiles('rim')).toEqual([]);
    run(b, NO_INPUT, 1);
    expect(goal.state).toBe('done');
  });

  it('a turret keeps sleeping without power, whether it has its guns or not', () => {
    const b = missionBattle('vault', defaultLoadout('sakal'), 1);
    const inside = b.hostiles().find((u) => u.chassis.id === 'turret' && u.mech.z < 0)!;
    b.units = [b.player, inside];
    for (const g of tagged(b, 'power')) b.damageBuilding(g, 9999);
    b.step(NO_INPUT, DT);
    stand(b, inside.mech.x - 25, inside.mech.z + 25);
    expect(run(b, NO_INPUT, 6).some((e) => e.type === 'fire' && e.unit === inside)).toBe(false);
    lose(b, inside, 'head');
    run(b, NO_INPUT, 2);
    expect([inside.disabled, b.dark]).toEqual([true, true]);
  });

  it('a door does not close on an abandoned mech', () => {
    const b = empty();
    const door = tagged(b, 'shutter')[0]!;
    const u = b.addMech(1, defaultLoadout('sakal'), { x: door.x, z: door.z });
    Object.assign(u.mech, { x: door.x, z: door.z, y: b.arena.ground(door.x, door.z, -30) });
    lose(b, u, 'head');
    expect(b.moveDoors('shutter', false)).toBe(false);
  });

  it('a decoy thrown in the hall lands on its floor, also when a wall is aimed at', () => {
    const loadout = defaultLoadout('sakal');
    loadout.tools = ['decoy'];
    const b = missionBattle('vault', loadout, 1);
    b.units = [b.player];
    stand(b, 0, -230);
    const floor = b.player.mech.y;
    for (const aim of [{ x: 30, y: floor + 1, z: -260 }, { x: 125, y: floor + 12, z: -230 }]) {
      b.decoys = [];
      b.player.devices.decoy!.charge = 1;
      b.player.devices.decoy!.active = 0;
      b.player.aim = aim;
      b.activate('decoy');
      expect(b.decoys.length).toBe(1);
      expect(Math.abs(b.decoys[0]!.to.y - floor)).toBeLessThan(3);
    }
  });

  it('the headlight works in the dark hall', () => {
    const b = empty();
    stand(b, 0, -230);
    b.dark = true;
    b.toggleLamp();
    run(b, NO_INPUT, 1);
    expect(b.player.lamp).toBe(true);
  });
});
