import type { Battle } from './battle';
import { alive, centre, createVehicle, muzzle, mountAlive, type Team, type Unit } from './unit';
import { distance2d, towards, type Vec2, type Vec3 } from './vec';
import { WEAPONS, type ShotKind, type WeaponSpec } from './weapons';

export interface Soldier extends Vec3 {
  /** Place in the formation, relative to its middle */
  dx: number;
  dz: number;
  heading: number;
  /** How far it has walked, which moves its legs */
  walked: number;
  moving: boolean;
  /** Seconds since it fell; null while it stands */
  down: number | null;
  /** Where the blow that felled it came from: speed at which it was thrown */
  vx: number;
  vy: number;
  vz: number;
}

export interface Squad extends Vec2 {
  id: number;
  team: Team;
  soldiers: Soldier[];
  /** Places it walks to one after another */
  route: Vec2[];
  tag: string;
  /** Enemy machine it shoots at */
  target: Unit | null;
  /** Seconds left of running for cover, and in which direction */
  panic: number;
  away: number;
  /** Seconds until its next look around, burst and rocket */
  look: number;
  burst: number;
  rocket: number;
  /** Seconds since the player's side saw it */
  seen: number;
  /** Stands for the squad wherever the battle needs somebody who fires a rocket */
  gunner: Unit;
  /** They ride on the player's mech: nobody sees or hits them. */
  aboard?: boolean;
  /** Speed on foot, for those who are faster than others */
  pace?: number;
  /** Chance that somebody who would fall stays on his feet, 0..1 */
  grit?: number;
  /** On which side it last went around something; it stays on it, or it would turn to and fro at a corner. */
  side: 1 | -1;
}

/** Radius around a hit in which people fall. */
const SPLASH: Record<ShotKind, number> = {
  laser: 2.2, pulse: 1.8, bullet: 1.7, shell: 5, slug: 3, plasma: 6, rocket: 6.4, guided: 5, scatter: 2, arc: 7, mortar: 10,
  beam: 2.2, prism: 2.4, flame: 4.2, swarm: 4.5, lance: 3, blade: 6, saw: 4, hammer: 9, buster: 10, torpedo: 6, cryo: 4, vortex: 8, disc: 2.5, thermite: 5, pulsar: 5,
};
const SIGHT = 150;
const WALK = 3.6;
const RUN = 6.4;
/** A single rocket from the shoulder */
const TUBE: WeaponSpec = { ...WEAPONS.rockets6, name: 'Rocket launcher', short: 'ROCKET', damage: 5, salvo: 1, speed: 130, range: 190 };
export const SQUAD_SIZE = 8;

/** Soldiers on foot. They fight in squads, and a single rocket is enough for all of them. */
export class Infantry {
  squads: Squad[] = [];
  private clock = 0;

  add(b: Battle, team: Team, at: Vec2, o: { route?: Vec2[]; tag?: string; size?: number } = {}): Squad {
    const id = b.newId();
    const gunner = createVehicle(id, team, 'scout', b.arena, at, 0);
    gunner.name = 'Infantry';
    gunner.power = team === 1 ? b.enemyPower : 0.75;
    const soldiers = Array.from({ length: o.size ?? SQUAD_SIZE }, (_, i): Soldier => {
      // A loose crowd that keeps its distances
      const [a, r] = [i * 2.4 + b.random(), 1.4 + Math.sqrt(i) * 1.6];
      const [dx, dz] = [Math.cos(a) * r, Math.sin(a) * r];
      return { x: at.x + dx, y: b.arena.terrain.height(at.x + dx, at.z + dz), z: at.z + dz, dx, dz, heading: b.random() * 6.28, walked: b.random(), moving: false, down: null, vx: 0, vy: 0, vz: 0 };
    });
    const squad: Squad = {
      id, team, x: at.x, z: at.z, soldiers, route: o.route ?? [], tag: o.tag ?? '', target: null, panic: 0, away: 0, side: 1,
      look: b.random(), burst: b.random(), rocket: 4 + b.random() * 7, seen: 99, gunner,
    };
    this.squads.push(squad);
    return squad;
  }

  /** Squads of one side with somebody left in them. */
  of(team: Team, tag?: string): Squad[] {
    return this.squads.filter((s) => s.team === team && standing(s) > 0 && (tag === undefined || s.tag === tag));
  }

  /** Something struck the ground, a wall or a machine: whoever is near falls. */
  /** Whether anybody fell */
  hit(b: Battle, at: Vec3, spec: WeaponSpec, owner: Unit): boolean {
    let struck = false;
    const radius = Math.max(SPLASH[spec.shot], (spec.blast ?? 0) * 1.1);
    for (const s of this.squads) {
      if (s.team === owner.team || s.aboard || Math.hypot(s.x - at.x, s.z - at.z) > radius + 45) continue;
      const fallen = s.soldiers.filter((p) => p.down === null && Math.hypot(p.x - at.x, p.z - at.z) < radius && Math.abs(p.y + 1 - at.y) < radius + 2);
      this.fell(b, s, fallen, at, owner, spec.shot === 'bullet' || spec.shot === 'laser' ? 1.5 : 7);
      this.scare(s, at);
      struck ||= fallen.length > 0;
    }
    return struck;
  }

  private fell(b: Battle, s: Squad, fallen: readonly Soldier[], from: Vec3, by: Unit, force: number): void {
    if (s.grit) fallen = fallen.filter(() => b.random() > s.grit!);
    if (!fallen.length) return;
    for (const p of fallen) {
      const d = Math.hypot(p.x - from.x, p.z - from.z) || 1;
      Object.assign(p, { down: 0, moving: false, vx: ((p.x - from.x) / d) * force, vy: force * 0.9, vz: ((p.z - from.z) / d) * force });
    }
    if (by.player) b.record.infantry += fallen.length;
    b.report({ type: 'fallen', at: { ...fallen[0]! }, count: fallen.length, squad: s, wiped: standing(s) === 0, by });
  }

  private scare(s: Squad, from: Vec2): void {
    s.panic = 3.5;
    s.away = Math.atan2(s.x - from.x, s.z - from.z);
  }

  /** Distance at which a ray meets somebody of the other side. */
  ray(o: Vec3, d: Vec3, max: number, team: Team): number | null {
    let best: number | null = null;
    for (const s of this.squads) {
      if (s.team === team || s.aboard) continue;
      const along = (s.x - o.x) * d.x + (s.z - o.z) * d.z;
      if (along < -40 || along > max + 40 || Math.hypot(o.x + d.x * along - s.x, o.z + d.z * along - s.z) > 40) continue;
      for (const p of s.soldiers) {
        if (p.down !== null) continue;
        const [x, y, z] = [p.x - o.x, p.y + 0.9 - o.y, p.z - o.z];
        const t = x * d.x + y * d.y + z * d.z;
        if (t < 0 || t > (best ?? max) || Math.hypot(x - d.x * t, (y - d.y * t) * 0.8, z - d.z * t) > 1) continue;
        best = t;
      }
    }
    return best;
  }

  /** Enemy on foot closest to a line of sight, within an angle and a distance. */
  beside(b: Battle, o: Vec3, d: Vec3, cone: number, range: number): Vec3 | null {
    let best: Vec3 | null = null;
    let angle = cone;
    for (const s of this.squads) {
      if (s.team === 0 || Math.hypot(s.x - o.x, s.z - o.z) > range) continue;
      for (const p of s.soldiers) {
        if (p.down !== null) continue;
        const at = { x: p.x, y: p.y + 0.9, z: p.z };
        const { dir } = towards(o, at);
        const off = Math.acos(Math.min(1, dir.x * d.x + dir.y * d.y + dir.z * d.z));
        if (off >= angle || !b.arena.clear(o, at)) continue;
        angle = off;
        best = at;
      }
    }
    return best;
  }

  step(b: Battle, dt: number): void {
    this.clock -= dt;
    for (const s of this.squads) this.act(b, s, dt);
    this.crush(b);
    if (this.clock <= 0) {
      this.clock = 0.4;
      if (b.arena.woods?.burning.length) this.flee(b);
      this.machines(b);
    }
    this.squads = this.squads.filter((s) => s.soldiers.some((p) => (p.down ?? 0) < 30));
  }

  private act(b: Battle, s: Squad, dt: number): void {
    const { arena } = b;
    s.seen += dt;
    for (const p of s.soldiers) {
      if (p.down === null) continue;
      p.down += dt;
      if (p.down > 2) continue;
      // Thrown through the air
      p.vy -= 16 * dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y += p.vy * dt;
      const floor = arena.footing(p.x, p.z);
      if (p.y > floor) continue;
      p.y = floor;
      p.vx = p.vy = p.vz = 0;
    }
    const left = s.soldiers.filter((p) => p.down === null);
    if (!left.length || s.aboard) return;

    s.panic = Math.max(0, s.panic - dt);
    let course: number | null = null;
    if (s.panic > 0 && !s.pace) course = s.away;
    else if (s.route.length && (s.pace || s.target === null || distance2d(s, s.target.mech) > 120)) {
      if (distance2d(s, s.route[0]!) < 5) s.route.shift();
      else course = Math.atan2(s.route[0]!.x - s.x, s.route[0]!.z - s.z);
    }
    const pace = s.pace ?? (s.panic > 0 ? RUN : WALK);
    if (course !== null) {
      // Around houses: try more and more to the side. Close to a wall they squeeze along it; and the middle of a squad can lie in a house around which its people stand.
      const room = [2, 0.4].find((r) => !arena.obstacle(s.x, s.z, arena.footing(s.x, s.z), r)) ?? null;
      for (const turn of [0, s.side * 0.6, s.side * 1.3, s.side * 1.7, s.side * -0.6, s.side * -1.3]) {
        const [x, z] = [s.x + Math.sin(course + turn) * pace * dt, s.z + Math.cos(course + turn) * pace * dt];
        if (!arena.inside(x, z) || (room !== null && arena.obstacle(x, z, arena.footing(x, z), room)) || (arena.woods?.flames(x, z) && !arena.woods.flames(s.x, s.z))) continue;
        s.x = x;
        s.z = z;
        if (turn) s.side = turn > 0 ? 1 : -1;
        break;
      }
    }
    for (const p of left) {
      const [tx, tz] = [s.x + p.dx - p.x, s.z + p.dz - p.z];
      const d = Math.hypot(tx, tz);
      p.moving = d > (p.moving ? 0.4 : 1.6);
      if (!p.moving) {
        if (s.target) p.heading = Math.atan2(p.x - s.target.mech.x, p.z - s.target.mech.z);
        continue;
      }
      const go = Math.min(d, pace * 1.12 * dt);
      const to = Math.atan2(tx, tz);
      for (const turn of [0, s.side * 0.9, s.side * 1.5, s.side * -0.9, s.side * -1.5]) {
        const [x, z] = [p.x + Math.sin(to + turn) * go, p.z + Math.cos(to + turn) * go];
        const y = arena.footing(x, z);
        if (arena.obstacle(x, z, y, 0.4)) continue;
        Object.assign(p, { x, y, z, heading: to + turn + Math.PI, walked: p.walked + go / 1.7 });
        break;
      }
    }

    s.look -= dt;
    if (s.look <= 0) {
      s.look = 0.8;
      // A squad is where its people are; whoever a house holds up is waited for.
      const middle = { x: left.reduce((n, p) => n + p.x, 0) / left.length, z: left.reduce((n, p) => n + p.z, 0) / left.length };
      if (distance2d(middle, s) > 13) Object.assign(s, middle);
      this.watch(b, s);
    }
    if (s.panic > 0 || !s.target || !alive(s.target)) return;
    if (b.phase !== 'fighting') return;
    Object.assign(s.gunner.mech, { x: s.x, y: left[0]!.y, z: s.z });
    const goal = centre(s.target);
    s.burst -= dt;
    if (s.burst <= 0) {
      s.burst = 0.25 + b.random() * 0.4;
      const p = left[Math.floor(b.random() * left.length)]!;
      const miss = () => (b.random() - 0.5) * 3;
      b.report({ type: 'rifle', from: { x: p.x, y: p.y + 1.4, z: p.z }, to: { x: goal.x + miss(), y: goal.y + miss(), z: goal.z + miss() } });
      // Rifles hardly scratch armour, only unprotected machines mind them.
      b.graze(s.target, 0.12, s.gunner);
    }
    s.rocket -= dt;
    if (s.rocket <= 0 && distance2d(s, s.target.mech) > 22) {
      s.rocket = 7 + b.random() * 7;
      const p = left[Math.floor(b.random() * left.length)]!;
      const from = { x: p.x, y: p.y + 1.7, z: p.z };
      const wild = () => (b.random() - 0.5) * 5;
      b.launch(TUBE, 'rockets6', s.gunner, from, towards(from, { x: goal.x + wild(), y: goal.y + wild() * 0.5, z: goal.z + wild() }).dir);
    }
  }

  /** Look for enemies, on foot and in machines. */
  private watch(b: Battle, s: Squad): void {
    const eye = { x: s.x, y: b.arena.terrain.height(s.x, s.z) + 1.6, z: s.z };
    s.target = null;
    // Guards who do not know about the player do not shoot either.
    const quiet = b.guarded && s.team === 1 && b.alarm <= 0 && !b.units.some((u) => u.team === 1 && u.target?.player);
    let near = SIGHT;
    for (const u of b.units) {
      if (u.team === s.team || !alive(u) || u.hologram !== null) continue;
      const d = distance2d(u.mech, s);
      if (u.chassis.kind === 'mech' && d < 17) this.scare(s, u.mech);
      if (quiet || d > near || !b.arena.clear(eye, centre(u))) continue;
      near = d;
      s.target = u;
    }
    const { player } = b;
    if (s.team === 1 && alive(player)) {
      const d = distance2d(player.mech, s);
      if (d < (b.precise ? 800 : 420) && b.arena.clear({ x: player.mech.x, y: player.mech.y + player.chassis.height * 0.9, z: player.mech.z }, eye)) s.seen = 0;
      else if (b.contacts.scanning > 0 && d < 1000) s.seen = 0;
    }
    if (quiet || s.panic > 0) return;
    for (const other of this.squads) {
      if (other.team === s.team || other.aboard || standing(other) === 0 || distance2d(other, s) > 110) continue;
      if (!b.arena.clear(eye, { x: other.x, y: b.arena.terrain.height(other.x, other.z) + 1.6, z: other.z })) continue;
      const victim = other.soldiers.find((p) => p.down === null)!;
      b.report({ type: 'rifle', from: eye, to: { x: victim.x, y: victim.y + 1, z: victim.z } });
      if (s.team === 0 && other.seen > 1) other.seen = 0;
      if (b.random() < 0.13) this.fell(b, other, [victim], eye, s.gunner, 1.5);
      break;
    }
  }

  /** People run from a forest fire, and fall in it. */
  private flee(b: Battle): void {
    const woods = b.arena.woods!;
    for (const s of this.squads) {
      const near = woods.burning.find((p) => distance2d(p, s) < 26);
      if (!near) continue;
      this.scare(s, near);
      const caught = s.soldiers.filter((p) => p.down === null && woods.flames(p.x, p.z) && b.random() < 0.2);
      this.fell(b, s, caught, near, near.by && near.by.team !== s.team ? near.by : s.gunner, 1);
    }
  }

  /** Whoever stands under a mech or in front of a tank is run over. */
  private crush(b: Battle): void {
    for (const u of b.units) {
      if (!alive(u) || u.mech.airborne || Math.abs(u.mech.speed) < 1.5 || u.chassis.kind === 'air' || u.chassis.kind === 'turret') continue;
      const reach = u.chassis.radius + 0.6;
      for (const s of this.squads) {
        if (s.team === u.team || s.aboard || Math.abs(s.x - u.mech.x) > 24 || Math.abs(s.z - u.mech.z) > 24) continue;
        const under = s.soldiers.filter((p) => p.down === null && Math.hypot(p.x - u.mech.x, p.z - u.mech.z) < reach && Math.abs(p.y - u.mech.y) < 3);
        this.fell(b, s, under, u.mech, u, 3);
      }
    }
  }

  /** Machines without the player at the controls sweep squads near them with their small guns. */
  private machines(b: Battle): void {
    for (const u of b.units) {
      if (u.player || !alive(u) || u.hologram !== null || u.shutdown || !u.ai || u.ai.sight <= 0 || !u.mounts.length || b.random() > 0.3) continue;
      const s = this.squads.find((q) => q.team !== u.team && !q.aboard && standing(q) > 0 && distance2d(q, u.mech) < 130);
      if (!s) continue;
      const p = s.soldiers.find((q) => q.down === null)!;
      const mount = u.mounts.find((m) => mountAlive(u, m));
      if (!mount) continue;
      const from = muzzle(u, mount);
      const to = { x: p.x, y: p.y + 0.8, z: p.z };
      if (!b.arena.clear(from, to)) continue;
      b.report({ type: 'rifle', from, to });
      if (b.random() < 0.55) this.fell(b, s, [p], from, u, 2);
      this.scare(s, u.mech);
    }
  }
}

export const standing = (s: Squad): number => s.soldiers.reduce((n, p) => n + (p.down === null ? 1 : 0), 0);
