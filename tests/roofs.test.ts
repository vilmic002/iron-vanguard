import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { SHAPES } from '../src/gfx/Buildings';
import { CAMPAIGN_IDS, MISSION_IDS } from '../src/sim/missions';
import { defaultLoadout } from '../src/sim/loadout';
import { covers } from '../src/sim/arena';
import { missionBattle } from './helpers';

/** The arena knows a building as a block; what is drawn may have nothing in the middle of its top. */
describe('machines on roofs', () => {
  it.each([...MISSION_IDS, ...CAMPAIGN_IDS])('%s: nobody stands in the air', (id) => {
    const b = missionBattle(id, defaultLoadout('kondor'), 1);
    const floating: string[] = [];
    for (const u of b.units) {
      if (u.chassis.kind === 'air' || u.mech.y < b.arena.terrain.height(u.mech.x, u.mech.z) + 2) continue;
      const o = b.arena.buildings.find((x) => covers(x, u.mech.x, u.mech.z, 0) && Math.abs(x.y + x.h - u.mech.y) < 0.5);
      if (!o || !SHAPES[o.kind]) continue;
      const mesh = new Mesh(SHAPES[o.kind]().metal!, new MeshBasicMaterial({ side: 2 }));
      mesh.position.set(o.x, o.y, o.z);
      mesh.rotation.y = o.yaw + (o.turned ? Math.PI / 2 : 0);
      mesh.scale.set(o.wide, o.tall, o.deep);
      mesh.updateMatrixWorld(true);
      const hit = new Raycaster(new Vector3(u.mech.x, u.mech.y + 6, u.mech.z), new Vector3(0, -1, 0)).intersectObject(mesh)[0];
      const gap = hit ? u.mech.y - hit.point.y : Infinity;
      if (gap > 1.2) floating.push(`${u.name} on ${o.kind}: ${gap.toFixed(1)} m`);
    }
    expect(floating).toEqual([]);
  });
});
