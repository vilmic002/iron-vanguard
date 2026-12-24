import { describe, expect, it } from 'vitest';
import { Mesh, Object3D, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { cabinParts } from '../src/gfx/cabins';
import { CABINS, NEAR, type MonitorId, type Screen } from '../src/gfx/layouts';
import { PAINTS } from '../src/gfx/mechShapes';
import { Arena, covers } from '../src/sim/arena';
import { Battle, NO_INPUT, type BattleEvent } from '../src/sim/battle';
import type { ChassisId } from '../src/sim/chassis';
import { standing } from '../src/sim/infantry';
import { defaultLoadout } from '../src/sim/loadout';
import { MISSIONS } from '../src/sim/missions';
import { NO_CONTROLS } from '../src/sim/mech';
import { DECK, toLine, VIADUCT } from '../src/sim/streets';
import { Terrain } from '../src/sim/terrain';
import { WEAPONS } from '../src/sim/weapons';
import { DT, idle, missionBattle } from './helpers';

const field = () => new Battle({
  arena: new Arena(new Terrain('city', 1, [{ x: 0, z: 0, radius: 400, level: 4 }])), loadout: defaultLoadout('sakal'),
  start: { x: 0, z: 100 }, heading: 0, script: idle, enemyPower: 0, seed: 1,
});

describe('infantry', () => {
  it('a rocket in its middle wipes out a squad, and one far away does nothing', () => {
    const b = field();
    const squad = b.infantry.add(b, 1, { x: 0, z: 0 });
    const before = standing(squad);
    b.infantry.hit(b, { x: 60, y: 4, z: 0 }, WEAPONS.rockets6, b.player);
    expect(standing(squad)).toBe(before);
    b.infantry.hit(b, { x: 0, y: 4, z: 0 }, WEAPONS.rockets6, b.player);
    expect(standing(squad)).toBe(0);
  });
  it('is trampled by a mech that walks over it', () => {
    const b = field();
    const squad = b.infantry.add(b, 1, { x: 0, z: 40 });
    const events: BattleEvent[] = [];
    for (let i = 0; i < 60 * 8; i++) {
      b.step({ ...NO_INPUT, controls: { ...NO_CONTROLS, throttle: 1 } }, DT);
      events.push(...b.takeEvents());
    }
    expect(b.player.mech.z).toBeLessThan(0);
    expect(standing(squad)).toBeLessThan(8);
    expect(events.some((e) => e.type === 'fallen')).toBe(true);
  });
});

describe('city', () => {
  const b = missionBattle('harbor', defaultLoadout('sakal'), 1);
  it('has buildings that are turned, and they are as solid as they look', () => {
    const turned = b.arena.buildings.filter((x) => Math.abs(Math.sin(x.yaw * 2)) > 0.2 && x.kind !== 'deck' && x.kind !== 'pier');
    expect(turned.length).toBeGreaterThan(100);
    const house = turned.find((x) => x.w > x.d * 1.3 || x.d > x.w * 1.3)!;
    expect(covers(house, house.x, house.z, 0)).toBe(true);
    const [w, d] = [house.w / 2, house.d / 2];
    const at = (u: number, v: number) => [house.x + u * Math.cos(house.yaw) + v * Math.sin(house.yaw), house.z - u * Math.sin(house.yaw) + v * Math.cos(house.yaw)] as const;
    for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      expect(covers(house, ...at(i * w * 0.95, j * d * 0.95), 0)).toBe(true);
      expect(covers(house, ...at(i * w * 1.05, j * d * 1.05), 0)).toBe(false);
    }
  });
  it('has a viaduct that carries a mech and lets another one pass below', () => {
    const p = VIADUCT[Math.floor(VIADUCT.length / 2)]!;
    expect(toLine(VIADUCT, p.x, p.z).distance).toBeLessThan(1);
    const above = b.arena.ground(p.x, p.z, 99);
    expect(above).toBeCloseTo(DECK, 0);
    expect(b.arena.ground(p.x, p.z, b.arena.terrain.height(p.x, p.z))).toBeLessThan(above - 10);
  });
});

it('stages of every mission are numbered without a gap and name a place or a number to go by', () => {
  for (const id of ['canyon', 'timber', 'icefield', 'harbor', 'valley'] as const) {
    const battle = missionBattle(id, defaultLoadout('sakal'), 1);
    const first = battle.objectives.find((o) => o.step === 1);
    expect(first, MISSIONS[id].name).toBeDefined();
    expect(first!.steps).toBeGreaterThan(1);
    expect(first!.marker ?? first!.progress, MISSIONS[id].name).toBeTruthy();
  }
});

describe.each(Object.entries(CABINS))('cabin of %s', (id, cabin) => {
  const camera = new PerspectiveCamera(50, 874 / 402, 0.01, 10);
  const boxes = (Object.entries(cabin.layout) as [MonitorId, Screen][]).map(([id, m]) => {
    const near = m.y < 0.4 ? NEAR : 1;
    const shell = new Object3D();
    shell.scale.x = 874 / 402 / 2;
    const s = new Object3D();
    shell.add(s);
    s.position.set(((m.x + m.w / 2) * 2 - 1) * near, (1 - (m.y + m.h / 2) * 2) * 0.5 * near, -near);
    s.rotation.set(m.pitch ?? 0, m.yaw ?? 0, m.roll ?? 0);
    shell.updateMatrixWorld(true);
    const p = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => new Vector3(i * m.w * near, (j * m.h * near) / 2, 0).applyMatrix4(s.matrixWorld).project(camera));
    const [xs, ys] = [p.map((v) => (v.x + 1) * 437), p.map((v) => (1 - v.y) * 201)];
    return { id, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  it('leaves the view around the reticle free', () => {
    const { room, hull, signals } = cabinParts(id as ChassisId, cabin, PAINTS[0]!);
    const solid = new Object3D().add(new Mesh(room.build()), new Mesh(hull.build()));
    solid.updateMatrixWorld(true);
    expect(signals).toHaveLength(3);
    for (let x = -0.4; x <= 0.4; x += 0.05) for (let y = -0.1; y <= 0.25; y += 0.05) {
      const hits = new Raycaster(new Vector3(), new Vector3(x, y, -1).normalize()).intersectObject(solid);
      expect(hits, `${x.toFixed(2)} ${y.toFixed(2)}`).toHaveLength(0);
    }
  });
  it('shows no ground between the nose of the mech and the dashboard', () => {
    const { room, hull } = cabinParts(id as ChassisId, cabin, PAINTS[0]!);
    const [inside, nose] = [new Mesh(room.build()), new Mesh(hull.build())];
    const seen = (part: Mesh, x: number, y: number) => new Raycaster(new Vector3(), new Vector3(x, y, -1).normalize()).intersectObject(part).length > 0;
    for (let x = -0.89; x < 0.9; x += 0.02) {
      let below = false;
      for (let y = -0.1; y > -0.36; y -= 0.002) {
        const own = seen(nose, x, y);
        if (below) expect(own || seen(inside, x, y), `${x.toFixed(2)} ${y.toFixed(3)}`).toBe(true);
        below ||= own;
      }
    }
  });
  it('shows every screen whole on an iPhone, none over another or over the reticle', () => {
    for (const a of boxes) {
      expect(a.x0, a.id).toBeGreaterThan(20);
      expect(a.x1, a.id).toBeLessThan(854);
      expect(a.y0, a.id).toBeGreaterThan(-2);
      expect(a.y1, a.id).toBeLessThan(404);
      expect(a.x1 > 380 && a.x0 < 494 && a.y1 > 130 && a.y0 < 272, a.id).toBe(false);
      for (const c of boxes) if (c !== a) expect(a.x1 > c.x0 + 6 && c.x1 > a.x0 + 6 && a.y1 > c.y0 + 6 && c.y1 > a.y0 + 6, `${a.id} ${c.id}`).toBe(false);
    }
  });
});
