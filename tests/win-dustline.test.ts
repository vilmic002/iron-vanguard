import { DIFFICULTIES } from '../src/sim/campaign';
import { testWinnable } from './helpers';
import { dustline } from './solve';

// Whether the mission can be played from the beginning to the end; see win-highwater.test.ts.
testWinnable('dustline', 1, 2800, [1, 2, 4], DIFFICULTIES[0].power * 0.5, dustline, 480_000);
