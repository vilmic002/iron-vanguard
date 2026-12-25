import { buttonOf, defaultSets } from '../src/sim/sets';
import { expect, it } from 'vitest';
import { createAi, think } from '../src/sim/ai';
import { Battle, NO_INPUT, type BattleEvent, type MissionScript, type PlayerInput } from '../src/sim/battle';
import { DIFFICULTIES } from '../src/sim/campaign';
import type { Checkpoint } from '../src/sim/checkpoint';
import type { Choices } from '../src/sim/choices';
import { defaultLoadout, type Loadout } from '../src/sim/loadout';
import { MISSIONS, createArena, type MissionId } from '../src/sim/missions';
import { deploy, usual } from '../src/sim/squad';
import { condition, mountAlive } from '../src/sim/unit';
import { standing } from '../src/sim/infantry';
import { levelFor } from '../src/sim/tactics';
import { WEAPONS } from '../src/sim/weapons';
import { distance2d } from '../src/sim/vec';

export const DT = 1 / 60;
export const idle: MissionScript = { start() {}, update() {} };

export function missionBattle(id: MissionId, loadout: Loadout, seed: number, power: number = DIFFICULTIES[1].power, past: Choices = {}, from?: Checkpoint): Battle {
  const m = MISSIONS[id];
  const b = new Battle({ arena: createArena(m), loadout, start: from ?? m.start, heading: from?.heading ?? m.heading, from, script: m.script(), enemyPower: power * (m.ease ?? 1), tactics: levelFor(power), seed, past });
  deploy(b, m, usual(m));
  return b;
}

export function run(b: Battle, input: PlayerInput, seconds: number): BattleEvent[] {
  const events: BattleEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    b.step(input, DT);
    events.push(...b.takeEvents());
  }
  return events;
}

/** Texts of objectives and what somebody who thinks would do about them */
export type Solve = Record<string, (b: Battle) => void>;
/** Play a mission with a simple automatic pilot that fights, then follows the objectives. */
export function autoplay(b: Battle, limit: number, look?: () => void, solve: Solve = {}): void {
  b.climbing = false;
  let stage = '';
  let since = 0;
  let rest = 90;
  let from = { x: b.player.mech.x, z: b.player.mech.z };
  const solved = new Set<string>();
  let stood = { x: 0, z: 0, at: 0 };
  let ai = createAi(() => 0.5, 0.75, 380);
  let clock = 0;
  let fresh = 0;
  while (b.phase === 'fighting' && b.time < limit) {
    // Now and then it starts over, so that it does not circle behind a wall for ever.
    if (b.time >= fresh) {
      fresh = b.time + (b.arena.terrain.works ? 20 : 120);
      look?.();
      b.player.ai = ai = createAi(() => 0.5, 0.75, 380);
    }
    // In rooms it minds only what is near, not what stands behind three walls; in the dark it runs.
    const aimed = b.objectives.find((o) => o.state === 'active' && o.step);
    // On the way to a place far off it does not turn back to those who follow.
    const passing = /submarine pen/.test(aimed?.text ?? '') && !!aimed?.marker && distance2d(aimed.marker, b.player.mech) > 200;
    ai.sight = b.arena.terrain.indoors(b.player.mech.x, b.player.mech.z, b.player.mech.y) ? (b.dark ? 45 : 120) : /extraction|Get out/.test(b.objectives.find((o) => o.state === 'active' && o.step)?.text ?? '') || passing ? 60 : Object.keys(solve).length ? 170 : 380;
    if (Object.keys(solve).length) ai.alerted = false;
    const marker = b.objectives.find((o) => o.state === 'active' && !o.bonus && o.marker)?.marker ?? null;
    const aim = b.objectives.find((o) => o.state === 'active' && o.step)?.text ?? '';
    // It knows no puzzles: once it stands before one, or has looked for a way long enough, the test solves it.
    if (stage !== aim) {
      if (process.env.SHOW) console.log(`${Math.round(b.time)} s  ${Math.round(condition(b.player) * 100)} %  team ${b.crew?.count ?? '-'}  ${aim}`);
      [stage, since, rest] = [aim, b.time, 60];
      from = { x: b.player.mech.x, z: b.player.mech.z };
    }
    // On large maps it keeps to the way ahead and does not chase somebody into the next fort.
    if (Object.keys(solve).length && marker) {
      const r = /crest|charges/.test(aim) ? 40 : /into the station/.test(aim) ? 260 : 130;
      ai.zone = { west: Math.min(from.x, marker.x) - r, east: Math.max(from.x, marker.x) + r, north: Math.min(from.z, marker.z) - r, south: Math.max(from.z, marker.z) + r };
    }
    const key = Object.keys(solve).find((k) => aim.includes(k) && !solved.has(k));
    if (key && ((marker && distance2d(marker, b.player.mech) < 45) || /destroy|bring down|up the ramp/i.test(aim) || b.time - since > 45 || (marker && b.time - since > 3 && b.arena.pathLength('solve', b.player.mech, marker, b.time) === null))) {
      solved.add(key);
      solve[key]!(b);
      b.arena.invalidatePaths();
    }
    // It never looks through the thermal view; a player would see the mines there and go round them.
    if (Object.keys(solve).length) b.mines = b.mines.filter((m) => m.team === 0 || distance2d(m, b.player.mech) > 60);
    const { crew, player: { target } } = b;
    // Nor does it know that bunkers fall to breaching rounds.
    if (Object.keys(solve).length && target?.chassis.id === 'pillbox' && distance2d(target.mech, b.player.mech) < 160) b.hurt(target, 'ct', 6 * DT, b.player);
    // It uses no jets, so a step in the rock can stop it for good; a player would jump on along the way.
    if (Object.keys(solve).length && marker) {
      const { mech } = b.player;
      if (distance2d(stood, mech) > 6 || distance2d(marker, mech) < 50) stood = { x: mech.x, z: mech.z, at: b.time };
      else if (b.time - stood.at > (b.player.target ? 26 : 14) && !crew?.squad.route.length) {
        const heading = b.arena.pathHeading('stuck', mech, marker, b.time);
        const [x, z] = heading === null ? [mech.x, mech.z] : [mech.x - Math.sin(heading) * 16, mech.z - Math.cos(heading) * 16];
        Object.assign(mech, { x, z, y: b.arena.footing(x, z) });
        stood = { x, z, at: b.time - 11 };
      }
    }
    // Whoever fell under a bridge would jump or use the cable.
    const top = b.arena.footing(b.player.mech.x, b.player.mech.z);
    if (Object.keys(solve).length && top - b.player.mech.y > 9) b.player.mech.y = top;
    if (crew?.count && crew.order !== 'work' && !crew.aboard && b.player.mech.speed < 4 && crew.order !== 'come') crew.command(b, 'come');
    if (crew?.aboard && b.sites.some((x) => x.open && !x.done && distance2d(x, b.player.mech) < 40)) crew.command(b, 'work');
    const service = aim.includes('blast door') ? b.panels.find((p) => p.door === 'service' && p.console.z > 0) : undefined;
    const bay = b.panels.find((p) => p.door === 'service' && Math.abs(p.console.y - b.player.mech.y) < 5 && distance2d(p.console, b.player.mech) < (p === service ? 33 : 60));
    if (bay && condition(b.player) < 0.7) b.service(bay);
    else if (service && bay === service) b.panels = b.panels.filter((p) => p !== service);
    ai.post = service?.console ?? marker ?? null;
    const dark = aim.includes('Cut the power') && marker ? b.arena.buildings.find((x) => x.kind === 'feeder' && distance2d(x, marker) < 5)?.tag : undefined;
    const tag = dark ?? (aim.includes('fuel tanks') ? 'raid' : aim.includes('headquarters') ? 'hq' : aim.includes('blast door') ? 'gate' : aim.includes('three pumps') ? 'pump' : aim.includes('keep') ? 'keep' : aim.includes('furnaces') ? 'furnace' : aim.includes('junctions') ? 'junction' : aim.includes('the reactor') && /destroy/i.test(aim) ? 'core' : aim.includes('submarine pen') ? 'pen' : aim.includes('the harvester') ? 'track' : aim.includes('Destroy Tallow') ? 'ship:tallow' : aim.includes('core') ? (b.arena.buildings.some((x) => x.tag === 'lock' && !x.dead && !x.open) ? 'lock' : 'core') : '-');
    const goals = service || (tag === 'keep' && marker && distance2d(marker, b.player.mech) > 40) ? [] : b.arena.buildings.filter((x) => x.team === 1 && !x.dead && x.tag === tag && (!dark || x.kind === 'feeder'));
    // People on foot are only shot at now and then; the pilot does not aim at them himself.
    if ((clock -= DT) <= 0) {
      clock = 1.2;
      const squad = b.infantry.of(1).find((s) => standing(s) > 0 && distance2d(s, b.player.mech) < 140);
      const p = squad?.soldiers.find((q) => q.down === null);
      if (p) b.infantry.hit(b, { ...p }, WEAPONS.rockets6, b.player);
      // It does not know what a locked door is, and shoots at one only when it stands before it.
      const lock = b.arena.buildings.find((x) => x.tag === 'lock' && !x.dead && !x.open && distance2d(x, b.player.mech) < 100);
      if (lock && tag === 'lock') b.damageBuilding(lock, 25);
    }
    ai.siege = goals.sort((p, q) => distance2d(p, b.player.mech) - distance2d(q, b.player.mech))[0] ?? null;
    const all = b.units;
    const { zone } = ai;
    // A gun without power on a roof is no danger, and from below it cannot be hit.
    if (zone) b.units = all.filter((u) => u.team === 0 || (!(u.chassis.id === 'turret' && u.ai?.sight === 0) && (!/^fort|^citadel/.test(u.tag ?? '') || /fort|plans|keep/i.test(aim)) && u.mech.x > zone.west && u.mech.x < zone.east && u.mech.z > zone.north && u.mech.z < zone.south));
    if (b.player.target && !b.units.includes(b.player.target)) b.player.target = null;
    const orders = think(b.player, b, DT);
    b.units = all;
    const fire = [false, false, false, false] as [boolean, boolean, boolean, boolean];
    // Like a player it pulls all its lasers together.
    const lasers = orders.fire.some((m) => m.spec.type === 'energy') ? b.player.mounts.filter((m) => m.spec.type === 'energy') : [];
    const volley = [...new Set([...orders.fire, ...lasers])];
    // Take the set in which more of them fire.
    const buttons = [0, 1].map((set) => volley.flatMap((m) => buttonOf(b.player.loadout!.sets[set]!, m.slot.id) ?? []));
    if (buttons[1 - b.set]!.length > buttons[b.set]!.length) b.switchSet();
    for (const g of buttons[b.set]!) fire[g - 1] = true;
    if (b.player.heat > b.player.heatCap * 0.7) fire.fill(false);
    // Its jumps land on cliffs from which it knows no way back.
    if (Object.keys(solve).length) orders.controls.jets = false;
    // The engineers weld its armor while it stands still.
    if (crew?.aboard && crew.plates > 0 && rest > 0 && !b.player.target && condition(b.player) < 0.85 && (rest -= DT)) Object.assign(orders.controls, { throttle: 0, turn: 0 });
    b.step({ ...NO_INPUT, controls: orders.controls, fire }, DT);
    b.takeEvents();
  }
}

/** Each mission has its own test file so that they run in parallel. */
export function testWinnable(id: MissionId, minimum = 2, limit = 1000, seeds = [1, 2, 3, 4, 5, 6], power: number = DIFFICULTIES[1].power, solve: Solve = {}, patience = 90_000): void {
  it(`${id} can be won by an automatic pilot`, () => {
    const rows = seeds.map((seed) => {
      const loadout = defaultLoadout(id === 'harbor' ? 'kondor' : 'sakal');
      // The automatic pilot needs weapons for longer distances than the default ones.
      if (id !== 'harbor') Object.assign(loadout.weapons, { ra1: null, rt1: null, lt1: 'guided10' });
      loadout.sets = defaultSets(loadout.weapons);
      const b = missionBattle(id, loadout, seed, power);
      autoplay(b, limit, undefined, solve);
      return {
        // Without any weapon left it cannot destroy anything; that is a defeat and not a pilot who lost his way.
        seed, phase: b.phase === 'fighting' && !b.player.mounts.some((m) => mountAlive(b.player, m)) ? 'disarmed' : b.phase, time: Math.round(b.time), armor: +condition(b.player).toFixed(2), kills: b.record.kills,
        wing: b.wingmen.length, off: b.record.shutdowns, taken: Math.round(b.record.damageTaken),
        stage: b.objectives.filter((o) => o.step).at(-1)?.text, at: `${Math.round(b.player.mech.x)},${Math.round(b.player.mech.y)},${Math.round(b.player.mech.z)}`, team: b.crew?.count,
        left: b.hostiles().map((u) => `${u.name}@${Math.round(u.mech.x)},${Math.round(u.mech.z)}`).join(' '),
      };
    });
    if (process.env.SHOW) console.table(rows);
    // With puzzles on the way it can also lose itself on a large map.
    if (!Object.keys(solve).length) expect(rows.filter((r) => r.phase === 'fighting')).toEqual([]);
    expect(rows.filter((r) => r.phase === 'won').length).toBeGreaterThanOrEqual(minimum);
  }, patience);
}
