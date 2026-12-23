import type { Battle } from './battle';
import { covers } from './arena';
import { DECOY } from './abilities';
import { alive } from './unit';
import { bearing, distance2d, type Vec2 } from './vec';

/** An animal as large as a mech that lives in the ground or in deep water and hunts by hearing. Nothing kills it; it can be led to the enemy. */
export const BEAST = { speed: 21, near: 9, warn: 1.7, reach: 15, damage: 42, rest: 17, up: 2.6, hears: 420 } as const;

export class Beast implements Vec2 {
  x: number;
  z: number;
  y = 0;
  heading = 0;
  /** Below and at rest, on its way, right below somebody, or out in the open */
  state: 'rest' | 'hunt' | 'warn' | 'up' = 'rest';
  time = 4;
  private goal: Vec2 | null = null;
  private think = 0;

  /** `realm` says where it can go; hard ground is safe from it. */
  constructor(at: Vec2, readonly kind: 'sand' | 'deep', readonly realm: (x: number, z: number) => boolean) {
    this.x = at.x;
    this.z = at.z;
  }

  /** The loudest thing it can reach */
  private listen(b: Battle): Vec2 | null {
    let best: Vec2 | null = null;
    let most = 0.055;
    const hear = (at: Vec2, noise: number) => {
      const d = distance2d(this, at);
      const n = noise / (d + 60);
      if (d > BEAST.hears || n <= most || !this.realm(at.x, at.z)) return;
      most = n;
      best = at;
    };
    for (const d of b.decoys) if (d.age > DECOY.flight) hear(d, 400);
    for (const u of b.units) {
      if (!alive(u) || u.chassis.kind === 'air' || u.chassis.kind === 'turret' || u.mech.airborne) continue;
      // In deep water it follows light, below the sand it follows steps.
      const steps = (u.chassis.tons * Math.min(1, Math.abs(u.mech.speed) / 12)) * (u.silent ? 0.12 : 1);
      hear(u.mech, (this.kind === 'deep' ? (u.lamp ? 90 : steps * 0.4) : steps) + u.flare * 40);
    }
    return best;
  }

  step(b: Battle, dt: number): void {
    this.time -= dt;
    this.y = b.arena.terrain.height(this.x, this.z);
    if (this.state === 'rest') {
      if (this.time <= 0) this.state = 'hunt';
      return;
    }
    if (this.state === 'warn') {
      if (this.time <= 0) this.strike(b);
      return;
    }
    if (this.state === 'up') {
      if (this.time <= 0) {
        this.state = 'rest';
        this.time = BEAST.rest;
      }
      return;
    }
    if ((this.think -= dt) <= 0) {
      this.think = 0.4;
      this.goal = this.listen(b);
    }
    if (!this.goal) return;
    this.heading = bearing(this, this.goal);
    if (distance2d(this, this.goal) < BEAST.near) {
      this.state = 'warn';
      this.time = BEAST.warn;
      b.report({ type: 'beast', at: { x: this.x, y: this.y, z: this.z }, what: 'warn', kind: this.kind });
      if (distance2d(this, b.player.mech) < 40) b.report({ type: 'notice', text: 'GET OUT OF THERE' });
      return;
    }
    const [x, z] = [this.x - Math.sin(this.heading) * BEAST.speed * dt, this.z - Math.cos(this.heading) * BEAST.speed * dt];
    if (this.realm(x, z)) Object.assign(this, { x, z });
    else this.goal = null;
  }

  private strike(b: Battle): void {
    this.state = 'up';
    this.time = BEAST.up;
    b.report({ type: 'beast', at: { x: this.x, y: this.y, z: this.z }, what: 'strike', kind: this.kind });
    b.disturb(this, 300, 0.4);
    b.decoys = b.decoys.filter((d) => distance2d(d, this) > BEAST.reach + 6);
    // Walls near it break as well.
    for (const o of b.arena.buildings) if (!o.dead && covers(o, this.x, this.z, BEAST.reach) && o.kind !== 'plate' && o.kind !== 'block') b.damageBuilding(o, 900);
    for (const u of b.units) {
      if (!alive(u) || u.chassis.kind === 'air' || distance2d(u.mech, this) > BEAST.reach + u.chassis.radius || u.mech.y > this.y + 14) continue;
      const damage = u.chassis.kind === 'mech' ? BEAST.damage : 200;
      if (u.player) {
        // It shakes the whole machine, so that two bites do not cost the same leg.
        for (const s of ['ll', 'rl', 'lt', 'rt', 'ct'] as const) b.hurt(u, s, damage * (s === 'ct' ? 0.06 : 0.09), b.player);
        if (b.record.fatal) b.record.fatal = { ...b.record.fatal, by: this.kind === 'sand' ? 'Something in the sand' : 'Something in the deep', weapon: 'Teeth' };
      } else b.hurt(u, u.chassis.kind === 'mech' ? (b.random() < 0.5 ? 'll' : 'rl') : 'ct', damage, b.player);
      u.stagger = Math.max(u.stagger, 2);
      if (!u.mech.airborne && u.chassis.kind === 'mech') Object.assign(u.mech, { airborne: true, vy: 11, vx: (u.mech.x - this.x) * 0.9, vz: (u.mech.z - this.z) * 0.9 });
    }
  }
}
