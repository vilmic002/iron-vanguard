import type { Arena, Building } from './arena';
import type { Battle } from './battle';
import { cloaked, centre } from './unit';
import { distance2d, type Vec2 } from './vec';
import { suspect } from './stealth';

/** Searchlights on towers: a circle of light that wanders to and fro over the ground. Whoever stands in it is seen by everybody around. */
export const SWEEP = { reach: 118, radius: 17, swing: 1.05, pace: 0.23, hail: 210, warn: 260, patience: 0.5 } as const;

/** Where the circle of light is at a moment */
export function litSpot(b: Building, time: number): Vec2 {
  const a = b.yaw + Math.sin(time * SWEEP.pace + b.id * 1.9) * SWEEP.swing;
  const r = SWEEP.reach * (1 + Math.sin(time * 0.31 + b.id) * 0.16);
  return { x: b.x - Math.sin(a) * r, z: b.z - Math.cos(a) * r };
}

const lamp = (b: Building) => ({ x: b.x, y: b.y + b.h + 1.5, z: b.z });

export class Searchlights {
  private readonly towers: Building[];
  /** Seconds the player has been in the light without a break */
  private held = 0;
  /** The commander has explained what the lights do */
  private warned = false;
  /** Told once that he was */
  private told = 0;

  constructor(arena: Arena) {
    this.towers = arena.buildings.filter((b) => b.kind === 'sweeper');
  }

  step(b: Battle, dt: number): void {
    const { player } = b;
    const lit = this.towers.filter((o) => !o.dead && !o.idle && o.team === 1 && distance2d(litSpot(o, b.time), player.mech) < SWEEP.radius && !cloaked(player) && b.arena.clear(lamp(o), centre(player)));
    if (!this.warned && this.towers.some((o) => !o.dead && !o.idle && o.team === 1 && distance2d(o, player.mech) < SWEEP.warn)) {
      this.warned = true;
      b.radio('Searchlights ahead. Whoever stands in the light brings every guard around down on himself. Stay out of it, shoot the tower, or pull it down with the cable.');
    }
    this.held = lit.length ? this.held + dt : Math.max(0, this.held - dt * 2);
    this.told -= dt;
    if (this.held < SWEEP.patience) return;
    if (this.told <= 0) b.report({ type: 'notice', text: 'IN THE LIGHT: GUARDS ARE COMING' });
    this.told = 6;
    for (const u of b.hostiles()) if (u.ai && !u.target && distance2d(u.mech, player.mech) < SWEEP.hail) suspect(u.ai, player.mech, dt * 1.2, 0.95);
  }
}
