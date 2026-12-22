import { describe, expect, it } from 'vitest';
import { Arena, type BuildingSpec } from '../src/sim/arena';
import { Battle, NO_INPUT } from '../src/sim/battle';
import { DIFFICULTIES } from '../src/sim/campaign';
import type { ChassisId } from '../src/sim/chassis';
import { sustain } from '../src/sim/crowd';
import { defaultLoadout } from '../src/sim/loadout';
import { LEVELS, levelFor, type Tactics } from '../src/sim/tactics';
import { Terrain } from '../src/sim/terrain';
import { alive, centre, type Unit } from '../src/sim/unit';
import { bearing, wrapAngle, type Vec2 } from '../src/sim/vec';
import { DT, autoplay, idle, missionBattle } from './helpers';

/** The player stands in the middle of a plain. */
function plain(tactics: Tactics, seed: number, buildings: BuildingSpec[] = []): Battle {
  const arena = new Arena(new Terrain('desert', 1, [{ x: 0, z: 0, radius: 800, level: 0 }]), buildings);
  return new Battle({ arena, loadout: defaultLoadout('sakal'), start: { x: 0, z: 0 }, heading: 0, script: idle, enemyPower: 0, seed, tactics });
}
const enemy = (b: Battle, at: Vec2, kind: ChassisId = 'sakal'): Unit => b.addMech(1, defaultLoadout(kind), at, { sight: 2000 });
/** Damaged, but far from destroyed */
function wound(u: Unit): void {
  for (const s of Object.values(u.sections)) {
    s.armor = 0;
    s.core *= 0.9;
  }
}
/** Step until something is true; tells whether it ever was. */
function until(b: Battle, seconds: number, check: () => boolean, care = true): boolean {
  for (let i = 0; i < seconds * 60; i++) {
    if (care) sustain(b);
    b.step(NO_INPUT, DT);
    if (check()) return true;
  }
  return false;
}
const doing = (u: Unit, id: string) => u.ai!.plan?.maneuver.id === id;
/** A row of houses behind the enemies */
const HOUSES: BuildingSpec[] = [-60, 0, 60].map((x) => ({ kind: 'blockA', x, z: -190 }));

describe('tactics', () => {
  it('every difficulty has its own level', () => {
    expect(DIFFICULTIES.map((d) => levelFor(d.power))).toEqual([LEVELS.easy, LEVELS.normal, LEVELS.hard]);
  });

  it('a damaged mech goes where the player cannot see it', () => {
    let hidden = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const b = plain(LEVELS.hard, seed, HOUSES);
      const u = enemy(b, { x: 20, z: -150 });
      wound(u);
      const there = until(b, 25, () => (u.ai!.plan?.there ?? 0) > 0.5, false);
      if (there && !b.arena.clear(centre(b.player), centre(u))) hidden++;
    }
    expect(hidden).toBeGreaterThanOrEqual(4);
  });

  it('no cover is found on a plain, and the fight goes on', () => {
    const b = plain(LEVELS.hard, 1);
    const u = enemy(b, { x: 20, z: -150 });
    wound(u);
    expect(until(b, 15, () => u.ai!.plan !== null, false)).toBe(false);
    expect(alive(u)).toBe(true);
    expect(u.target).toBe(b.player);
  });

  it('one goes round the player while another keeps him busy', () => {
    let round = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const b = plain(LEVELS.hard, seed);
      const pair = [enemy(b, { x: -15, z: -150 }), enemy(b, { x: 15, z: -150 })];
      let both = false;
      const done = until(b, 60, () => {
        both ||= pair.every((u) => doing(u, 'flank'));
        const [p, q] = pair.map((u) => bearing(b.player.mech, u.mech)) as [number, number];
        return Math.abs(wrapAngle(p - q)) > 1.7;
      });
      expect(both).toBe(false);
      if (done) round++;
    }
    expect(round).toBeGreaterThanOrEqual(4);
  });

  it('on Easy and alone nobody goes round, and a Colossus never hides', () => {
    const easy = plain(LEVELS.easy, 1);
    const pair = [enemy(easy, { x: -15, z: -150 }), enemy(easy, { x: 15, z: -150 })];
    expect(until(easy, 30, () => pair.some((u) => doing(u, 'flank')))).toBe(false);
    const single = plain(LEVELS.hard, 1);
    const one = enemy(single, { x: 0, z: -150 });
    expect(until(single, 30, () => doing(one, 'flank'))).toBe(false);
    const b = plain(LEVELS.hard, 1, HOUSES);
    const big = enemy(b, { x: 20, z: -150 }, 'kolos');
    wound(big);
    expect(until(b, 20, () => doing(big, 'cover'), false)).toBe(false);
  });

  it('a single machine can be cleverer than its side', () => {
    const b = plain(LEVELS.plain, 1);
    const pair = [enemy(b, { x: -15, z: -150 }), enemy(b, { x: 15, z: -150 })];
    pair[0]!.ai!.tactics = LEVELS.hard;
    let other = false;
    expect(until(b, 60, () => {
      other ||= pair[1]!.ai!.plan !== null;
      return doing(pair[0]!, 'flank');
    })).toBe(true);
    expect(other).toBe(false);
  });

  it('whoever meets the player wakes its friends nearby', () => {
    const b = plain(LEVELS.hard, 1);
    const first = b.addMech(1, defaultLoadout('sakal'), { x: 0, z: -195 }, { sight: 200 });
    const near = b.addMech(1, defaultLoadout('sakal'), { x: 0, z: -245 }, { sight: 200 });
    const far = b.addMech(1, defaultLoadout('sakal'), { x: 0, z: -390 }, { sight: 200 });
    until(b, 0.7, () => false);
    expect([first, near, far].map((u) => u.target !== null)).toEqual([true, true, false]);
  });

  it('the automatic pilot of the tests stays as it was, so that it still measures the enemy', () => {
    const b = missionBattle('timber', defaultLoadout('sakal'), 1);
    const step = b.step.bind(b);
    let planned = false;
    b.step = (input, dt) => {
      step(input, dt);
      planned ||= b.player.ai !== null && (b.player.ai.plan !== null || b.player.ai.pins);
    };
    autoplay(b, 120);
    expect(b.record.shots).not.toEqual({});
    expect(planned).toBe(false);
  }, 30_000);
});
