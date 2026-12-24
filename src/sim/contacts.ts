import type { Battle } from './battle';
import { alive, centre, cloakReach, cloaked, type Unit } from './unit';
import { bearing, distance2d, wrapAngle } from './vec';

/** Seconds for which a lost contact stays on the display at its last known place. */
export const FADE = 8;
/** Reach and duration of a scan, and seconds until the next one. */
export const SCAN = { range: 1000, time: 10, reload: 28 } as const;
/** Farther than this nobody can be recognised by eye, and with the sniper scope. */
const EYE = 750;
const SCOPE = 1600;
const EVERY = 0.2;

/** What the player's side knows about one enemy. */
export interface Contact {
  unit: Unit;
  /** Where it was noticed last */
  x: number;
  y: number;
  z: number;
  /** Seconds since then; 0 while it is being noticed */
  age: number;
  /** Tagged by the player: never lost again */
  marked: boolean;
  /** Somebody has seen it with their own eyes, so its type is known. */
  named: boolean;
}

/** Enemies that the radar, the eyes of the pilots, their ears or a scan have found. Nobody else is shown. */
export class Contacts {
  private readonly known = new Map<number, Contact>();
  private timer = 0;
  /** Seconds left of a scan */
  scanning = 0;

  get list(): Contact[] {
    return [...this.known.values()].filter((c) => alive(c.unit) && (c.marked || c.age < FADE));
  }

  get(u: Unit): Contact | null {
    const c = this.known.get(u.id);
    return c && alive(u) && (c.marked || c.age < FADE) ? c : null;
  }

  /** Whether the place of this unit is known right now. */
  live(u: Unit): boolean {
    const c = this.get(u);
    return c !== null && (c.marked || c.age < EVERY * 2);
  }

  report(u: Unit, named: boolean): Contact {
    const { x, y, z } = u.mech;
    const c = this.known.get(u.id) ?? { unit: u, x, y, z, age: 0, marked: false, named: false };
    Object.assign(c, { x, y, z, age: 0, named: c.named || named });
    this.known.set(u.id, c);
    return c;
  }

  mark(u: Unit, on = true): void {
    this.report(u, true).marked = on;
  }

  step(battle: Battle, dt: number): void {
    this.scanning = Math.max(0, this.scanning - dt);
    this.timer -= dt;
    for (const c of this.known.values()) {
      c.age += dt;
      // A cloak shakes off every mark.
      if (c.marked && battle.unseen(c.unit)) c.marked = false;
      if (c.marked) Object.assign(c, { x: c.unit.mech.x, y: c.unit.mech.y, z: c.unit.mech.z, age: 0 });
    }
    if (this.timer > 0) return;
    this.timer = EVERY;
    for (const u of battle.units) {
      if (!alive(u)) this.known.delete(u.id);
      else if (u.team === 1) {
        const found = this.notice(battle, u);
        if (found) this.report(u, found === 'seen');
      }
    }
  }

  private notice(battle: Battle, u: Unit): 'seen' | 'heard' | null {
    const { player, arena } = battle;
    const d = distance2d(player.mech, u.mech);
    if (alive(player) && !battle.unseen(u)) {
      const eye = { x: player.mech.x, y: player.mech.y + player.chassis.height * 0.9, z: player.mech.z };
      const off = Math.abs(wrapAngle(bearing(player.mech, u.mech) - player.mech.heading - player.mech.torsoYaw));
      const sight = off < (battle.precise ? 0.12 : 0.75) ? (battle.precise ? SCOPE : EYE) : 0;
      if ((d < sight || d < battle.radarRange) && arena.clear(eye, centre(u))) return d < sight ? 'seen' : 'heard';
    }
    for (const w of battle.allies) {
      const far = distance2d(w.mech, u.mech);
      if (cloaked(u) && far > cloakReach(u)) continue;
      if (far < (w.chassis.kind === 'mech' ? 500 : 260) && arena.clear({ x: w.mech.x, y: w.mech.y + w.chassis.height * 0.9, z: w.mech.z }, centre(u))) return 'seen';
    }
    // Heavy steps carry through hills, and a scan looks through everything.
    if (u.chassis.kind === 'mech' && Math.abs(u.mech.speed) > 3 && d < u.chassis.tons * 1.7) return 'heard';
    return this.scanning > 0 && d < SCAN.range ? 'heard' : null;
  }
}
