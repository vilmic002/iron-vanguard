import { DIFFICULTIES } from '../src/sim/campaign';
import { testWinnable } from './helpers';
import { highwater } from './solve';

// Whether the mission can be played from the beginning to the end. The pilot is alone and uses no cable, no shortcuts and
// no cover for a quarter of an hour, so it plays on Easy.
testWinnable('highwater', 2, 1700, [1, 2, 3], DIFFICULTIES[0].power, highwater, 180_000);
