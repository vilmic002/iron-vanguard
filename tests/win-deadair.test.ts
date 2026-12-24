import { DIFFICULTIES } from '../src/sim/campaign';
import { testWinnable } from './helpers';
import { deadair } from './solve';

// Whether the mission can be played from the beginning to the end; see win-highwater.test.ts.
testWinnable('deadair', 1, 2600, [1, 2, 3], DIFFICULTIES[0].power * 0.5, deadair, 480_000);
