import { WebGLRenderer } from 'three';
import { World } from './gfx/World';
import { Battle, NO_INPUT } from './sim/battle';
import { defaultLoadout } from './sim/loadout';
import { MISSIONS, createArena, type MissionId } from './sim/missions';
import { createMech } from './sim/mech';
import type { ChassisId } from './sim/chassis';
const q = new URLSearchParams(location.search);
const m = MISSIONS[(q.get('m') ?? 'canyon') as MissionId];
const canvas = document.querySelector('canvas')!;
const r = new WebGLRenderer({ canvas, antialias: true });
r.setSize(innerWidth, innerHeight, false);
const arena = createArena(m);
const ch = (q.get('ch') ?? 'sakal') as ChassisId;
const b = new Battle({ arena, loadout: defaultLoadout(ch), start: m.start, heading: Number(q.get('h') ?? m.heading), script: { start() {}, update() {} }, enemyPower: 0, seed: 1 });
const w = new World(r, arena, m, ch);
const t0 = performance.now();
if (q.get('show')) {
  (['rys', 'sakal', 'kondor', 'kolos'] as const).forEach((id, i) => {
    const u = b.addMech(i % 2 ? 1 : 0, { ...defaultLoadout(id), paint: i }, { x: 0, z: 0 });
    const x = m.start.x - 21 + i * 13; const z = m.start.z - 27;
    Object.assign(u.mech, createMech(arena, x, z, Math.PI + 0.5 - i * 0.3)); u.ai!.order = 'hold'; u.mech.walked = i * 3; u.mech.speed = q.get('walk') ? 8 : 0;
  });
  if (q.get('veh')) { const t = b.addVehicle(1, 'tank', m.start); Object.assign(t.mech, createMech(arena, m.start.x + 9, m.start.z - 16, 2.4)); const v = b.addVehicle(1, 'turret', m.start); Object.assign(v.mech, createMech(arena, m.start.x - 14, m.start.z - 18, 3)); }
}
b.player.mech.torsoPitch = Number(q.get('p') ?? 0);
if (q.get('x')) Object.assign(b.player.mech, createMech(arena, Number(q.get('x')), Number(q.get('z')), Number(q.get('h') ?? 0)));
w.resize(innerWidth / innerHeight);
if (q.get('fx')) { const u = b.units[2]!; const d = (b as any).damageUnit.bind(b); d(b.units[1], 'la', 999, u); for (let i = 0; i < 9; i++) b.step({ ...NO_INPUT, fire: [true, true, true, true] }, 1 / 60); (b as any).destroy(b.units[3], b.player); b.units[4]!.mech.thrusting = true; }
const views = () => b.units.map((unit) => ({ unit, mech: unit.mech }));
w.handle(b.takeEvents(), b.player);
const steps = Number(q.get('n') ?? 3);
for (let i = 0; i < steps; i++) w.render(b, views(), b.projectiles, (q.get('cam') ?? 'cockpit') as any, 1 / 30);
document.title = `ready ${Math.round(performance.now() - t0)}ms calls ${r.info.render.calls} tris ${r.info.render.triangles}`;
