import { DIFFICULTIES } from '../src/sim/campaign';
import { testWinnable } from './helpers';
import { candles } from './solve';

// Whether the mission can be played from the beginning to the end; see win-highwater.test.ts.
testWinnable('candles', 1, 1800, [1, 2, 3], DIFFICULTIES[0].power * 0.5, candles, 480_000);
