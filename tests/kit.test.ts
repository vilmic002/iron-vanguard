import { assign, defaultSets } from '../src/sim/sets';
import { describe, expect, it } from 'vitest';
import { NO_INPUT, type Battle, type PlayerInput } from '../src/sim/battle';
import { cameraPose } from '../src/sim/camera';
import type { ChassisId } from '../src/sim/chassis';
import { defaultLoadout, fits, type Loadout } from '../src/sim/loadout';
import { CHASSIS } from '../src/sim/chassis';
import { alive, centre, condition, type Unit } from '../src/sim/unit';
import { towards, wrapAngle } from '../src/sim/vec';
import { WEAPONS, strength, type WeaponId } from '../src/sim/weapons';
import { missionBattle, run } from './helpers';

/** The player and enemies on the flat test range, without anybody else. */
function field(chassis: ChassisId, weapons: Record<string, WeaponId> = {}, change: (l: Loadout) => void = () => {}): Battle {
  const l = defaultLoadout(chassis);
  l.weapons = Object.fromEntries(CHASSIS[chassis].hardpoints.map((h) => [h.id, weapons[h.id] ?? null]));
  l.sets = defaultSets(l.weapons);
  for (const s of l.sets) for (const slot of Object.keys(weapons)) assign(s, slot, 1);
  change(l);
  const b = missionBattle('range', l, 1);
  b.units = [b.player];
  Object.assign(b.player.mech, { x: 0, z: 0, heading: 0, torsoYaw: 0, torsoPitch: 0 });
  return b;
}
const foe = (b: Battle, x: number, z: number, kind: 'tank' | 'mech' = 'mech'): Unit => {
  const u = kind === 'tank' ? b.addVehicle(1, 'tank', { x, z }, { sight: 0 }) : b.addMech(1, defaultLoadout('kondor'), { x, z }, {});
  Object.assign(u.ai!, { sight: 0, order: 'hold' });
  u.mobility.maxSpeed = 0;
  return u;
};
const pull = (depth: number): PlayerInput => ({ ...NO_INPUT, fire: [depth, 0, 0, 0] });
const damage = (u: Unit) => Object.values(u.sections).reduce((s, x) => s + x.maxArmor + x.maxCore - x.armor - x.core, 0);

describe('contacts', () => {
  it('an enemy behind the back beyond the radar is unknown until a scan or a mark finds it', () => {
    const b = field('sakal');
    const far = foe(b, 0, 700);
    run(b, NO_INPUT, 1);
    expect(b.contacts.get(far)).toBeNull();
    b.selectTarget();
    expect(b.player.target).toBeNull();
    b.scan();
    run(b, NO_INPUT, 0.5);
    expect(b.contacts.live(far)).toBe(true);
    run(b, NO_INPUT, 25);
    expect(b.contacts.get(far)).toBeNull();
    b.contacts.mark(far);
    run(b, NO_INPUT, 25);
    expect(b.contacts.live(far)).toBe(true);
  });

  it('X goes from the middle outwards and through everybody', () => {
    const b = field('sakal');
    const list = [foe(b, 0, -300), foe(b, 60, -300), foe(b, -140, -300), foe(b, 40, 300)];
    run(b, NO_INPUT, 0.5);
    b.setTarget(null);
    const seen: (Unit | null)[] = [];
    for (let i = 0; i < 4; i++) {
      b.selectTarget();
      seen.push(b.player.target);
    }
    expect(seen.map((u) => list.indexOf(u!))).toEqual([0, 1, 2, 3]);
    expect(b.cycled).toEqual({ index: 4, count: 4 });
  });

  it('holding X takes the enemy in the reticle, also in the middle of a round of X', () => {
    const b = field('sakal');
    const [middle, near, side] = [foe(b, 0, -260), foe(b, 60, -90), foe(b, -70, -200)];
    aim(b, middle);
    for (let presses = 1; presses < 6; presses++) {
      b.setTarget(near);
      for (let i = 0; i < presses; i++) b.selectTarget();
      b.selectAimed();
      expect(b.player.target).toBe(middle);
      expect(b.cycled).toBeNull();
    }
    aim(b, side);
    b.selectAimed();
    expect(b.player.target).toBe(side);
    // Nobody there: the target stays.
    b.player.mech.torsoYaw = 1.5;
    b.takeEvents();
    b.selectAimed();
    expect(b.player.target).toBe(side);
    expect(b.takeEvents().some((e) => e.type === 'denied')).toBe(true);
  });

  it('looking through the scope marks an enemy', () => {
    const b = field('sakal');
    const u = foe(b, 0, -500);
    b.precise = true;
    aim(b, u);
    run(b, NO_INPUT, 1.2);
    expect(b.contacts.get(u)?.marked).toBe(true);
  });
});

function aim(b: Battle, u: Unit): void {
  const m = b.player.mech;
  for (let i = 0; i < 4; i++) {
    const pose = cameraPose(m, b.player.chassis, b.cameraMode, b.arena);
    const { dir } = towards(pose, centre(u));
    m.torsoYaw = wrapAngle(Math.atan2(-dir.x, -dir.z) - m.heading);
    m.torsoPitch = Math.asin(dir.y);
  }
}

describe('sniper mode', () => {
  it.each([[true, true], [false, false]])('follow %s: the sight stays on a passing target: %s', (tracking, stays) => {
    const b = field('sakal', { ra1: 'cannonL' });
    const u = foe(b, -30, -300, 'tank');
    b.precise = true;
    b.tracking = tracking;
    aim(b, u);
    for (let i = 0; i < 180; i++) {
      b.step(NO_INPUT, 1 / 60);
      u.mech.x += 14 / 60;
    }
    expect(b.aimed === u).toBe(stays);
  });

  it('a shot at a moving target is aimed ahead', () => {
    const b = field('sakal', { ra1: 'cannonL' });
    const u = foe(b, -40, -320, 'tank');
    u.mech.heading = -Math.PI / 2;
    b.precise = true;
    aim(b, u);
    for (let i = 0; i < 180; i++) {
      u.mech.speed = 14;
      b.step(i === 30 ? pull(1) : NO_INPUT, 1 / 60);
      b.takeEvents();
    }
    expect(damage(u)).toBeGreaterThan(0);
  });
});

describe('built-in abilities', () => {
  const special = (chassis: ChassisId) => {
    const b = field(chassis);
    return b;
  };
  it('Lynx sprints, Colossus takes less damage', () => {
    const b = special('rys');
    const go = { ...NO_INPUT, controls: { ...NO_INPUT.controls, throttle: 1 } };
    run(b, go, 5);
    const before = b.player.mech.speed;
    b.special();
    run(b, go, 4);
    expect(b.player.mech.speed).toBeGreaterThan(before * 1.3);
    const hit = (use: boolean) => {
      const c = special('kolos');
      if (use) c.special();
      (c as never as { damageUnit(...a: unknown[]): void }).damageUnit(c.player, 'ct', 20, c.player);
      return damage(c.player);
    };
    expect(hit(true)).toBeCloseTo(hit(false) * 0.45, 3);
  });

  it('the hologram walks ahead and disappears without counting as a wingman', () => {
    const b = special('lelek');
    b.special();
    run(b, NO_INPUT, 3);
    expect(b.units.length).toBe(2);
    expect(b.wingmen.length).toBe(0);
    run(b, NO_INPUT, 14);
    expect(b.units.filter(alive).length).toBe(1);
    expect(b.record.wingmenLost).toBe(0);
  });

  it('the barrage hits the target', () => {
    const b = special('kondor');
    const u = foe(b, 0, -500);
    b.contacts.mark(u);
    b.setTarget(u);
    b.special();
    run(b, NO_INPUT, 7);
    expect(damage(u)).toBeGreaterThan(20);
    b.special();
    expect(b.takeEvents().some((e) => e.type === 'denied')).toBe(true);
  });

  it('bombs hit a line, mines wait for an enemy, and support recharges', () => {
    const b = field('sakal');
    const list = [foe(b, 0, -260, 'tank'), foe(b, 0, -300, 'tank'), foe(b, 70, -280, 'tank')];
    expect(b.callSupport('strike', { x: 0, z: -280 }, 0)).toBe(true);
    run(b, NO_INPUT, 5);
    expect(list.map((u) => damage(u) > 0 || !alive(u))).toEqual([true, true, false]);
    expect(b.callSupport('mines', { x: 0, z: -150 }, 0)).toBe(true);
    run(b, NO_INPUT, 3);
    expect(b.mines.filter((m) => m.team === 0).length).toBe(9);
    expect(b.callSupport('mines', { x: 0, z: -150 }, 0)).toBe(false);
    const u = foe(b, 0, -150);
    run(b, NO_INPUT, 2);
    expect(damage(u)).toBeGreaterThan(10);
    run(b, NO_INPUT, 50);
    expect(b.kit.support).toBeGreaterThan(0);
  });

  it('Jackal reloads twice as fast', () => {
    const shots = (use: boolean) => {
      const b = field('sakal', { ra1: 'cannonL' });
      if (use) b.special();
      return run(b, pull(1), 7).filter((e) => e.type === 'fire').length;
    };
    expect(shots(true)).toBeGreaterThan(shots(false) * 1.6);
  });

  it('smoke hides, repair drones restore armor, the pulse shuts down', () => {
    const b = field('sakal', {}, (l) => { l.tools = ['smoke']; });
    const from = { x: 0, y: 12, z: -60 };
    expect(b.arena.clear(from, centre(b.player))).toBe(true);
    b.activate();
    expect(b.arena.clear(from, centre(b.player))).toBe(false);
    run(b, NO_INPUT, 14);
    expect(b.arena.clear(from, centre(b.player))).toBe(true);
    const c = field('sakal', {}, (l) => { l.tools = ['repair']; });
    c.player.sections.ct!.armor = 1;
    const low = condition(c.player);
    c.activate();
    run(c, NO_INPUT, 12);
    expect(condition(c.player)).toBeGreaterThan(low);
    const d = field('sakal', {}, (l) => { l.tools = ['emp']; });
    const [near, far] = [foe(d, 0, -60), foe(d, 0, -200)];
    d.activate();
    expect([near.shutdown, far.shutdown]).toEqual([true, false]);
  });
});

describe('new weapons', () => {
  const blow = (id: WeaponId, depth: number, seconds = 1, distance = 12) => {
    const b = field('kolos', { [WEAPONS[id].type === 'ballistic' ? 'ra1' : 'la1']: id });
    const u = foe(b, 0, -distance);
    u.mech.heading = Math.PI;
    aim(b, u);
    const events = run(b, pull(depth), 0.2);
    events.push(...run(b, NO_INPUT, seconds));
    return { b, u, events, damage: damage(u) };
  };

  it('the depth of the trigger decides the strength of a blow', () => {
    const full = blow('saber', 1).damage;
    // Nobody has noticed the player, so the blow is a surprise.
    expect(full).toBeCloseTo(WEAPONS.saber.damage * 2.5, 1);
    expect(blow('saber', 0.4).damage).toBeCloseTo(full * strength(0.4), 1);
  });

  it('a short tap strikes as well, and a blow leaps at an enemy just out of reach', () => {
    const b = field('kolos', { la1: 'saber' });
    const u = foe(b, 0, -22);
    aim(b, u);
    b.step(pull(1), 1 / 60);
    b.step(pull(1), 1 / 60);
    run(b, NO_INPUT, 1);
    expect(damage(u)).toBeGreaterThan(5);
    expect(blow('saber', 1, 1, 60).damage).toBeCloseTo(0);
  });

  it('the hammer knocks over, the saw cuts as long as it is held', () => {
    const { u, events } = blow('hammer', 1, 0.7);
    expect(events.some((e) => e.type === 'staggered')).toBe(true);
    expect(u.stagger).toBeGreaterThan(1);
    const b = field('kolos', { ra1: 'saw' });
    const v = foe(b, 0, -9);
    aim(b, v);
    run(b, pull(1), 2);
    expect(damage(v)).toBeGreaterThan(25);
  });

  it('the cutting beam grows stronger, the lance goes through two enemies, the prism has seven rays', () => {
    const b = field('kolos', { la1: 'beam' });
    const u = foe(b, 0, -100);
    aim(b, u);
    run(b, pull(1), 1);
    const first = damage(u);
    run(b, pull(1), 1);
    expect(damage(u) - first).toBeGreaterThan(first * 1.2);
    const c = field('kolos', { ra1: 'lance' });
    const [near, far] = [foe(c, 0, -100), foe(c, 0, -160)];
    aim(c, near);
    run(c, pull(1), 0.5);
    expect(damage(near)).toBeGreaterThan(10);
    expect(damage(far)).toBeGreaterThan(10);
    expect(blow('prism', 1).events.filter((e) => e.type === 'fire').length).toBe(7);
  });

  it('the rotary laser runs up, does the most damage of all lasers and shuts its own mech down within seconds', () => {
    const b = field('kondor', { ra1: 'laserR' });
    const u = foe(b, 0, -150);
    aim(b, u);
    run(b, pull(1), 0.5);
    const first = damage(u);
    run(b, pull(1), 1);
    expect(damage(u) - first).toBeGreaterThan(first * 2);
    let time = 1.5;
    for (; !b.player.shutdown && time < 20; time += 0.1) run(b, pull(1), 0.1);
    if (process.env.SHOW) console.log(`${time.toFixed(1)} s, ${Math.round(damage(u))} damage`);
    expect(time).toBeGreaterThan(3);
    expect(time).toBeLessThan(8);
    const c = field('kondor', { ra1: 'laserL' });
    const v = foe(c, 0, -150);
    aim(c, v);
    run(c, pull(1), time);
    expect(damage(u)).toBeGreaterThan(damage(v) * 2);
  });

  it('the swarm shares out marked enemies', () => {
    const b = field('kolos', { lt1: 'swarm' });
    const list = [foe(b, -60, -250), foe(b, 0, -250), foe(b, 60, -250)];
    for (const u of list) b.contacts.mark(u);
    run(b, pull(1), 0.2);
    run(b, NO_INPUT, 6);
    expect(list.map((u) => damage(u) > 0)).toEqual([true, true, true]);
  });

  it('melee weapons fit arms only', () => {
    for (const h of CHASSIS.kolos.hardpoints) expect(fits(h, 'saw'), h.id).toBe(h.type === 'ballistic' && h.section === 'ra');
  });
});
