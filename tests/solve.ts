import type { Battle } from '../src/sim/battle';
import type { Solve } from './helpers';

/** What a player would do at the puzzles of the long missions; the automatic pilot knows neither the cable nor panels. */
const move = (b: Battle, x: number, z: number) => void Object.assign(b.player.mech, { x, z, y: b.arena.footing(x, z) });
/** Blocks on all plates of a door */
export const load = (b: Battle, door: string) => {
  const blocks = b.arena.buildings.filter((x) => x.kind === 'block');
  b.plates.filter((p) => p.door === door).forEach((p, i) => {
    Object.assign(blocks[i]!, { x: p.building.x, z: p.building.z, y: p.building.y + 0.6 });
    b.arena.sort(blocks[i]!);
  });
};
const fell = (b: Battle) => b.arena.buildings.filter((x) => x.kind === 'derrick').forEach((o) => b.hook.fell(b, o, 0));

export const highwater: Solve = {
  'across the river': (b) => move(b, 70, 510),
  'three pumps': (b) => load(b, 'pumps'),
  'up to the dam': fell,
};
