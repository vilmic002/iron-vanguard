import { describe, expect, it } from 'vitest';
import { createAi, think } from '../src/sim/ai';
import { Battle, NO_INPUT, PLAYER_ARMOR, type BattleEvent, type PlayerInput } from '../src/sim/battle';
import { cameraPose, direction, rayMech, rayTerrain, torsoPoint, towards } from '../src/sim/geometry';
import { createMech } from '../src/sim/mech';
import { Terrain } from '../src/sim/terrain';
import { WEAPONS, type WeaponId } from '../src/sim/weapons';

const DT = 1 / 60;
const terrain = new Terrain();
const firing = (...ids: WeaponId[]): PlayerInput => ({
  ...NO_INPUT,
  fire: { laser: ids.includes('laser'), cannon: ids.includes('cannon'), missiles: ids.includes('missiles') },
});

function run(b: Battle, input: PlayerInput, seconds: number): BattleEvent[] {
  const events: BattleEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    b.step(input, DT);
    events.push(...b.takeEvents());
  }
  return events;
}

/** Battle with one passive enemy straight under the player's reticle. */
function duel(mode: 'chase' | 'cockpit', distance = 60): Battle {
  const b = new Battle(terrain, 1);
  b.cameraMode = mode;
  run(b, NO_INPUT, 3.1);
  const enemy = b.units.find((u) => !u.player)!;
  enemy.shutdown = true;
  enemy.heat = 1e9;
  const pose = cameraPose(b.player.mech, mode, terrain);
  const d = direction(pose.yaw, 0);
  Object.assign(enemy.mech, createMech(terrain, pose.x + d.x * distance, pose.z + d.z * distance));
  // Tilt the torso until the reticle rests on the enemy.
  for (let i = 0; i < 60 && !b.target; i++) {
    b.step({ ...NO_INPUT, controls: { ...NO_INPUT.controls, torsoPitch: -0.3 } }, DT);
  }
  expect(b.target).toBe(enemy);
  b.takeEvents();
  return b;
}

describe('geometry', () => {
  it('hits a mech cylinder from the side and misses beside or above it', () => {
    const m = { ...createMech(terrain), x: 0, y: 0, z: -50 };
    expect(rayMech({ x: 0, y: 5, z: 0 }, { x: 0, y: 0, z: -1 }, 100, m)).toBeCloseTo(47.7);
    expect(rayMech({ x: 3, y: 5, z: 0 }, { x: 0, y: 0, z: -1 }, 100, m)).toBeNull();
    expect(rayMech({ x: 0, y: 12, z: 0 }, { x: 0, y: 0, z: -1 }, 100, m)).toBeNull();
    expect(rayMech({ x: 0, y: 5, z: 0 }, { x: 0, y: 0, z: -1 }, 40, m)).toBeNull();
  });
  it('finds the ground below', () => {
    const h = terrain.height(10, 10);
    expect(rayTerrain({ x: 10, y: h + 20, z: 10 }, { x: 0, y: -1, z: 0 }, 50, terrain)).toBeCloseTo(20, 1);
  });
  it('places muzzles in front of the torso', () => {
    const p = torsoPoint({ ...createMech(terrain), heading: Math.PI / 2 }, { x: 0, y: 1, z: -3 });
    expect(p.x).toBeCloseTo(-3);
    expect(p.z).toBeCloseTo(0);
  });
});

describe('weapons', () => {
  for (const mode of ['chase', 'cockpit'] as const) {
    for (const id of ['laser', 'cannon'] as const) {
      it(`${id} hits what the reticle marks in ${mode} view`, () => {
        const b = duel(mode);
        const enemy = b.target!;
        const full = enemy.armor;
        b.step(firing(id), DT);
        run(b, NO_INPUT, 1);
        expect(enemy.armor).toBeCloseTo(full - WEAPONS[id].damage);
      });
    }
  }
  it('missiles scatter but mostly land at medium range', () => {
    const b = duel('chase');
    b.step(firing('missiles'), DT);
    run(b, NO_INPUT, 3);
    expect(b.record.shots.missiles).toBe(8);
    expect(b.record.hits.missiles).toBeGreaterThanOrEqual(4);
  });
  it('respects the cooldown', () => {
    const b = new Battle(terrain);
    run(b, firing('laser'), 1);
    expect(b.record.shots.laser).toBe(1);
  });
});

describe('heat', () => {
  it('shuts the mech down, blocks it, and lets it restart', () => {
    const b = new Battle(terrain);
    let seconds = 0;
    while (!b.player.shutdown && seconds < 60) {
      b.step(firing('laser', 'cannon', 'missiles'), DT);
      seconds += DT;
    }
    expect(seconds).toBeGreaterThan(5);
    expect(seconds).toBeLessThan(20);
    const shots = b.record.shots.laser;
    const events = run(b, firing('laser'), 3);
    expect(b.record.shots.laser).toBe(shots);
    expect(events.some((e) => e.type === 'restart')).toBe(false);
    expect(run(b, NO_INPUT, 2.5).some((e) => e.type === 'restart')).toBe(true);
  });
  it('allows steady cannon fire', () => {
    const b = new Battle(terrain);
    run(b, firing('cannon'), 30);
    expect(b.record.shutdowns).toBe(0);
  });
});

describe('battle', () => {
  it('is lost by a player who does nothing', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const b = new Battle(terrain, seed);
      const events = run(b, NO_INPUT, 240);
      expect(b.phase, `seed ${seed}`).toBe('lost');
      expect(b.time).toBeGreaterThan(25);
      expect(events.filter((e) => e.type === 'lost')).toHaveLength(1);
    }
  });

  it('can be won by a competent pilot, through all waves', () => {
    const results = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => {
      const b = new Battle(terrain, seed);
      const ai = createAi(() => 0.5);
      b.cameraMode = 'cockpit';
      for (let i = 0; i < 400 * 60 && b.phase === 'fighting'; i++) {
        const enemy = b.units
          .filter((u) => !u.player && u.deadFor === null)
          .sort((p, q) => Math.hypot(p.mech.x - b.player.mech.x, p.mech.z - b.player.mech.z)
            - Math.hypot(q.mech.x - b.player.mech.x, q.mech.z - b.player.mech.z))[0];
        if (!enemy) {
          b.step(NO_INPUT, DT);
          continue;
        }
        const see = () => {
          const from = { x: b.player.mech.x, y: b.player.mech.y + 7, z: b.player.mech.z };
          const { dir, distance } = towards(from, { x: enemy.mech.x, y: enemy.mech.y + 6, z: enemy.mech.z });
          return rayTerrain(from, dir, distance, terrain) === null;
        };
        const orders = think(b.player, enemy, ai, terrain, () => 0.5, see, DT);
        const { heat } = b.player;
        b.step({
          controls: orders.controls,
          fire: { laser: !!b.target && heat < 75, cannon: !!orders.fire || !!b.target, missiles: !!b.target && heat < 60 },
        }, DT);
      }
      return { seed, phase: b.phase, time: Math.round(b.time), armor: Math.round(b.player.armor), ...b.record };
    });
    if (process.env.SHOW) console.table(results.map(({ seed, phase, time, armor, kills, shutdowns, shots, hits }) => ({ seed, phase, time, armor, kills, shutdowns, shots: Object.values(shots).join('/'), hits: Object.values(hits).join('/') })));
    expect(results.every((r) => r.phase !== 'fighting')).toBe(true);
    expect(results.filter((r) => r.phase === 'won').length).toBeGreaterThanOrEqual(4);
  });

  it('starts at full armor', () => {
    expect(new Battle(terrain).player.armor).toBe(PLAYER_ARMOR);
  });
});
