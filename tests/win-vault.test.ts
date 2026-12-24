import { DIFFICULTIES } from '../src/sim/campaign';
import { testWinnable } from './helpers';

// The pilot is alone and knows no panels, shortcuts or cover, so it plays on Easy, where it wins about every second time;
// on Normal a player won it twice with at least half of the armour left.
testWinnable('vault', 2, 1700, undefined, DIFFICULTIES[0].power, {}, 240_000);
