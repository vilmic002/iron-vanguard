import type { Battle } from '../src/sim/battle';
import { MISSIONS } from '../src/sim/missions';
import { alive } from '../src/sim/unit';
import { distance2d } from '../src/sim/vec';

const WEST = { id: 'p-west', at: { x: -410, z: -135 }, face: 1.2 };
const FORK = { id: 'p-fork', at: { x: 60, z: -80 }, face: 0 };
const EAST = { id: 'p-east', at: { x: 420, z: -95 }, face: -1.2 };

/** Gives the orders of a simple plan for Divided Front, as somebody with the view from above would. The automatic pilot plays the player's own mech meanwhile. */
export function commander(b: Battle): void {
  let stage = '';
  let look = 0;
  const step = b.step.bind(b);
  const lance = b.lance.roster(b);
  const [ember, anvil, talon] = MISSIONS.divided.lance!.map(({ name }) => lance.find((u) => u.name === name)!);
  const fit = (...units: typeof lance) => units.filter(alive);
  b.step = (input, dt) => {
    const now = b.objectives.find((o) => o.state === 'active' && o.step)?.text ?? '';
    if (now && now !== stage) {
      stage = now;
      if (now.startsWith('Silence')) {
        b.lance.give(b, fit(ember!, anvil!), 'push', { at: { x: -420, z: -160 } });
        b.lance.follow(b, fit(talon!));
      } else if (now.startsWith('Hold')) {
        for (const [u, p] of [[anvil!, WEST], [talon!, EAST], [ember!, FORK]] as const) b.lance.give(b, fit(u), 'push', p);
      } else if (now.startsWith('Destroy')) b.lance.follow(b, fit(...lance));
    }
    // Whoever is nearest helps out where a position falls.
    if (stage.startsWith('Hold') && b.time > look) {
      look = b.time + 4;
      const falls = [WEST, FORK, EAST].find((p) => {
        const o = b.objectives.find((q) => q.id === p.id);
        return o?.state === 'active' && parseInt(o.progress ?? '100') < 85 && !lance.some((u) => alive(u) && distance2d(b.lance.steps(u).at(-1)?.to ?? u.mech, p.at) < 85);
      });
      const helper = falls && fit(...lance).sort((u, v) => distance2d(u.mech, falls.at) - distance2d(v.mech, falls.at))[0];
      if (helper) b.lance.give(b, [helper], 'move', falls);
    }
    step(input, dt);
  };
}
