import { describe, expect, it } from 'vitest';
import { NO_INPUT, type Battle } from '../src/sim/battle';
import { SHIELD, defaultLoadout, problems, type DeviceId, type GearId } from '../src/sim/loadout';
import { cameraPose } from '../src/sim/camera';
import type { SectionId } from '../src/sim/chassis';
import { condition } from '../src/sim/unit';
import { wrapAngle } from '../src/sim/vec';
import { WEAPONS, type WeaponId } from '../src/sim/weapons';
import { missionBattle, run } from './helpers';

const hurt = (b: Battle, damage: number) => (b as unknown as { damageUnit(...a: unknown[]): void }).damageUnit(b.player, 'ct', damage, b.player);
const battle = (device: DeviceId | null, weapons: Record<string, WeaponId> = {}) => {
  const l = defaultLoadout('kondor');
  if (device) l.tools = [device];
  Object.assign(l.weapons, weapons);
  const b = missionBattle('canyon', l, 1);
  b.units = b.units.filter((u) => u.tag !== 'company');
  for (const u of b.units) if (u.team === 1 && u.ai) u.ai.sight = 0;
  return b;
};

describe('equipment used by hand', () => {
  it('a mech carries each tool once and as many as it has places for', () => {
    const l = (tools: GearId[]) => ({ ...defaultLoadout('kolos'), tools, armor: 5 });
    expect(problems(l(['shield', 'cloak', 'emp']))).toEqual([]);
    expect(problems(l(['shield', 'shield']))).not.toEqual([]);
    expect(problems(l(['shield', 'cloak', 'emp', 'smoke']))).not.toEqual([]);
  });

  it('two devices work and recharge side by side', () => {
    const l = defaultLoadout('kolos');
    l.tools = ['shield', 'emp'];
    const b = missionBattle('range', l, 1);
    const { devices } = b.player;
    b.activate('emp');
    b.activate('shield');
    expect(devices.shield!.active).toBeGreaterThan(0);
    run(b, NO_INPUT, 1);
    expect(devices.emp!.active).toBe(0);
    expect(devices.emp!.charge).toBeGreaterThan(0);
    expect(devices.shield!.active).toBeGreaterThan(5);
  });

  it('flares lead missiles astray and break the lock', () => {
    const b = battle(null);
    const { player } = b;
    b.units = [player];
    const truck = b.addVehicle(1, 'truck', { x: player.mech.x, z: player.mech.z - 200 }, { sight: 900 });
    for (let i = 0; i < 60 * 30 && !b.projectiles.some((p) => p.target === player); i++) b.step(NO_INPUT, 1 / 60);
    expect(b.projectiles.some((p) => p.target === player)).toBe(true);
    b.flare();
    b.step(NO_INPUT, 1 / 60);
    expect(b.projectiles.some((p) => p.target === player)).toBe(false);
    expect(truck.lock).toBeLessThan(0.1);
  });

  it('the shield absorbs damage and then recharges', () => {
    const b = battle('shield');
    b.activate();
    const before = condition(b.player);
    hurt(b, SHIELD - 5);
    expect(condition(b.player)).toBe(before);
    hurt(b, 15);
    expect(condition(b.player)).toBeLessThan(before);
    expect(b.player.devices.shield!.active).toBe(0);
    b.activate();
    expect(b.player.devices.shield!.active).toBe(0);
    run(b, NO_INPUT, 33);
    expect(b.player.devices.shield!.charge).toBe(1);
  });

  it('whoever saw it cloak still knows where it stands, and loses it only when it gets away', () => {
    const look = (away: number) => {
      const b = battle('cloak');
      const { player } = b;
      const tank = b.addVehicle(1, 'tank', { x: player.mech.x, z: player.mech.z - 200 }, { sight: 900 });
      tank.mech.heading = Math.PI;
      // A hit would make the cloak flicker.
      tank.ai!.hold = 1e6;
      run(b, NO_INPUT, 4);
      b.activate();
      run(b, NO_INPUT, 1);
      expect(tank.target).toBe(player);
      expect(b.tracked).toBe(true);
      player.mech.x += away;
      run(b, NO_INPUT, 3);
      return [tank.target === player, b.tracked];
    };
    expect(look(0)).toEqual([true, true]);
    expect(look(60)).toEqual([false, false]);
  });

  it('nobody sees a cloaked mech from afar until it fires', () => {
    const b = battle('cloak');
    const { player } = b;
    const tank = b.addVehicle(1, 'tank', { x: player.mech.x, z: player.mech.z - 200 }, { sight: 900 });
    // Nobody else may shoot at it.
    b.units = b.units.filter((u) => u === player || u === tank);
    tank.mech.heading = Math.PI;
    tank.ai!.hold = 1e6;
    run(b, NO_INPUT, 4);
    expect(tank.target).toBe(player);
    b.activate();
    run(b, NO_INPUT, 16);
    expect(tank.target).not.toBe(player);
    run(b, { ...NO_INPUT, fire: [true, true, true, true] } as never, 0.5);
    expect(player.devices.cloak!.active).toBe(0);
  });
});

describe('cloak battery', () => {
  it('can be switched off and on, drains, and charges again', () => {
    const b = battle('cloak');
    const { player } = b;
    b.activate();
    expect(player.devices.cloak!.active).toBeGreaterThan(0);
    run(b, NO_INPUT, 5);
    const left = player.devices.cloak!.charge;
    expect(left).toBeLessThan(0.95);
    expect(left).toBeGreaterThan(0.7);
    b.activate();
    expect(player.devices.cloak!.active).toBe(0);
    b.activate();
    expect(player.devices.cloak!.active).toBeGreaterThan(0);
    b.activate();
    run(b, NO_INPUT, 12);
    expect(player.devices.cloak!.charge).toBe(1);
    b.activate();
    run(b, NO_INPUT, 60);
    expect(player.devices.cloak!.active).toBe(0);
  });
});

describe('sniper mode', () => {
  const PLACES: [SectionId, side: number, height: number][] = [['ct', 0, 0.65], ['lt', -0.5, 0.65], ['rt', 0.5, 0.65], ['la', -0.88, 0.65], ['ra', 0.88, 0.65], ['ll', -0.4, 0.25], ['rl', 0.4, 0.25], ['head', 0, 0.92]];
  it.each(PLACES)('a shot at the %s hits it', (id, side, height) => {
    const b = missionBattle('range', defaultLoadout('lelek'), 1);
    b.assist = 2;
    b.tracking = false;
    const foe = b.units.find((u) => u.chassis.id === 'kondor')!;
    const m = b.player.mech;
    Object.assign(m, { x: foe.mech.x, z: foe.mech.z + 300, heading: 0, torsoYaw: 0, torsoPitch: 0 });
    Object.assign(foe.mech, { heading: 0, torsoYaw: 0 });
    b.units = [b.player, foe];
    const at = { x: foe.mech.x + side * foe.chassis.radius, y: foe.mech.y + height * foe.chassis.height, z: foe.mech.z };
    b.precise = true;
    run(b, NO_INPUT, 0.05);
    for (let i = 0; i < 3; i++) {
      const pose = cameraPose(m, b.player.chassis, b.cameraMode, b.arena);
      m.torsoYaw = wrapAngle(Math.atan2(-(at.x - pose.x), -(at.z - pose.z)) - m.heading);
      m.torsoPitch = Math.atan2(at.y - pose.y, Math.hypot(at.x - pose.x, at.z - pose.z));
    }
    run(b, NO_INPUT, 0.05);
    expect(b.aimedPart).toBe(id);
    const before = foe.sections[id]!.armor;
    run(b, { ...NO_INPUT, fire: [true, false, false, false] }, 0.05);
    run(b, NO_INPUT, 1);
    expect(foe.sections[id]!.armor).toBeLessThan(before);
    for (const [other, s] of Object.entries(foe.sections)) if (other !== id) expect(s.armor).toBe(s.maxArmor);
  });
});

describe('new weapons', () => {
  it('the arc projector shuts a hot target down', () => {
    const b = battle(null);
    const { player } = b;
    const foe = b.units.find((u) => u.team === 1 && u.chassis.kind === 'mech') ?? b.addVehicle(1, 'tank', { x: player.mech.x, z: player.mech.z - 100 }, {});
    for (let i = 0; i < 12 && !foe.shutdown; i++) (b as never as { impact(...a: unknown[]): void }).impact('arc', WEAPONS.arc, { x: foe.mech.x, y: foe.mech.y + 5, z: foe.mech.z }, player, foe, null);
    expect(foe.shutdown).toBe(true);
  });

  it('the mortar hits a target behind a hill', () => {
    const b = battle(null, { rt: 'mortar' });
    const { player } = b;
    const slot = player.mounts.find((m) => m.spec.type === 'missile');
    expect(slot).toBeDefined();
    Object.assign(slot!, { id: 'mortar', spec: WEAPONS.mortar, group: 1 });
    player.mounts = [slot!];
    const yaw = player.mech.heading;
    const foe = b.addVehicle(1, 'turret', { x: player.mech.x - Math.sin(yaw) * 230, z: player.mech.z - Math.cos(yaw) * 230 }, {});
    foe.ai!.sight = 0;
    player.target = foe;
    const before = condition(foe);
    run(b, { ...NO_INPUT, fire: [true, false, false, false] } as never, 14);
    expect(condition(foe)).toBeLessThan(before);
  });
});
