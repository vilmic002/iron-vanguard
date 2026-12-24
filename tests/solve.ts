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
const unlock = (tag: string) => (b: Battle) => b.arena.buildings.filter((x) => x.tag === tag).forEach((x) => b.damageBuilding(x, 1e5));
export const dustline: Solve = {
  'gate codes': unlock('listening-gate'),
  'into the fortress': (b) => ['breach', 'fortress-gate'].forEach((tag) => unlock(tag)(b)),
  'war plans': unlock('citadel-gate'),
  // It never loads breaching rounds, and circles the keep for ever.
  'the keep': unlock('keep'),
};

/** What the engineers do while nobody looks. The pilot cannot sneak, so it takes the rest by force: one relay, the batteries, and the crater. */
const quietly = (...ids: string[]) => (b: Battle) => ids.forEach((id) => {
  const s = b.site(id);
  Object.assign(s, { worked: s.time, done: true });
});
export const deadair: Solve = {
  'three relays': quietly('town', 'crest'),
  'power of the three': quietly('steam', 'fuel', 'yard', 'reactor'),
  // Holding the crater is tried in deadair.test.ts.
  'Hold the crater': (b) => b.arena.buildings.filter((x) => x.kind === 'transmitter').forEach((x) => b.damageBuilding(x, 1e5)),
};

/** The pilot aims at buildings only when nobody else is there, and the harvester never waits for that. Deck and bridge are tried in longhaul.test.ts. */
export const longhaul: Solve = { 'Stop the harvester': unlock('track'), 'blow it up': quietly('fuel') };
export const candles: Solve = {
  // Somebody who has listened to the radio cuts the power first.
  'Destroy Tallow': unlock('line:tallow'),
  // It would chase the guards of the pad until the clock has run out. The other choice is tried in candles.test.ts.
  'Korrova, or': (b) => move(b, 34, -500),
};
// It is still behind somebody a long way off when the ramp opens.
export const lastlight: Solve = { 'Walk up the ramp': (b) => move(b, 0, 110) };

export const highwater: Solve = {
  'across the river': (b) => move(b, 70, 510),
  'three pumps': (b) => load(b, 'pumps'),
  'up to the dam': fell,
};

export const crucible: Solve = {
  'river of lava': (b) => move(b, -150, 352),
  'into the foundry': unlock('gate'),
  'casting hall': unlock('foundry'),
  'four furnaces': (b) => {
    const s = b.site('quench');
    Object.assign(s, { worked: s.time, done: true });
  },
};

export const undertow: Solve = {
  'into the station': unlock('outer'),
  'way to the reactor': unlock('heart'),
};
