import { covers, type Building } from '../sim/arena';
import type { Battle, PlayerInput } from '../sim/battle';
import type { Command } from '../sim/lance';
import type { Unit } from '../sim/unit';
import { bearing, clamp, distance2d, type Vec2 } from '../sim/vec';
import { Btn } from '../input/gamepad';

/** A camera in the sky that the player steers */
export interface Flight extends Vec2 {
  /** Direction in which it looks, and how close it is, 0..1 */
  view: number;
  near: number;
  /** How far the picture has opened, 0..1 */
  open: number;
}

/** Steer it as in other games seen from above: the left stick moves it over the ground, always towards where the stick points on the screen. The right one turns it, or brings it closer. */
export function glide(f: Flight, { controls }: PlayerInput, dt: number, pace: number, invert: boolean): void {
  const [turn, zoom] = [controls.torsoYaw, controls.torsoPitch * (invert ? -1 : 1)];
  // Only one of the two at a time, so that nobody turns the map while bringing it closer.
  if (Math.abs(turn) > Math.abs(zoom)) f.view -= turn * dt * 1.9;
  else f.near = clamp(f.near + zoom * dt * 0.9, 0, 1);
  // Finer near the centre of the stick
  const fast = pace * dt * Math.sqrt(Math.min(1, Math.hypot(controls.turn, controls.throttle)));
  const [right, up] = [controls.turn * fast, controls.throttle * fast];
  const [sin, cos] = [Math.sin(f.view), Math.cos(f.view)];
  [f.x, f.z] = [f.x + right * cos - up * sin, f.z - right * sin - up * cos];
  f.open += dt * 2.6;
}

/** What an order is about: a place, an enemy or one of its buildings */
export interface Goal {
  at: Vec2;
  target: Unit | null;
  building: Building | null;
}

export interface CommandView extends Flight {
  /** How they walk to a place */
  kind: 'move' | 'push';
  /** Where the trigger was pulled; from there the direction is drawn */
  drag: Goal | null;
}

/** The battle almost stands still meanwhile. */
export const COMMAND_PACE = 0.08;
/** Metres that the cursor has to move until a direction counts */
const DRAWN = 14;

export function openCommand(b: Battle): CommandView | null {
  const { player } = b;
  if (b.phase !== 'fighting' || player.deadFor !== null || !b.lance.roster(b).length) return null;
  const { target, mech } = player;
  // The marked building or the selected enemy lies under the cursor at once: one more press sends them at it.
  const contact = b.pointed && b.structure ? b.structure : target && b.contacts.get(target);
  const view = contact && distance2d(contact, mech) > 20 ? bearing(mech, contact) : mech.heading + mech.torsoYaw;
  const at = contact ?? { x: mech.x - Math.sin(view) * 60, z: mech.z - Math.cos(view) * 60 };
  return { x: at.x, z: at.z, view, near: 0.45, open: 0, kind: 'move', drag: null };
}

/** What lies under the cursor. Enemies count only where the player's side knows them to be. */
export function under(b: Battle, v: Flight): Goal {
  const at = { x: v.x, z: v.z };
  const reach = 24 - v.near * 10;
  const contact = b.contacts.list.map((c) => ({ c, d: distance2d(c, at) })).filter(({ d }) => d < reach).sort((p, q) => p.d - q.d)[0]?.c;
  if (contact) return { at: { x: contact.x, z: contact.z }, target: contact.unit, building: null };
  const building = b.arena.buildings.find((x) => (x.team === 1 || x === b.structure) && !x.dead && covers(x, at.x, at.z, 2)) ?? null;
  return { at: building ? { x: building.x, z: building.z } : at, target: null, building };
}

/** The order that letting go of the trigger, or one press, would give now. */
export function intent(b: Battle, v: CommandView): Goal & { kind: Command; face: number | null } {
  const goal = v.drag ?? under(b, v);
  const foe = goal.target !== null || goal.building !== null;
  const drawn = v.drag !== null && distance2d(goal.at, v) > DRAWN;
  // On the ground the line points where they look; from an enemy it leads to the side from which they come.
  return { ...goal, kind: foe ? 'attack' : v.kind, face: !drawn ? null : foe ? bearing(v, goal.at) : bearing(goal.at, v) };
}

/** Buttons while the view is open. Tells which sound belongs to it, or that the view closes. */
export function pressCommand(v: CommandView, b: Battle, pressed: ReadonlySet<number>, down: ReadonlySet<number>): 'move' | 'ok' | 'no' | 'close' | null {
  const { lance } = b;
  const by = Number(pressed.has(Btn.RB)) - Number(pressed.has(Btn.LB));
  if (by) lance.choose(b, by);
  const group = lance.chosen(b);
  if (!group) return 'close';
  const { units } = group;
  if (pressed.has(Btn.B) && v.drag) {
    v.drag = null;
    return 'no';
  }
  if (pressed.has(Btn.B) || pressed.has(Btn.View)) return 'close';
  const release = v.drag !== null && !down.has(Btn.RT);
  if (release || pressed.has(Btn.A)) {
    const { kind, at, target, building, face } = intent(b, v);
    v.drag = null;
    return lance.give(b, units, kind, { at, target, building, face }, down.has(Btn.LT)) ? 'ok' : 'no';
  }
  if (pressed.has(Btn.RT)) {
    v.drag = under(b, v);
    return 'move';
  }
  if (pressed.has(Btn.Left) || pressed.has(Btn.Right)) {
    v.kind = v.kind === 'move' ? 'push' : 'move';
    return 'move';
  }
  if (pressed.has(Btn.Y)) {
    // Whoever walks with the player already is let off the lead.
    if (units.every((u) => lance.doing(u) === 'follow')) lance.release(b, units);
    else lance.follow(b, units);
    return 'ok';
  }
  if (pressed.has(Btn.Down)) {
    lance.hold(b, units);
    return 'ok';
  }
  if (pressed.has(Btn.Up)) {
    lance.hush(b, units);
    return 'ok';
  }
  if (pressed.has(Btn.R3)) {
    // Over to whoever is chosen
    const n = units.length;
    Object.assign(v, { x: units.reduce((s, u) => s + u.mech.x, 0) / n, z: units.reduce((s, u) => s + u.mech.z, 0) / n });
    return 'move';
  }
  if (pressed.has(Btn.X)) {
    const next = after(b, v);
    if (next) Object.assign(v, { x: next.x, z: next.z });
    return next ? 'move' : 'no';
  }
  return by ? 'move' : null;
}

/** From the marked building to one known enemy after the other, then over the goals of the mission */
function after(b: Battle, v: Vec2): Vec2 | null {
  const { mech } = b.player;
  const enemies = b.contacts.list.map((c): Vec2 => ({ x: c.x, z: c.z })).sort((p, q) => distance2d(p, mech) - distance2d(q, mech));
  const goals = b.objectives.flatMap((o) => (o.state === 'active' && o.marker ? [o.marker] : []));
  const list = [...(b.structure ? [{ x: b.structure.x, z: b.structure.z }] : []), ...enemies, ...goals];
  return list[(list.findIndex((p) => distance2d(p, v) < 4) + 1) % list.length] ?? null;
}
