import { expect, it } from 'vitest';
import { createAi, think } from '../src/sim/ai';
import { Battle, NO_INPUT, type BattleEvent, type MissionScript, type PlayerInput } from '../src/sim/battle';
import { DIFFICULTIES } from '../src/sim/campaign';
import { defaultLoadout, type Loadout } from '../src/sim/loadout';
import { MISSIONS, createArena, wingmanLoadout, type MissionId } from '../src/sim/missions';
import { condition } from '../src/sim/unit';
import { distance2d } from '../src/sim/vec';

export const DT = 1 / 60;
export const idle: MissionScript = { start() {}, update() {} };

export function missionBattle(id: MissionId, loadout: Loadout, seed: number, power: number = DIFFICULTIES[1].power): Battle {
  const m = MISSIONS[id];
  const b = new Battle({ arena: createArena(m), loadout, start: m.start, heading: m.heading, script: m.script(), enemyPower: power, seed });
  const w = wingmanLoadout(m);
  if (w) {
    const u = b.addMech(0, w, { x: m.start.x + 25, z: m.start.z + 15 }, { skill: 0.5, name: 'Vlk' });
    u.ai!.leader = b.player;
  }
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

/** Play a mission with a simple automatic pilot that fights, then follows the objectives. */
export function autoplay(b: Battle, limit: number): void {
  const ai = createAi(() => 0.5, 0.75, 380);
  b.player.ai = ai;
  while (b.phase === 'fighting' && b.time < limit) {
    const marker = b.objectives.find((o) => o.state === 'active' && !o.bonus && o.marker)?.marker ?? null;
    ai.post = marker ?? null;
    const goals = b.arena.buildings.filter((x) => x.team === 1 && !x.dead && x.tag === 'raid');
    ai.siege = goals.sort((p, q) => distance2d(p, b.player.mech) - distance2d(q, b.player.mech))[0] ?? null;
    const orders = think(b.player, b, DT);
    const fire = [false, false, false, false] as [boolean, boolean, boolean, boolean];
    for (const m of orders.fire) fire[m.group - 1] = true;
    if (b.player.heat > b.player.heatCap * 0.7) fire.fill(false);
    b.step({ ...NO_INPUT, controls: orders.controls, fire }, DT);
    b.takeEvents();
  }
}

/** Each mission has its own test file so that they run in parallel. */
export function testWinnable(id: MissionId, minimum = 2): void {
  it(`${id} can be won by an automatic pilot`, () => {
    const rows = [1, 2, 3, 4, 5, 6].map((seed) => {
      const loadout = defaultLoadout(id === 'harbor' ? 'kondor' : 'sakal');
      // The automatic pilot needs weapons for longer distances than the default ones.
      if (id !== 'harbor') Object.assign(loadout.weapons, { ra1: null, rt1: null, lt1: 'guided10' });
      if (id !== 'harbor') loadout.groups.lt1 = 4;
      const b = missionBattle(id, loadout, seed);
      autoplay(b, 1000);
      return {
        seed, phase: b.phase, time: Math.round(b.time), armor: +condition(b.player).toFixed(2), kills: b.record.kills,
        wing: b.wingmen.length, off: b.record.shutdowns, taken: Math.round(b.record.damageTaken),
        left: b.hostiles().map((u) => `${u.name}@${Math.round(u.mech.x)},${Math.round(u.mech.z)}`).join(' '),
      };
    });
    if (process.env.SHOW) console.table(rows);
    expect(rows.filter((r) => r.phase === 'fighting')).toEqual([]);
    expect(rows.filter((r) => r.phase === 'won').length).toBeGreaterThanOrEqual(minimum);
  }, 60_000);
}
