import { Arena, type BuildingSpec, type Pool } from '../src/sim/arena';
import { Battle, NO_INPUT, type PlayerInput } from '../src/sim/battle';
import { defaultLoadout, type Loadout } from '../src/sim/loadout';
import { Terrain, type Flat } from '../src/sim/terrain';
import { distance2d } from '../src/sim/vec';
import type { Works } from '../src/sim/works';
import { idle, run } from './helpers';

export const FLOOR = 10;
/** A level field; `shape` can cut something into it. */
export function field(buildings: BuildingSpec[] = [], o: { shape?: Works['shape']; pools?: Pool[]; loadout?: Loadout; start?: { x: number; z: number } } = {}): Battle {
  const flats: Flat[] = [{ x: 0, z: 0, radius: 420, level: FLOOR }];
  const terrain = new Terrain('desert', 3, flats, [], 1152, o.shape ? { rooms: [], mouth: 0, shape: o.shape } : null);
  const b = new Battle({ arena: new Arena(terrain, buildings, null, [], o.pools), loadout: o.loadout ?? defaultLoadout('kondor'), start: o.start ?? { x: 0, z: 0 }, heading: 0, script: idle, enemyPower: 1, seed: 2 });
  b.fauna.herds.length = 0;
  return b;
}
export const go = (throttle: number, turn = 0): PlayerInput => ({ ...NO_INPUT, controls: { ...NO_INPUT.controls, throttle, turn } });
export const texts = (events: ReturnType<typeof run>) => events.flatMap((e) => (e.type === 'notice' || e.type === 'denied' ? [e.text] : []));

/** Aim by hand and fire the cable. */
export function shoot(b: Battle, at: { x: number; y: number; z: number }): void {
  const { mech, chassis } = b.player;
  mech.torsoYaw = Math.atan2(mech.x - at.x, mech.z - at.z) - mech.heading;
  mech.torsoPitch = Math.atan2(at.y - mech.y - chassis.hip - chassis.eye.y, distance2d(mech, at));
  run(b, NO_INPUT, 0.05);
  b.hook.use(b);
}
