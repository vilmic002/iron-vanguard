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

/** Codes, cable or claws: somebody who thinks gets through a gate. */
const unlock = (tag: string) => (b: Battle) => void b.moveDoors(tag, true);
export const dustline: Solve = {
  'gate codes': unlock('listening-gate'),
  'into the fortress': (b) => b.arena.buildings.filter((x) => x.tag === 'breach' || x.tag === 'fortress-gate').forEach((x) => b.damageBuilding(x, 1e5)),
  'war plans': unlock('citadel-gate'),
  // It never loads breaching rounds, and circles the keep for ever.
  'the keep': (b) => b.arena.buildings.filter((x) => x.tag === 'keep').forEach((x) => b.damageBuilding(x, 1e5)),
};

export const highwater: Solve = {
  'across the river': (b) => move(b, 70, 510),
  'three pumps': (b) => load(b, 'pumps'),
  'up to the dam': fell,
};
