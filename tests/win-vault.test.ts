import { DIFFICULTIES } from '../src/sim/campaign';
import { testWinnable } from './helpers';

// This mission is long, so its six attempts are shared by two files. The pilot is alone and knows no panels, shortcuts
// or cover, so it plays on Easy; on Normal a player won it twice with at least half of the armour left.
testWinnable('vault', 1, 1700, [1, 3, 5], DIFFICULTIES[0].power);
