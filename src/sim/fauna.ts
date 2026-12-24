import type { Battle } from './battle';
import { WADE } from './arena';
import { alive } from './unit';
import { bearing, createRandom, distance2d, type Random, type Vec2 } from './vec';

export type AnimalKind = 'birds' | 'grazers' | 'bats' | 'fish' | 'jellies';
/** A flock or a herd. Only its middle moves in the simulation; the picture spreads the animals around it. */
export interface Herd extends Vec2 {
  kind: AnimalKind;
  y: number;
  heading: number;
  count: number;
  radius: number;
  home: Vec2;
  /** Seconds for which they still run or fly */
  fear: number;
  /** Seconds since they were frightened, for the picture */
  since: number;
  seed: number;
}

interface Nature { near: number; hears: number; speed: number; calm: number; count: [number, number]; radius: number }
/** From how near a walking mech and from how far a shot frightens them, how fast they flee and for how long */
export const NATURE: Record<AnimalKind, Nature> = {
  birds: { near: 58, hears: 190, speed: 15, calm: 16, count: [14, 26], radius: 15 },
  bats: { near: 40, hears: 150, speed: 12, calm: 11, count: [16, 30], radius: 11 },
  grazers: { near: 75, hears: 260, speed: 13, calm: 9, count: [9, 18], radius: 20 },
  fish: { near: 34, hears: 90, speed: 11, calm: 5, count: [22, 40], radius: 13 },
  jellies: { near: 0, hears: 0, speed: 0, calm: 0, count: [7, 14], radius: 26 },
};

const WILD: Record<string, Partial<Record<AnimalKind, number>>> = {
  desert: { birds: 5, grazers: 6 }, mesa: { birds: 6, grazers: 5 }, arctic: { grazers: 5, birds: 4 }, forest: { birds: 9, grazers: 5 },
  city: { birds: 7 }, highland: { birds: 9, grazers: 8 }, volcanic: { birds: 3 }, moon: {}, verdigris: {}, plain: { birds: 13, grazers: 6 }, abyss: { fish: 14, jellies: 6 },
};

/** Animals of a battlefield. Frightened birds betray whoever frightened them, on both sides. */
export class Fauna {
  readonly herds: Herd[] = [];
  /** Guards look where birds fly up, and herds trample soldiers. */
  wary = false;
  private readonly random: Random;

  constructor(b: Battle) {
    this.random = createRandom(Math.round(b.arena.terrain.size * 7 + b.arena.buildings.length * 13));
    const scale = (b.arena.terrain.size / 1440) ** 1.4;
    for (const [kind, n] of Object.entries(WILD[b.arena.terrain.biome] ?? {}) as [AnimalKind, number][]) {
      for (let i = 0; i < n * scale; i++) this.settle(b, kind);
    }
  }

  private settle(b: Battle, kind: AnimalKind): void {
    const { arena } = b;
    for (let i = 0; i < 20; i++) {
      const at = { x: (this.random() * 2 - 1) * arena.edge * 0.92, z: (this.random() * 2 - 1) * arena.edge * 0.92 };
      const y = arena.terrain.height(at.x, at.z);
      if (arena.terrain.works?.closed?.(at.x, at.z) || arena.terrain.indoors(at.x, at.z, y) || arena.obstacle(at.x, at.z, y, 12) || (kind === 'fish' || kind === 'jellies' ? arena.depth(at.x, at.z) < 22 : arena.depth(at.x, at.z) > 1)) continue;
      if (distance2d(at, b.player.mech) < 90 || [0, 1.57, 3.14, 4.71].some((h) => !arena.walkable(at, h, 14, 3))) continue;
      this.add(b, kind, at);
      return;
    }
  }

  add(b: Battle, kind: AnimalKind, at: Vec2, count?: number): Herd {
    const n = NATURE[kind];
    const h: Herd = {
      kind, ...at, y: b.arena.terrain.height(at.x, at.z), heading: this.random() * 6.28, count: count ?? Math.round(n.count[0] + this.random() * (n.count[1] - n.count[0])),
      radius: n.radius, home: { ...at }, fear: 0, since: 99, seed: Math.floor(this.random() * 1e6),
    };
    this.herds.push(h);
    return h;
  }

  private scare(b: Battle, h: Herd, from: Vec2, player: boolean): void {
    const calm = h.fear <= 0;
    h.fear = NATURE[h.kind].calm;
    h.heading = bearing(from, h) + (this.random() - 0.5) * 0.7;
    if (!calm) return;
    h.since = 0;
    b.report({ type: 'wild', kind: h.kind, at: { x: h.x, y: h.y + 3, z: h.z } });
    if (this.wary && player && h.kind !== 'fish') b.disturb(h, 210, 0.4);
  }

  /** A shot or an explosion. */
  startle(b: Battle, at: Vec2, player: boolean): void {
    for (const h of this.herds) if (distance2d(h, at) < NATURE[h.kind].hears) this.scare(b, h, at, player);
  }

  step(b: Battle, dt: number): void {
    for (const h of this.herds) {
      const n = NATURE[h.kind];
      if (n.near === 0) continue;
      h.since += dt;
      h.fear = Math.max(0, h.fear - dt);
      // Everybody in turn, a few times a second
      if ((h.seed + Math.floor(b.time * 40)) % 10 === 0) {
        for (const u of b.units) {
          if (!alive(u) || Math.abs(u.mech.speed) < 1.5) continue;
          const near = (u.silent ? 0.4 : 1) * (u.chassis.kind === 'mech' ? 1 : 0.6) * n.near + h.radius * 0.6;
          if (distance2d(u.mech, h) > near || Math.abs(u.mech.y - h.y) > 60) continue;
          // They show the player where somebody walks.
          if (u.team === 1 && h.fear <= 0 && this.wary && distance2d(b.player.mech, h) < 500) b.contacts.report(u, false);
          this.scare(b, h, u.mech, u.player);
        }
      }
      const flying = h.kind === 'birds' || h.kind === 'bats';
      const away = distance2d(h, h.home);
      if (h.fear > 0) this.run(b, h, n.speed * Math.min(1, h.since + 0.3), flying, dt);
      else if (away > 30) {
        h.heading = bearing(h, h.home);
        this.run(b, h, flying ? n.speed * 0.8 : 3, flying, dt);
      }
      if (h.kind === 'grazers' && h.fear > 0 && this.wary) for (const s of b.infantry.squads) {
        if (s.aboard || distance2d(s, h) > h.radius) continue;
        for (const p of s.soldiers) if (p.down === null && b.random() < dt * 0.5) p.down = 4;
      }
    }
  }

  private run(b: Battle, h: Herd, speed: number, flying: boolean, dt: number): void {
    const { arena } = b;
    if (!flying) for (const turn of [0, 0.6, -0.6, 1.3, -1.3, 2.4]) {
      if (!arena.walkable(h, h.heading + turn, 16, 3)) continue;
      h.heading += turn;
      break;
    }
    const [x, z] = [h.x - Math.sin(h.heading) * speed * dt, h.z - Math.cos(h.heading) * speed * dt];
    if (!arena.inside(x, z) || (!flying && h.kind !== 'fish' && arena.depth(x, z) > WADE)) {
      h.heading += 1.8;
      return;
    }
    if (arena.terrain.indoors(h.x, h.z, h.y) && arena.cramped(x, z, h.y, 6, 4)) {
      h.heading += 1.3;
      return;
    }
    Object.assign(h, { x, z, y: arena.terrain.height(x, z) });
  }
}
