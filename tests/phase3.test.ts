import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { drop } from '../src/gfx/cinema';
import { defaultLoadout } from '../src/sim/loadout';
import { distance2d } from '../src/sim/vec';
import { NO_INPUT } from '../src/sim/battle';
import { MISSIONS } from '../src/sim/missions';
import { missionBattle, run } from './helpers';

const quiet = () => missionBattle('canyon', defaultLoadout('sakal'), 1);

describe('third round of changes', () => {
  it('the mech never hangs above the dropship', () => {
    const b = quiet();
    for (let t = 0; t < 2.5; t += 0.1) {
      const shot = drop(b.arena, MISSIONS.canyon, 10, t);
      const ground = b.arena.terrain.height(MISSIONS.canyon.start.x, MISSIONS.canyon.start.z);
      expect(ground + shot.mech.y + 10).toBeLessThan(shot.ship.y);
      expect(Math.hypot(shot.mech.x - shot.ship.x, shot.mech.z - shot.ship.z)).toBeLessThan(4);
    }
  });

  it('helicopters stay in the air', () => {
    const b = quiet();
    const heli = b.addVehicle(1, 'heli', { x: b.player.mech.x + 60, z: b.player.mech.z - 300 }, { sight: 2000 });
    run(b, NO_INPUT, 8);
    expect(heli.mech.y - b.arena.terrain.height(heli.mech.x, heli.mech.z)).toBeGreaterThan(12);
    expect(distance2d(heli.mech, b.player.mech)).toBeLessThan(290);
  });

  it('holding X selects the nearest enemy', () => {
    const b = quiet();
    const { mech } = b.player;
    b.addVehicle(1, 'scout', { x: mech.x + 90, z: mech.z });
    const near = b.addVehicle(1, 'scout', { x: mech.x - 45, z: mech.z });
    b.step(NO_INPUT, 1 / 60);
    b.selectNearest();
    expect(b.player.target).toBe(near);
  });

  it('an order without a target is refused, the same order twice is confirmed only once by voice', () => {
    const b = quiet();
    b.player.target = null;
    b.takeEvents();
    b.command('attack');
    expect(b.takeEvents().map((e) => e.type)).toEqual(['denied']);
    b.command('hold');
    b.command('hold');
    expect(b.takeEvents().filter((e) => e.type === 'radio')).toHaveLength(1);
  });

  it('every pack of recordings matches its index', () => {
    for (const name of ['fx', 'radio', 'computer1', 'computer2', 'computer3', 'computer4']) {
      expect(existsSync(`src/audio/${name}.pack`)).toBe(true);
      const pack = readFileSync(`src/audio/${name}.pack`);
      const index = Object.values(JSON.parse(readFileSync(`src/audio/${name}.json`, 'utf8')) as Record<string, [number, number]>);
      expect(index.reduce((sum, [, length]) => sum + length, 0)).toBe(pack.length);
    }
  });

  it('the computer can say everything it is asked to', () => {
    const source = readFileSync('src/audio/Sound.ts', 'utf8');
    const lines = JSON.parse(readFileSync('src/audio/computer1.json', 'utf8')) as Record<string, unknown>;
    const said = [...source.matchAll(/(?:say\(|warn\(.*, )'([A-Z][^']+)'/g)].map((m) => m[1]!);
    expect(said.length).toBeGreaterThan(5);
    expect(said.filter((s) => !(s in lines))).toEqual([]);
  });
});
