import { DIFFICULTIES } from '../src/sim/campaign';
import { testWinnable } from './helpers';
import { lastlight } from './solve';

// Whether the mission can be played from the beginning to the end; see win-highwater.test.ts.
testWinnable('lastlight', 1, 1500, [1, 2, 3], DIFFICULTIES[0].power * 0.5, lastlight, 480_000);
