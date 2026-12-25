import { t } from '../i18n';
import type { BuildingKind, BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import { applyCheckpoint, takeCheckpoint, type Checkpoint } from './checkpoint';
import type { ChassisId, VehicleId } from './chassis';
import { standing } from './infantry';
import { defaultLoadout, type Loadout } from './loadout';
import { smoothstep } from './terrain';
import type { Unit } from './unit';
import { distance2d, type Vec2 } from './vec';
import type { WeaponId } from './weapons';

/** What the scripts of all missions are made of. */

export function variant(chassis: ChassisId, weapons: Record<string, WeaponId | null> = {}, armor = 1): Loadout {
  const l = defaultLoadout(chassis);
  // Others fight from farther away than the player's own Jackal.
  if (chassis === 'sakal') Object.assign(l.weapons, { ra1: null, rt1: null, lt1: 'guided10' });
  Object.assign(l.weapons, weapons);
  l.armor *= armor;
  return l;
}

/** A Nightjar that stalks in a cloak and strikes with a blade */
export const hunter = (armor = 1): Loadout => ({ ...variant('lelek', { la1: 'saber' }, armor), tools: ['cloak'] });

export const near = (b: Battle, p: Vec2, r: number) => distance2d(b.player.mech, p) < r;
export const at = (kind: BuildingKind, x: number, z: number, o: Omit<BuildingSpec, 'kind' | 'x' | 'z'> = {}): BuildingSpec => ({ kind, x, z, ...o });

/** A mission is a row of stages; there is always exactly one main goal. */
export interface Stage {
  text: string | ((b: Battle) => string);
  /** Radio message at its beginning */
  say?: string | ((b: Battle) => string);
  /** What to do, in a few words: stands below the goal and in the mission log */
  how?: string | ((b: Battle) => string);
  marker?: Vec2 | ((b: Battle) => Vec2 | null);
  /** Name of the place at the marker */
  label?: string | ((b: Battle) => string);
  /** After a defeat the mission can go on from the beginning of this stage. Needs `resume` of the script. */
  checkpoint?: boolean;
  /** Seconds of rest before it begins */
  delay?: number;
  begin?(b: Battle): void;
  update?(b: Battle, dt: number): void;
  progress?(b: Battle): string;
  done(b: Battle): boolean;
  /** The chance is gone, and the mission goes on without it. */
  missed?(b: Battle): boolean;
  /** Runs once when it is over. */
  after?(b: Battle): void;
}

/** Between two stages of a long mission the crew patches up the armor: a share of what each part can carry. Lost parts stay lost. */
function mend(b: Battle, share: number): void {
  for (const s of Object.values(b.player.sections)) if (s.core > 0) s.armor = Math.min(s.maxArmor, s.armor + s.maxArmor * share);
  b.report({ type: 'notice', text: 'ARMOR PARTLY REPAIRED' });
}

const said = (s: string | ((b: Battle) => string) | undefined, b: Battle): string | undefined => (typeof s === 'function' ? s(b) : s);
export function staged(list: Stage[], also: { mend?: number; start?(b: Battle): void; update?(b: Battle, dt: number, stage: number): void; resume?(b: Battle, c: Checkpoint): void } = {}): MissionScript {
  let index = 0;
  let open = false;
  let wait = 0;
  const id = () => `s${index}`;
  const begin = (b: Battle) => {
    const s = list[index]!;
    open = true;
    if (s.checkpoint) b.checkpoint = takeCheckpoint(b, index);
    s.begin?.(b);
    b.addObjective({ id: id(), text: said(s.text, b)!, marker: typeof s.marker === 'function' ? s.marker(b) : (s.marker ?? null), step: index + 1, steps: list.length, how: said(s.how, b), label: said(s.label, b) });
    const say = said(s.say, b);
    if (say) b.radio(say);
  };
  return {
    start(b) {
      begin(b);
      also.start?.(b);
    },
    ...(also.resume && {
      // Everything before that stage counts as done, with what follows from it, but nobody talks about it again.
      resume(b: Battle, c: Checkpoint) {
        applyCheckpoint(b, c);
        also.resume!(b, c);
        for (index = 0; index < c.stage; index++) {
          const s = list[index]!;
          if (index) b.addObjective({ id: id(), text: said(s.text, b)!, step: index + 1, steps: list.length });
          b.settle(id(), s.missed?.(b) && !s.done(b) ? 'failed' : 'done');
          s.after?.(b);
        }
        b.panels = b.panels.filter((p) => p.door !== 'service' || c.bays.includes(p.console.id));
        for (const o of b.objectives) if (o.bonus && c.bonus[o.id] && c.bonus[o.id] !== 'active') o.state = c.bonus[o.id]!;
        b.takeEvents();
        b.journal.length = 0;
        if (c.stage) begin(b);
      },
    }),
    update(b, dt) {
      also.update?.(b, dt, index);
      if (b.phase !== 'fighting') return;
      const s = list[index]!;
      if (!open) {
        wait -= dt;
        if (wait <= 0) begin(b);
        return;
      }
      s.update?.(b, dt);
      const o = b.objective(id());
      if (typeof s.marker === 'function') o.marker = s.marker(b);
      if (typeof s.label === 'function') o.label = s.label(b);
      if (s.progress) o.progress = s.progress(b);
      const done = s.done(b);
      if (!done && !s.missed?.(b)) return;
      b.settle(id(), done ? 'done' : 'failed');
      s.after?.(b);
      if (done && also.mend && index < list.length - 1) {
        mend(b, also.mend);
        b.journal.push({ at: b.time, text: t('Field repair: +{0} % armor', Math.round(also.mend * 100)), from: 'note' });
      }
      index++;
      open = false;
      if (index === list.length) {
        index--;
        open = true;
        b.finish('won');
      } else wait = list[index]!.delay ?? 2;
    },
  };
}

/** Machines and squads with a tag that still fight; a squad with one or two people left has given up. */
export const left = (b: Battle, tag: string) => b.hostiles(tag).length + b.infantry.of(1, tag).filter((s) => standing(s) > 2).length;
export const count = (tag: string) => (b: Battle) => t('{0} left', left(b, tag));
/** Whoever with this tag is nearest to the player */
export const nearest = (tag: string, otherwise: Vec2 | null = null) => (b: Battle): Vec2 | null => {
  const list = [...b.hostiles(tag).map((u) => u.mech), ...b.infantry.of(1, tag).filter((s) => standing(s) > 2)];
  const p = list.sort((x, y) => distance2d(x, b.player.mech) - distance2d(y, b.player.mech))[0];
  return p ? { x: p.x, z: p.z } : otherwise;
};
/** A place to hold; once only stragglers are left, wherever the nearest of them is. */
export const around = (tag: string, place: Vec2) => (b: Battle): Vec2 => (left(b, tag) > 0 && left(b, tag) <= 2 ? nearest(tag, place)(b)! : place);
/** Ordinary machines that go with the player's mech. */
export function escort(b: Battle, kinds: VehicleId[], at: Vec2): void {
  kinds.forEach((kind, i) => {
    b.addVehicle(0, kind, { x: at.x + (i - kinds.length / 2) * 16, z: at.z }, { tag: 'company' }).ai!.leader = b.player;
  });
}
/** Send the squads of the company on. */
export function advance(b: Battle, way: Vec2[]): void {
  b.infantry.of(0, 'company').forEach((s, i) => {
    s.route = way.map((p) => ({ x: p.x + ((i % 3) - 1) * 9, z: p.z + (i >> 1) * 8 }));
  });
}
export const drive = (u: Unit, way: Vec2[], pace: number) => Object.assign(u.ai!, { patrol: way, leg: 0, pace });

/** Whoever stands guard at a place and walks back to it. */
export const post = (u: Unit, p: Vec2 = { x: u.mech.x, z: u.mech.z }) => (Object.assign(u.ai!, { post: { x: p.x, z: p.z } }), u);
export const intact = (b: Battle, tag: string) => b.arena.buildings.filter((x) => x.tag === tag && !x.dead);
export const below = (b: Battle) => b.arena.terrain.indoors(b.player.mech.x, b.player.mech.z, b.player.mech.y);
/** All panels of the map, by their tags `panel:…` */
export const wire = (b: Battle) => {
  b.panels = b.arena.buildings.filter((x) => x.kind === 'console' && x.tag.startsWith('panel:')).map((x) => ({ console: x, door: x.tag.slice(6), held: 0 }));
};
export const plates = (b: Battle) => {
  b.plates = b.arena.buildings.filter((x) => x.kind === 'plate').map((building) => ({ building, door: building.tag.slice(6), down: false }));
};
export const relays = (b: Battle, time = 16) => {
  b.relays = b.arena.buildings.filter((x) => x.kind === 'relay').map((building) => ({ building, door: building.tag.slice(6), time, left: 0, latched: false }));
};
/** A machine on top of a building */
export function atop(b: Battle, kind: VehicleId, at: Vec2, options: { tag?: string; sight?: number } = {}): Unit {
  const u = b.addVehicle(1, kind, at, options);
  Object.assign(u.mech, { x: at.x, z: at.z, y: b.arena.ground(at.x, at.z, 999) });
  return u;
}
/** A place of work: open for the engineers from now on */
export function open(b: Battle, id: string): void {
  b.site(id).open = true;
}
/** Seconds as the display shows them */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.ceil(s % 60)) % 60).padStart(2, '0')}`;
/** 1 around `middle`, 0 farther away than `width`; for drawing land */
export const bump = (v: number, middle: number, width: number) => 1 - smoothstep(width * 0.5, width, Math.abs(v - middle));
/** Whoever has no engineers at a place does their work: slower than they would, and standing right there. */
export function labour(b: Battle, dt: number): void {
  if (!b.crew) return;
  for (const s of b.sites) {
    if (!s.open || s.done || !near(b, s, LABOUR.reach) || (b.crew.count > 0 && b.crew.order === 'work' && b.crew.site === s)) continue;
    s.worked = Math.min(s.time, s.worked + dt * LABOUR.pace);
    s.done = s.worked >= s.time;
    if (s.done) b.report({ type: 'notice', text: 'WORK DONE' });
  }
}
/** How near the mech has to stand for that, and its share of the speed of the team */
export const LABOUR = { reach: 26, pace: 0.45 } as const;
/** How far the work at a place has come */
export const worked = (id: string) => (b: Battle) => `${Math.round((b.site(id).worked / b.site(id).time) * 100)} %`;
