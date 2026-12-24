import { describe, expect, it } from 'vitest';
import { Battle, NO_INPUT } from '../src/sim/battle';
import { newSave, parseSave } from '../src/sim/campaign';
import { CHASSIS, CHASSIS_IDS } from '../src/sim/chassis';
import { defaultLoadout, problems } from '../src/sim/loadout';
import { MISSIONS, MISSION_IDS, createArena } from '../src/sim/missions';
import { SEATS, companions, deploy, going, loadoutOf, memberLoadout, newSquad, parseSquad, pressure, resize, seats, usual } from '../src/sim/squad';
import { WEAPONS } from '../src/sim/weapons';
import { distance2d } from '../src/sim/vec';
import { idle, missionBattle, run } from './helpers';

const alone = () => new Battle({ arena: createArena(MISSIONS.canyon), loadout: defaultLoadout('kondor'), start: MISSIONS.canyon.start, heading: 0, script: idle, enemyPower: 1, seed: 3 });

describe('Squad', () => {
  it('starts with one pilot going along, all with mechs that may fight', () => {
    const squad = newSquad();
    expect(squad).toHaveLength(SEATS);
    expect(squad.filter((m) => m.on)).toHaveLength(1);
    for (const id of CHASSIS_IDS) expect(problems(memberLoadout(id)), id).toEqual([]);
  });

  it('keeps size, mechs and equipment in the save', () => {
    const save = newSave();
    const [anvil, talon] = save.squad;
    talon!.on = true;
    anvil!.chassis = 'kolos';
    loadoutOf(anvil!).armor = 9;
    loadoutOf(anvil!).tools = ['shield', 'repair'];
    const again = parseSave(JSON.stringify(save));
    expect(again.squad).toEqual(save.squad);
    // What an older or damaged save does not have is the usual.
    const { squad: _, ...old } = JSON.parse(JSON.stringify(newSave()));
    expect(parseSave(JSON.stringify(old)).squad).toEqual(newSquad());
    expect(parseSquad([{ on: true, chassis: 'nothing' }, { on: true, chassis: 'rys', loadouts: { rys: { chassis: 'rys' } } }, 7])[1]!.chassis).toBe('rys');
    expect(problems(loadoutOf(parseSquad([null, { on: true, chassis: 'rys', loadouts: { rys: { chassis: 'rys' } } }])[1]!))).toEqual([]);
  });

  it('drops equipment that only the player can use', () => {
    const squad = newSquad();
    loadoutOf(squad[0]!).tools = ['strike', 'shield'];
    loadoutOf(squad[0]!).modules = ['radar', 'jammer'];
    const [anvil] = parseSquad(JSON.parse(JSON.stringify(squad)));
    expect(loadoutOf(anvil!)).toMatchObject({ tools: ['shield'], modules: ['jammer'] });
  });

  it('has the size that was chosen, within what a mission allows', () => {
    const squad = newSquad();
    for (const n of [0, 3, 1, 2]) {
      resize(squad, n);
      expect(going(squad, MISSIONS.canyon)).toHaveLength(n);
      expect(going(squad, MISSIONS.vault)).toHaveLength(0);
      expect(going(squad, MISSIONS.divided), 'Divided Front needs everybody').toHaveLength(3);
    }
    for (const id of MISSION_IDS) expect(seats(MISSIONS[id]).max, id).toBeLessThanOrEqual(SEATS);
  });

  it('makes the enemy stronger only by what goes beyond the usual companions', () => {
    const m = MISSIONS.canyon;
    const squad = newSquad();
    const at = (n: number) => (resize(squad, n), pressure(m, companions(going(squad, m))));
    expect([at(0), at(1)]).toEqual([1, 1]);
    expect(at(2)).toBeGreaterThan(1);
    expect(at(3)).toBeGreaterThan(at(2));
    for (const id of MISSION_IDS) expect(pressure(MISSIONS[id], usual(MISSIONS[id]))).toBe(1);
  });

  it('lands beside the player on every mission and nobody stands in a wall', () => {
    for (const id of MISSION_IDS) {
      const { max } = seats(MISSIONS[id]);
      if (!max) continue;
      const m = MISSIONS[id];
      const b = new Battle({ arena: createArena(m), loadout: defaultLoadout('kondor'), start: m.start, heading: m.heading, script: idle, enemyPower: 1, seed: 1 });
      const squad = newSquad();
      for (const x of squad) x.chassis = 'kolos';
      const units = deploy(b, m, companions(squad.slice(0, max)));
      const from = units.map((u) => ({ ...u.mech }));
      for (const u of units) {
        expect(distance2d(u.mech, b.player.mech), id).toBeLessThan(45);
        for (const o of units) if (o !== u) expect(distance2d(u.mech, o.mech), id).toBeGreaterThan(12);
      }
      // The player walks away and they follow.
      run(b, { ...NO_INPUT, controls: { ...NO_INPUT.controls, throttle: 1 } }, 14);
      units.forEach((u, i) => expect(distance2d(u.mech, from[i]!), `${id}: ${u.name} moves`).toBeGreaterThan(15));
    }
  }, 60_000);

  it('fights with the weapons it was given', () => {
    const b = alone();
    const l = memberLoadout('sakal');
    for (const h of CHASSIS.sakal.hardpoints) l.weapons[h.id] = h.type === 'energy' ? 'laserL' : null;
    l.armor = 5;
    const [u] = deploy(b, MISSIONS.canyon, [{ name: 'ANVIL', loadout: l }]);
    const enemy = b.addMech(1, defaultLoadout('kolos'), { x: b.player.mech.x, z: b.player.mech.z - 140 }, { skill: 0, name: 'Target' });
    enemy.ai!.hold = 999;
    const used = new Set(run(b, NO_INPUT, 20).flatMap((e) => (e.type === 'fire' && e.unit === u ? [e.weapon] : [])));
    expect([...used]).toEqual(['laserL']);
    expect(WEAPONS.laserL.range).toBeGreaterThan(140);
  });

  it('uses shield, repair kit and smoke without orders', () => {
    const b = alone();
    const [u] = deploy(b, MISSIONS.canyon, [{ name: 'TALON', loadout: { ...memberLoadout('kondor'), armor: 6, tools: ['shield', 'repair', 'smoke'] } }]);
    const enemy = b.addMech(1, defaultLoadout('kolos'), { x: b.player.mech.x, z: b.player.mech.z - 120 }, { skill: 0, name: 'Enemy' });
    enemy.ai!.hold = 999;
    const used = () => Object.entries(u!.devices).filter(([, d]) => d.charge < 1 || d.active > 0).map(([id]) => id).sort();
    run(b, NO_INPUT, 4);
    expect(used(), 'nothing while it is whole').toEqual([]);
    const wound = (share: number) => {
      for (const s of Object.values(u!.sections)) s.armor = s.maxArmor * share;
      run(b, NO_INPUT, 1);
    };
    wound(0.75);
    expect(used()).toEqual(['shield']);
    for (const s of Object.values(u!.sections)) s.core = s.maxCore * 0.4;
    wound(0);
    expect(used()).toEqual(['repair', 'shield', 'smoke']);
  });

  it('is needed as a whole on Divided Front', () => {
    const b = missionBattle('divided', defaultLoadout('kondor'), 1);
    expect(b.units.filter((u) => u.team === 0 && u !== b.player && u.chassis.kind === 'mech')).toHaveLength(3);
  });
});
