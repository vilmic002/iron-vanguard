import { DIFFICULTIES } from '../src/sim/campaign';
import { testWinnable } from './helpers';
import { highwater } from './solve';

// Whether the mission can be played from the beginning to the end. The pilot is alone and uses no cable, no shortcuts and
// no cover for a quarter of an hour, so the enemy is weaker than on Easy. How hard it is, only people can tell.
testWinnable('highwater', 1, 2000, [1, 2, 3, 4], DIFFICULTIES[0].power * 0.5, highwater, 480_000);
