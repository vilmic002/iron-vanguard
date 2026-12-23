import { DIFFICULTIES } from '../src/sim/campaign';
import { testWinnable } from './helpers';
import { undertow } from './solve';

// Whether the mission can be played from the beginning to the end; see win-highwater.test.ts.
testWinnable('undertow', 1, 2400, [1, 2, 3], DIFFICULTIES[0].power * 0.5, undertow, 240_000);
