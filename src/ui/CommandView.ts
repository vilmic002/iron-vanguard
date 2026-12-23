import type { Battle } from '../sim/battle';
import { LANCE, type Command, type Step } from '../sim/lance';
import { alive, condition, type Unit } from '../sim/unit';
import { bearing, distance2d, type Vec2, type Vec3 } from '../sim/vec';
import { t } from '../i18n';
import { chart } from './chart';
import { Drone, ring, type Pen } from './Drone';
import { intent, type CommandView } from './command';

const BLUE = '#7cc8ff';
const GREEN = '#58e070';
const AMBER = '#ffc04a';
const RED = '#ff5340';
/** Every kind of order has its colour, on the ground, on the map and in the list. */
const TONE: Record<Command, string> = { move: GREEN, push: AMBER, attack: RED };
const WAYS = {
  move: { name: 'MOVE', text: 'Shoots on the way, stops for nobody' },
  push: { name: 'PUSH', text: 'Destroys whatever stands in the way' },
} as const;

/** Points along a way, close enough together that the line follows the ground */
function dense(way: readonly Vec2[]): Vec2[] {
  return way.flatMap((p, i) => {
    const q = way[i + 1];
    if (!q) return [p];
    const n = Math.min(40, Math.ceil(distance2d(p, q) / 22));
    return Array.from({ length: n }, (_, k) => ({ x: p.x + ((q.x - p.x) * k) / n, z: p.z + ((q.z - p.z) * k) / n }));
  });
}
const places = (s: Step): Vec2[] => (s.kind === 'attack' ? [...s.via, s.target ? s.target.mech : s.was] : [s.to]);
const ahead = (p: Vec2, face: number, r: number): Vec2 => ({ x: p.x - Math.sin(face) * r, z: p.z - Math.cos(face) * r });
const health = (k: number) => (k > 0.6 ? GREEN : k > 0.3 ? AMBER : RED);

/** The battlefield from high above: who does what, and the order that is being given. */
export function paintCommand(pen: Pen, b: Battle, v: CommandView, project: (p: Vec3) => { x: number; y: number } | null, notice: { text: string; color: string } | null): void {
  const { c, w, h } = pen;
  const clock = performance.now() / 1000;
  const drone = new Drone(pen, project, b.arena);
  const { left, right, high, low } = drone;
  drone.lens(clock, 0.6);
  const group = b.lance.chosen(b);
  const chosen = new Set<Unit>(group?.units);
  const roster = b.lance.roster(b);

  const sector = (p: Vec2, face: number, color: string, fill: string, r = 46) =>
    drone.path([p, ...[-1, -0.5, 0, 0.5, 1].map((k) => ahead(p, face + k * LANCE.sector, r))], color, 1.2, true, fill);
  const arrow = (from: Vec2, to: Vec2, color: string, width: number) => {
    const a = bearing(from, to);
    drone.path(dense([from, to]), color, width, false);
    drone.path([ahead(to, a + 2.6, 9), to, ahead(to, a - 2.6, 9)], color, width, false);
  };

  // Goals of the mission
  for (const o of b.objectives) {
    if (o.state !== 'active' || !o.marker) continue;
    const color = o.bonus ? BLUE : AMBER;
    drone.path(ring(o.marker, 15 + Math.sin(clock * 3) * 1.5), color, 1.6);
    const q = drone.ground(o.marker, 14);
    // The goal itself needs no name where one of its places has one.
    const named = o.step && b.objectives.some((p) => p !== o && p.state === 'active' && p.marker && distance2d(p.marker, o.marker!) < 25);
    if (q && !named) pen.text(o.text, ...q, 8.5, color, 'center', true);
  }

  // What everybody has been told
  for (const u of roster) {
    const on = chosen.has(u);
    c.globalAlpha = on ? 1 : 0.4;
    let from: Vec2 = u.mech;
    const steps = b.lance.steps(u);
    for (const s of steps) {
      const way = places(s);
      c.setLineDash([7, 5]);
      c.lineDashOffset = -clock * 14;
      drone.path(dense([from, ...way]), TONE[s.kind], on ? 2 : 1.4, false);
      c.setLineDash([]);
      from = way.at(-1)!;
      if (s.kind === 'attack') continue;
      drone.path(ring(from, 7, 14), TONE[s.kind], 1.6);
      if (s.face !== null) sector(from, s.face, TONE[s.kind], 'rgba(255,255,255,.08)', 30);
    }
    const face = b.lance.watching(u);
    if (face !== null) sector(u.mech, face, BLUE, 'rgba(124,200,255,.13)');
    c.globalAlpha = 1;
  }

  for (const u of b.units) {
    if (!alive(u) || u.hologram !== null) continue;
    const contact = u.team === 1 ? b.contacts.get(u) : null;
    if (u.team === 1 && !contact) continue;
    if (chosen.has(u)) drone.path(ring(u.mech, u.chassis.radius + 5, 20), '#fff', 2.2);
    drone.box(u, contact ?? u.mech, u.team === 1 ? RED : chosen.has(u) ? '#fff' : BLUE, u.player ? 'YOU' : u.name, u.player || chosen.has(u));
  }

  // The building that the player has marked
  const { structure } = b;
  if (structure) {
    const corners = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]): Vec2 => {
      const [p, q] = [i * (structure.w / 2 + 2), j * (structure.d / 2 + 2)];
      return { x: structure.x + p * structure.cos + q * structure.sin, z: structure.z - p * structure.sin + q * structure.cos };
    });
    drone.path(corners, RED, 2, true, 'rgba(255,83,64,.14)');
    const q = drone.ground(structure, structure.h + 6);
    if (q) pen.text(structure.name, ...q, 8.5, RED, 'center', true);
  }

  // The order that is being given
  const [x, y] = [w / 2, h / 2];
  const order = intent(b, v);
  const color = TONE[order.kind];
  const foe = order.target ?? order.building;
  const name = order.target ? t(order.target.name) : order.building ? t(order.building.name) : '';
  if (foe) {
    const r = order.target ? order.target.chassis.radius + 7 : Math.max(order.building!.w, order.building!.d) * 0.6;
    drone.path(ring(order.at, r + Math.sin(clock * 6)), RED, 2.4);
    if (order.face !== null) arrow({ x: v.x, z: v.z }, ahead(order.at, order.face, -r), RED, 3);
  } else {
    drone.path(ring(order.at, 8), color, 2.2, true, 'rgba(255,255,255,.1)');
    if (order.face !== null) {
      sector(order.at, order.face, color, 'rgba(255,255,255,.12)', Math.max(40, distance2d(order.at, v)));
      arrow(order.at, v, color, 2.6);
    }
  }
  if (!v.drag) drone.sight();
  const what = order.kind === 'attack' ? t(order.face === null ? 'ATTACK {0}' : 'ATTACK {0} FROM THIS SIDE', name)
    : `${t(WAYS[order.kind].name)}${order.face === null ? '' : t(' AND WATCH THIS WAY')}`;
  pen.text(what, x + 24, y + 18, 11, color, 'left', true);
  pen.text(`${Math.round(distance2d(b.player.mech, order.at))} m`, x + 24, y + 31, 9.5, '#fff');
  if (notice) pen.text(notice.text, x, y - 58, 11, notice.color, 'center', true);

  // Who listens
  pen.text('COMMAND', left + 10, high + 13, 13, GREEN, 'left', true);
  drone.compass(v.view, left + 92, high + 14, GREEN);
  const groups = b.lance.groups(b);
  const tall = Math.min(30, (low - high - 70) / Math.max(1, groups.length));
  groups.forEach((g, i) => {
    const on = g === group || g.name === group?.name;
    const top = high + 26 + i * tall;
    const k = g.units.reduce((s, u) => s + condition(u), 0) / g.units.length;
    const doing = [...new Set(g.units.map((u) => b.lance.doing(u)))];
    c.fillStyle = on ? 'rgba(150,116,16,.88)' : 'rgba(2,18,12,.66)';
    c.fillRect(left + 8, top, 148, tall - 3);
    const [a, z] = [top + (tall - 3) * 0.3, top + (tall - 3) * 0.72];
    const [u] = g.units;
    pen.text(g.name, left + 14, a, 10, on ? '#fff' : BLUE, 'left', true);
    pen.text(g.units.length > 1 ? `${g.units.length}` : u!.chassis.name, left + 150, a, 8, on ? '#ffeec0' : BLUE, 'right');
    const task = doing.length > 1 ? 'VARIOUS' : doing[0]!.toUpperCase();
    pen.text(task, left + 14, z, 8.5, on ? '#fff' : TONE[doing[0] as Command] && doing.length === 1 ? TONE[doing[0] as Command] : '#dfe8e2', 'left', true);
    if (g.units.every((e) => b.lance.quiet(e))) pen.text('NO FIRE', left + 108, z, 7.5, RED, 'right', true);
    c.fillStyle = 'rgba(255,255,255,.18)';
    c.fillRect(left + 112, z - 2, 38, 4);
    c.fillStyle = health(k);
    c.fillRect(left + 112, z - 2, 38 * k, 4);
  });

  // How they walk; messages have the upper edge
  const tabs = low - 66;
  (['move', 'push'] as const).forEach((kind, i) => {
    const on = v.kind === kind;
    const at = x + (i ? 4 : -214);
    c.fillStyle = on ? 'rgba(4,30,18,.92)' : 'rgba(2,14,9,.55)';
    c.fillRect(at, tabs, 210, 32);
    if (on) {
      c.strokeStyle = TONE[kind];
      c.lineWidth = 1.6;
      c.strokeRect(at, tabs, 210, 32);
    }
    c.globalAlpha = on ? 1 : 0.6;
    pen.text(WAYS[kind].name, at + 8, tabs + 10, 10.5, TONE[kind], 'left', true);
    pen.text(WAYS[kind].text, at + 8, tabs + 23, 8.5, '#dfe8e2');
    c.globalAlpha = 1;
  });

  // The whole battlefield in the corner, turned like the picture: up is the same way on both
  const size = Math.min(128, h * 0.34);
  const [mx, my] = [right - size - 8, high + 8];
  const [sin, cos] = [Math.sin(v.view), Math.cos(v.view)];
  const fit = 1 / (Math.abs(sin) + Math.abs(cos));
  c.save();
  c.globalAlpha = 0.9;
  c.translate(mx + size / 2, my + size / 2);
  c.rotate(v.view);
  c.scale(fit, fit);
  const flat = chart(c, b.arena, -size / 2, -size / 2, size);
  c.restore();
  const spot = (p: Vec2): [number, number] => {
    const [px, py] = flat(p);
    return [mx + size / 2 + (px * cos - py * sin) * fit, my + size / 2 + (px * sin + py * cos) * fit];
  };
  pen.text('N', ...spot({ x: 0, z: -b.arena.edge * 0.88 }), 9, '#fff', 'center', true);
  const dot = (p: Vec2, color: string, r: number) => {
    const [px, py] = spot(p);
    c.fillStyle = color;
    c.fillRect(px - r, py - r, r * 2, r * 2);
  };
  for (const u of roster) {
    let from: Vec2 = u.mech;
    for (const s of b.lance.steps(u)) for (const p of places(s)) {
      pen.line(TONE[s.kind], 1, ...spot(from), ...spot(p));
      from = p;
    }
  }
  for (const o of b.objectives) if (o.state === 'active' && o.marker) {
    const [px, py] = spot(o.marker);
    c.strokeStyle = o.bonus ? BLUE : AMBER;
    c.lineWidth = 1.4;
    c.strokeRect(px - 3.5, py - 3.5, 7, 7);
  }
  for (const k of b.contacts.list) dot(k, RED, 1.5);
  if (structure) dot(structure, RED, 2.6);
  for (const u of roster) dot(u.mech, chosen.has(u) ? '#fff' : BLUE, 1.8);
  dot(b.player.mech, GREEN, 2);
  const [cx, cy] = spot(v);
  pen.line('#fff', 1.2, cx - 6, cy, cx + 6, cy);
  pen.line('#fff', 1.2, cx, cy - 6, cx, cy + 6);
  pen.text('L move   R turn, zoom', mx + size / 2, my + size + 10, 8.5, '#dfe8e2', 'center');

  const all = group?.units.every((u) => b.lance.doing(u) === 'follow') ?? false;
  const silent = group?.units.every((u) => b.lance.quiet(u)) ?? false;
  drone.keys(v.drag
    ? [['L', order.target || order.building ? 'draw the side they come from' : 'draw where they look'], ['RT', 'let go: give the order'], ['LT', 'hold: after the others'], ['B', 'cancel']]
    : [['RT', 'order, hold: direction'], ['LT', 'hold: queue'], ['LB RB', 'who'], ['← →', 'move / push'], ['↓', 'halt'], ['↑', silent ? 'open fire' : 'cease fire'], ['Y', all ? 'as you like' : 'follow me'], ['X', 'next'], ['B', 'back']]);
}
