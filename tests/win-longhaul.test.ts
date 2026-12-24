import { DIFFICULTIES } from '../src/sim/campaign';
import { testWinnable } from './helpers';
import { longhaul } from './solve';

// Whether the mission can be played from the beginning to the end; see win-highwater.test.ts.
testWinnable('longhaul', 1, 1500, [1, 2, 3], DIFFICULTIES[0].power * 0.5, longhaul, 480_000);
