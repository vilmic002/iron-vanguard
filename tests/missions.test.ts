import { describe, expect, it } from 'vitest';
import { defaultLoadout } from '../src/sim/loadout';
import { MISSION_IDS, MISSIONS, createArena, type MissionId } from '../src/sim/missions';
import { NO_INPUT } from '../src/sim/battle';
import { missionBattle, run } from './helpers';

const PLACES: Record<MissionId, { x: number; z: number }[]> = {
  canyon: [{ x: 90, z: -400 }, { x: -330, z: -120 }, { x: 420, z: -300 }],
  icefield: [{ x: 0, z: -430 }, { x: 330, z: -330 }, { x: -340, z: -300 }],
  harbor: [{ x: 0, z: -330 }, { x: 330, z: 60 }],
  arena: [{ x: 300, z: 0 }, { x: -300, z: 0 }],
};

describe('missions', () => {
  it.each(MISSION_IDS)('%s: every important place can be reached', (id) => {
    const m = MISSIONS[id];
    const arena = createArena(m);
    for (const p of PLACES[id]) expect(arena.pathLength('t', p, m.start, 0), JSON.stringify(p)).not.toBeNull();
    expect(arena.obstacle(m.start.x, m.start.z, arena.terrain.height(m.start.x, m.start.z), 6)).toBeNull();
  });

  it('icefield is lost when nobody defends', () => {
    const b = missionBattle('icefield', defaultLoadout('rys'), 3);
    for (const u of b.units) if (u.team === 0 && !u.player) u.ai!.order = 'hold';
    run(b, NO_INPUT, 420);
    expect(b.phase).toBe('lost');
  });

  it('arena sends growing waves', () => {
    const b = missionBattle('arena', defaultLoadout('sakal'), 1);
    run(b, NO_INPUT, 6);
    expect(b.hostiles().length).toBeGreaterThan(0);
    const first = b.hostiles().length;
    for (let wave = 0; wave < 4; wave++) {
      for (const u of b.hostiles()) u.deadFor = 0;
      run(b, NO_INPUT, 8.2);
    }
    expect(b.hostiles().length).toBeGreaterThan(first);
  });
});
