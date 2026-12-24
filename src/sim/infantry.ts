import type { Battle } from './battle';
import { ALERT, radio } from './alert';
import { CURIOUS, footfall, signature, traced } from './stealth';
import { alive, centre, cloakReach, cloaked, createVehicle, muzzle, mountAlive, type Team, type Unit } from './unit';
import { clamp, distance2d, towards, type Vec2, type Vec3 } from './vec';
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
  /** Has climbed into a mech */
  inside?: boolean;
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
  /** How sure it is that an enemy is there, 0..1; at 1 it shoots. Where it suspects him, and seconds until it has told the others by radio */
  notice: number;
  suspect: Vec2 | null;
  word: number;
  told: boolean;
  /** Where it stood before it took cover, and where it hides */
  post: Vec2 | null;
  cover: Vec2 | null;
  /** How far its people stand apart: more under fire */
  loose: number;
  /** Seconds until those with a launcher have taken aim; 0 while nobody does */
  aim: number;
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
  laser: 2.8, pulse: 2.6, bullet: 2.4, shell: 5, slug: 3, plasma: 6, rocket: 6.4, guided: 5, scatter: 2, arc: 7, mortar: 10,
  beam: 2.2, rotary: 2.4, prism: 2.4, flame: 4.2, swarm: 4.5, lance: 3, blade: 6, saw: 4, hammer: 9, buster: 10, torpedo: 6, cryo: 4, vortex: 8, disc: 2.5, thermite: 5, pulsar: 5,
};
/** How far people on foot see a machine that is as easy to notice as can be, and how much farther once they know of it */
const SIGHT = { eyes: 165, sharp: 1.6, most: 210 } as const;
/** Two of them carry launchers. They take aim for a moment, in full view, before they fire. Squads take turns, so that there is time to deal with each. */
const LAUNCH = { tubes: 2, aim: 1.1, least: 14, most: 185, rest: 8, gap: 3 } as const;
/** Nobody on foot stays nearer to a mech than this. */
const DREAD = 27;
const WALK = 3.6;
const RUN = 6.4;
/** A single rocket from the shoulder */
const TUBE: WeaponSpec = { ...WEAPONS.rockets6, name: 'Rocket launcher', short: 'ROCKET', damage: 20, salvo: 1, speed: 130, range: 190 };
export const SQUAD_SIZE = 8;

/** Soldiers on foot. They fight in squads, and a single rocket is enough for all of them. */
export class Infantry {
  squads: Squad[] = [];
  private clock = 0;

  add(b: Battle, team: Team, at: Vec2, o: { route?: Vec2[]; tag?: string; size?: number } = {}): Squad {
    const id = b.newId();
    const gunner = createVehicle(id, team, 'scout', b.arena, at, 0);
    gunner.name = 'Infantry';
    // Missions that weaken their machines a lot do not turn the rockets of people into fireworks.
    gunner.power = team === 1 ? (b.enemyPower > 0 ? Math.max(b.enemyPower, Math.sqrt(b.enemyPower) * 0.63) : 0) : 0.3;
    const soldiers = Array.from({ length: o.size ?? SQUAD_SIZE }, (_, i): Soldier => {
      // A loose crowd that keeps its distances
      const [a, r] = [i * 2.4 + b.random(), 1.4 + Math.sqrt(i) * 1.6];
      const [dx, dz] = [Math.cos(a) * r, Math.sin(a) * r];
      return { x: at.x + dx, y: b.arena.terrain.height(at.x + dx, at.z + dz), z: at.z + dz, dx, dz, heading: b.random() * 6.28, walked: b.random(), moving: false, down: null, vx: 0, vy: 0, vz: 0 };
    });
    const squad: Squad = {
      id, team, x: at.x, z: at.z, soldiers, route: o.route ?? [], tag: o.tag ?? '', target: null, notice: 0, suspect: null, word: 0, told: false, post: null, cover: null, loose: 1, aim: 0, panic: 0, away: 0, side: 1,
      look: b.random(), burst: b.random(), rocket: 4 + b.random() * 7, seen: 99, gunner,
    };
    this.squads.push(squad);
    return squad;
  }

  /** Squads of one side with somebody left in them. */
  of(team: Team, tag?: string): Squad[] {
    return this.squads.filter((s) => s.team === team && standing(s) > 0 && (tag === undefined || s.tag === tag));
  }

  /** Something struck the ground, a wall or a machine: whoever is near falls. Returns whether anybody did. */
  hit(b: Battle, at: Vec3, spec: WeaponSpec, owner: Unit, everybody = false): boolean {
    let struck = false;
    const radius = Math.max(SPLASH[spec.shot], (spec.blast ?? 0) * 1.1);
    for (const s of this.squads) {
      if ((s.team === owner.team && !everybody) || s.aboard || Math.hypot(s.x - at.x, s.z - at.z) > radius + 45) continue;
      const fallen = s.soldiers.filter((p) => p.down === null && Math.hypot(p.x - at.x, p.z - at.z) < radius && Math.abs(p.y + 1 - at.y) < radius + 2);
      this.fell(b, s, fallen, at, owner, spec.shot === 'bullet' || spec.shot === 'laser' ? 1.5 : 7);
      this.scare(b, s, at, owner);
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

  /** A jet of flame takes everybody in its cone, and fire leaps from one to the next. */
  scorch(b: Battle, from: Vec3, d: Vec3, range: number, owner: Unit): boolean {
    let struck = false;
    for (const s of this.squads) {
      if (s.team === owner.team || s.aboard || Math.hypot(s.x - from.x, s.z - from.z) > range + 20) continue;
      const caught = s.soldiers.filter((p) => {
        if (p.down !== null) return false;
        const [x, y, z] = [p.x - from.x, p.y + 0.9 - from.y, p.z - from.z];
        const t = x * d.x + y * d.y + z * d.z;
        if (t < 0 || t > range || Math.hypot(x - d.x * t, (y - d.y * t) * 0.7, z - d.z * t) > 2.6 + t * 0.15) return false;
        return b.random() < 0.45 && b.arena.clear(from, { x: p.x, y: p.y + 0.9, z: p.z });
      });
      if (!caught.length) continue;
      const near = s.soldiers.filter((p) => p.down === null && !caught.includes(p) && caught.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 2.6) && b.random() < 0.5);
      this.fell(b, s, [...caught, ...near], from, owner, 1.5);
      this.scare(b, s, from, owner);
      struck = true;
    }
    return struck;
  }

  /** A noise that people on foot hear as well as machines do */
  hear(at: Vec2, radius: number, amount: number): void {
    for (const s of this.squads) {
      if (s.team !== 1 || s.target || s.aboard || distance2d(s, at) > radius) continue;
      s.notice = Math.min(0.7, Math.max(s.notice, 0) + amount);
      if (s.notice >= CURIOUS) s.suspect = { x: at.x, z: at.z };
    }
  }

  /** They run for the nearest cover, or straight away from the danger where there is none. */
  private scare(b: Battle, s: Squad, from: Vec2, by: Unit | null = null): void {
    s.panic = Math.max(s.panic, 3.5);
    s.away = Math.atan2(s.x - from.x, s.z - from.z);
    s.aim = 0;
    if (s.pace || s.team === 0) return;
    if (by && by.team !== s.team) {
      s.notice = Math.max(s.notice, 0.6);
      s.suspect ??= { x: from.x, z: from.z };
    }
    s.post ??= { x: s.x, z: s.z };
    const threat = s.target ?? by;
    if (!threat || this.sought === b.time) return;
    if (s.cover && !this.open(b, s.cover, threat)) return;
    this.sought = b.time;
    s.cover = this.shelter(b, s, threat);
  }

  /** When somebody last looked for cover; only one squad does so in each step. */
  private sought = -1;
  /** From when on the next squad may take aim at the player */
  private turn = 0;

  private open(b: Battle, p: Vec2, threat: Unit): boolean {
    const eye = { x: threat.mech.x, y: threat.mech.y + threat.chassis.height * 0.9, z: threat.mech.z };
    return distance2d(p, threat.mech) < DREAD || b.arena.clear(eye, { x: p.x, y: b.arena.footing(p.x, p.z) + 1.2, z: p.z });
  }

  /** The nearest place where a house, a rock or a rise stands between the squad and a machine */
  private shelter(b: Battle, s: Squad, threat: Unit): Vec2 | null {
    const away = Math.atan2(s.x - threat.mech.x, s.z - threat.mech.z);
    for (const r of [12, 22, 34, 48]) {
      for (const turn of [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
        const p = { x: s.x + Math.sin(away + turn) * r, z: s.z + Math.cos(away + turn) * r };
        const y = b.arena.footing(p.x, p.z);
        if (!b.arena.inside(p.x, p.z) || Math.abs(y - b.arena.footing(s.x, s.z)) > r * 0.6 || b.arena.obstacle(p.x, p.z, y, 3) || b.arena.woods?.flames(p.x, p.z)) continue;
        if (!this.open(b, p, threat)) return p;
      }
    }
    return null;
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
        if (t < 0 || t > (best ?? max) || Math.hypot(x - d.x * t, (y - d.y * t) * 0.8, z - d.z * t) > 1.35) continue;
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
    const to = (p: Vec2) => Math.atan2(p.x - s.x, p.z - s.z);
    let course: number | null = null;
    s.loose += (((s.panic > 0 || s.target) && !s.pace ? 1.3 : 1) - s.loose) * Math.min(1, dt);
    if (s.panic > 0 && !s.pace) course = !s.cover ? s.away : distance2d(s, s.cover) > 3 ? to(s.cover) : null;
    else if (s.post && !s.target && !s.route.length) {
      // Out of the cover again as soon as nothing is right there, until they see what to shoot at
      if (distance2d(s, s.post) < 4) s.post = s.cover = null;
      else if (!b.units.some((u) => u.team !== s.team && alive(u) && distance2d(u.mech, s.post!) < DREAD + 14)) course = to(s.post);
    }
    else if (s.route.length && (s.pace || s.target === null || distance2d(s, s.target.mech) > 120)) {
      if (distance2d(s, s.route[0]!) < 5) s.route.shift();
      else course = Math.atan2(s.route[0]!.x - s.x, s.route[0]!.z - s.z);
    }
    const pace = s.pace ?? (s.panic > 0 ? RUN : WALK);
    if (course !== null) {
      // Around houses: try more and more to the side. Close to a wall they squeeze along it; and the middle of a squad can lie in a house around which its people stand.
      // Only those who have to arrive somewhere do that; soldiers move as the older missions are balanced for.
      const room = s.pace ? [2, 0.4].find((r) => !arena.obstacle(s.x, s.z, arena.footing(s.x, s.z), r)) ?? null : 2;
      let held = true;
      for (const turn of s.pace ? [0, s.side * 0.6, s.side * 1.3, s.side * 1.7, s.side * -0.6, s.side * -1.3] : [0, 0.6, -0.6, 1.3, -1.3]) {
        const [x, z] = [s.x + Math.sin(course + turn) * pace * dt, s.z + Math.cos(course + turn) * pace * dt];
        if (!arena.inside(x, z) || (room !== null && arena.obstacle(x, z, arena.footing(x, z), room)) || (arena.woods?.flames(x, z) && !arena.woods.flames(s.x, s.z))) continue;
        s.x = x;
        s.z = z;
        if (turn) s.side = turn > 0 ? 1 : -1;
        held = false;
        break;
      }
      if (held) {
        // No way through: somewhere else, then
        s.cover = null;
        s.away += 1.9;
        if (s.panic <= 0) s.post = null;
      }
    }
    for (const p of left) {
      const [tx, tz] = [s.x + p.dx * s.loose - p.x, s.z + p.dz * s.loose - p.z];
      const d = Math.hypot(tx, tz);
      p.moving = d > (p.moving ? 0.4 : 1.6);
      if (!p.moving) {
        const at = s.target?.mech ?? s.suspect;
        if (at) p.heading = Math.atan2(p.x - at.x, p.z - at.z);
        continue;
      }
      const go = Math.min(d, pace * 1.12 * dt);
      const to = Math.atan2(tx, tz);
      for (const turn of s.pace ? [0, s.side * 0.9, s.side * 1.5, s.side * -0.9, s.side * -1.5] : [0, 0.9, -0.9]) {
        const [x, z] = [p.x + Math.sin(to + turn) * go, p.z + Math.cos(to + turn) * go];
        const y = arena.footing(x, z);
        if (arena.obstacle(x, z, y, 0.4)) continue;
        Object.assign(p, { x, y, z, heading: to + turn + Math.PI, walked: p.walked + go / 1.7 });
        break;
      }
    }

    if (s.word > 0 && (s.word -= dt) <= 0) {
      s.word = 0;
      s.told = true;
      if (b.guarded && s.suspect) radio(b, s, s.suspect, s.gunner);
    }
    s.look -= dt;
    if (s.look <= 0) {
      s.look = 0.8;
      // A squad is where its people are; whoever a house holds up is waited for.
      const middle = { x: left.reduce((n, p) => n + p.x, 0) / left.length, z: left.reduce((n, p) => n + p.z, 0) / left.length };
      if (distance2d(middle, s) > 13) Object.assign(s, middle);
      this.watch(b, s);
    }
    if (s.panic > 1.5 || !s.target || !alive(s.target) || b.phase !== 'fighting') {
      s.aim = 0;
      return;
    }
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
    const d = distance2d(s, s.target.mech);
    if (s.rocket > 0 || d < LAUNCH.least || d > LAUNCH.most) {
      s.aim = 0;
      return;
    }
    const first = s.aim <= 0;
    if (first && s.team === 1 && s.target.player) {
      if (b.time < this.turn) return;
      this.turn = b.time + LAUNCH.gap;
    }
    if (first) s.aim = LAUNCH.aim;
    const before = s.aim;
    s.aim -= dt;
    // Half of the time at the legs, unless one of them or something else is open already
    const legs = s.target.chassis.kind === 'mech' && s.target.fallen === null && Math.floor(b.time / 10) % 2 === 0 && Object.values(s.target.sections).every((p) => p.core <= 0 || p.armor > 0);
    const spot = { x: goal.x, y: legs ? s.target.mech.y + s.target.chassis.hip * 0.55 : goal.y, z: goal.z };
    // A light mech is a small target that they hardly ever hit squarely. Otherwise two volleys would be the end of it.
    const tube = { ...TUBE, damage: TUBE.damage * (s.target.player ? clamp(s.target.chassis.tons / 55, 0.4, 1) : 1) };
    for (const p of left.slice(0, LAUNCH.tubes)) {
      const from = { x: p.x, y: p.y + 1.7, z: p.z };
      if (s.aim > 0) {
        if (first || Math.floor(before * 10) !== Math.floor(s.aim * 10)) b.report({ type: 'aiming', from, to: spot, at: s.target, first });
        continue;
      }
      const wild = () => (b.random() - 0.5) * (1.5 + d * 0.022);
      b.launch(tube, 'rockets6', s.gunner, from, towards(from, { x: spot.x + wild(), y: spot.y + wild() * 0.5, z: spot.z + wild() }).dir);
    }
    if (s.aim <= 0) {
      s.aim = 0;
      s.rocket = LAUNCH.rest * (0.8 + b.random() * 0.4);
    }
  }

  /** Look for enemies, on foot and in machines. */
  private watch(b: Battle, s: Squad): void {
    const eye = { x: s.x, y: b.arena.terrain.height(s.x, s.z) + 1.6, z: s.z };
    const old = s.target;
    s.target = null;
    // Guards have to notice somebody first, unless the fight has begun already.
    const guards = b.guarded && s.team === 1;
    const aware = !guards || b.alarm > 0 || s.notice >= 1 || b.units.some((u) => u.team === 1 && u.target?.player && distance2d(u.mech, s) < ALERT.reach);
    let best = 0;
    let found: Unit | null = null;
    for (const u of b.units) {
      if (u.team === s.team || !alive(u) || u.hologram !== null) continue;
      const d = distance2d(u.mech, s);
      const v = this.sees(b, eye, u, d, aware || s.notice >= CURIOUS, u === old);
      if (u.chassis.kind === 'mech' && d < DREAD && (v > 0 || !cloaked(u))) this.scare(b, s, u.mech, v > 0 ? u : null);
      // Steps nearby are heard and felt.
      if (guards && s.notice < 0.7 && d < footfall(u) * 1.3) {
        s.notice = Math.min(0.7, s.notice + 0.2);
        s.suspect = { x: u.mech.x, z: u.mech.z };
      }
      if (v <= best) continue;
      best = v;
      found = u;
    }
    if (found) {
      s.notice = guards ? Math.min(1, s.notice + best * (s.notice >= CURIOUS ? 1.6 : 0.9) + (aware ? 0.4 : 0)) : 1;
      if (s.notice >= CURIOUS) s.suspect = { x: found.mech.x, z: found.mech.z };
      if (s.notice >= 1) {
        s.target = found;
        if (!old && s.team === 1 && !s.told && s.word <= 0) s.word = ALERT.word;
      }
    } else {
      s.notice = Math.max(0, s.notice - 0.05);
      if (s.notice === 0) {
        s.suspect = null;
        s.told = false;
      }
    }
    const { player } = b;
    if (s.team === 1 && alive(player)) {
      const d = distance2d(player.mech, s);
      if (d < (b.precise ? 800 : 420) && b.arena.clear({ x: player.mech.x, y: player.mech.y + player.chassis.height * 0.9, z: player.mech.z }, eye)) s.seen = 0;
      else if (b.contacts.scanning > 0 && d < 1000) s.seen = 0;
    }
    if (!aware || s.panic > 1.5) return;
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

  /** How well people on foot see a machine, 0..1. The same things hide it from them as from other machines: size, speed, heat, cover, a cloak and smoke. */
  private sees(b: Battle, eye: Vec3, u: Unit, d: number, sharp: boolean, watched: boolean): number {
    if (cloaked(u) && d > cloakReach(u) && !(watched && traced(eye, u, b.arena))) return 0;
    const range = Math.min(SIGHT.most, SIGHT.eyes * signature(u) * (sharp ? SIGHT.sharp : 1));
    return d > range || !b.arena.clear(eye, centre(u)) ? 0 : 1 - 0.75 * (d / range);
  }

  /** People run from a forest fire, and fall in it. */
  private flee(b: Battle): void {
    const woods = b.arena.woods!;
    for (const s of this.squads) {
      if (s.aboard) continue;
      const near = woods.burning.find((p) => distance2d(p, s) < 26);
      if (!near) continue;
      s.cover = null;
      this.scare(b, s, near);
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
      this.scare(b, s, u.mech, u);
    }
  }
}

export const standing = (s: Squad): number => s.soldiers.reduce((n, p) => n + (p.down === null ? 1 : 0), 0);
