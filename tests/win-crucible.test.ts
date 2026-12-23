import { DIFFICULTIES } from '../src/sim/campaign';
import { testWinnable } from './helpers';
import { crucible } from './solve';

// Whether the mission can be played from the beginning to the end; see win-highwater.test.ts.
testWinnable('crucible', 1, 2400, [2, 3], DIFFICULTIES[0].power * 0.5, crucible, 480_000);
