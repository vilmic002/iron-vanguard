import { expect, it } from 'vitest';
import type { Battle } from '../src/sim/battle';
import { defaultLoadout } from '../src/sim/loadout';
import { defaultSets } from '../src/sim/sets';
import { commander } from './commander';
import { autoplay, missionBattle } from './helpers';

/** With a solution, even an empty one, the pilot keeps to the goal and does not hunt all over the map. */
const near = { Silence: () => {} };

function play(seed: number, orders: (b: Battle) => void): { won: boolean; held: boolean } {
  const loadout = defaultLoadout('sakal');
  Object.assign(loadout.weapons, { ra1: null, rt1: null, lt1: 'guided10' });
  loadout.sets = defaultSets(loadout.weapons);
  const b = missionBattle('divided', loadout, seed);
  orders(b);
  autoplay(b, 900, undefined, near);
  return { won: b.phase === 'won', held: b.objectives.find((o) => o.id === 'all')!.state === 'done' };
}

it('divided can be won by an automatic pilot whose lance gets orders', () => {
  const rows = [1, 2, 3, 4, 5, 6].map((seed) => play(seed, commander));
  expect(rows.filter((r) => r.won).length).toBeGreaterThanOrEqual(2);
  expect(rows.filter((r) => r.held).length).toBeGreaterThanOrEqual(4);
}, 120_000);

it('a lance that only follows does not hold all positions', () => {
  const rows = [1, 2, 3].map((seed) => play(seed, (b) => b.lance.follow(b, b.lance.roster(b))));
  expect(rows.filter((r) => r.held)).toEqual([]);
}, 120_000);
