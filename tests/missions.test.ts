import { describe, expect, it } from 'vitest';
import { defaultLoadout } from '../src/sim/loadout';
import { CAMPAIGN_IDS, MISSION_IDS, MISSIONS, THREATS, createArena, type MissionId } from '../src/sim/missions';
import { NO_INPUT, type PlayerInput } from '../src/sim/battle';
import { missionBattle, run } from './helpers';

const PLACES: Record<MissionId, { x: number; z: number }[]> = {
  canyon: [{ x: 90, z: -400 }, { x: -330, z: -120 }, { x: 420, z: -300 }, { x: 640, z: -60 }, { x: -60, z: 330 }],
  icefield: [{ x: 0, z: -600 }, { x: 470, z: -420 }, { x: -340, z: -300 }, { x: -560, z: -250 }],
  harbor: [{ x: -80, z: -330 }, { x: 655, z: 40 }, { x: 440, z: -52 }, { x: -380, z: -285 }, { x: -14, z: 396 }],
  timber: [{ x: -60, z: 330 }, { x: 60, z: -60 }, { x: -420, z: -180 }, { x: 430, z: -140 }, { x: 40, z: -580 }, { x: 40, z: -400 }],
  divided: [{ x: -410, z: -135 }, { x: 60, z: -80 }, { x: 420, z: -95 }, { x: -700, z: -330 }, { x: 45, z: -400 }, { x: 720, z: -300 }, { x: 40, z: -580 }],
  wildfire: [{ x: -60, z: 330 }, { x: 40, z: -580 }],
  vault: [{ x: 0, z: 400 }, { x: 0, z: 200 }, { x: 0, z: -60 }, { x: 0, z: -240 }, { x: 0, z: -468 }, { x: 132, z: -380 }, { x: -132, z: -650 }, { x: 132, z: -630 }],
  highwater: [{ x: 92, z: 430 }, { x: 90, z: 250 }, { x: 0, z: -40 }, { x: -165, z: -195 }, { x: -342, z: -180 }, { x: -330, z: -418 }, { x: -100, z: -420 }, { x: 100, z: -420 }, { x: 640, z: -110 }, { x: 415, z: -420 }],
  crucible: [{ x: -150, z: 345 }, { x: -15, z: 290 }, { x: -135, z: -45 }, { x: -262, z: -150 }, { x: 228, z: -132 }, { x: 0, z: -195 }, { x: 0, z: -315 }, { x: 0, z: -570 }, { x: 440, z: 300 }],
  undertow: [{ x: 0, z: 540 }, { x: 0, z: 90 }, { x: -190, z: 0 }, { x: -450, z: -235 }, { x: -320, z: -445 }, { x: -15, z: -330 }, { x: 0, z: -450 }, { x: 90, z: -585 }, { x: -140, z: -600 }, { x: 0, z: -712 }, { x: 460, z: -330 }, { x: 560, z: 560 }],
  dustline: [{ x: -455, z: 718 }, { x: -800, z: 280 }, { x: -290, z: 330 }, { x: 270, z: 420 }, { x: 760, z: 330 }, { x: 640, z: -170 }, { x: 1090, z: -330 }, { x: 0, z: -640 }, { x: 0, z: -738 }, { x: -960, z: -560 }],
  deadair: [{ x: 90, z: 610 }, { x: 262, z: 518 }, { x: -214, z: 335 }, { x: 372, z: 163 }, { x: -150, z: -45 }, { x: -560, z: 111 }, { x: -820, z: -329 }, { x: 770, z: -19 }, { x: 890, z: -629 }, { x: 170, z: -1459 }, { x: 26, z: -628 }, { x: -760, z: -1230 }],
  lastlight: [{ x: 60, z: 300 }, { x: 0, z: 90 }, { x: -250, z: 96 }, { x: 262, z: 74 }, { x: 10, z: -330 }, { x: -840, z: 40 }, { x: 840, z: 10 }, { x: 60, z: -800 }],
  candles: [{ x: 40, z: 560 }, { x: -520, z: 40 }, { x: 20, z: -522 }, { x: 600, z: -92 }, { x: -700, z: 151 }, { x: 220, z: -719 }, { x: 820, z: 1 }, { x: -900, z: 470 }],
  longhaul: [{ x: -330, z: 330 }, { x: 200, z: 0 }, { x: 236, z: -72 }, { x: -640, z: -400 }, { x: 400, z: 0 }, { x: 1090, z: 560 }],
  threshing: [{ x: -70, z: 300 }, { x: 60, z: 40 }, { x: -190, z: -210 }, { x: 90, z: -470 }],
  training: [{ x: 0, z: 190 }, { x: 0, z: 60 }],
  valley: [{ x: 0, z: -520 }, { x: -72, z: -590 }, { x: -590, z: -270 }, { x: 430, z: -230 }, { x: -860, z: 640 }, { x: 680, z: -140 }],
  proving: [{ x: 0, z: 10 }, { x: -150, z: 120 }, { x: 145, z: 95 }, { x: -330, z: 190 }, { x: 370, z: 90 }, { x: 0, z: -110 }, { x: 0, z: -480 }, { x: 0, z: 430 }],
  range: [{ x: 0, z: 300 }, { x: 0, z: -400 }],
  arena: [{ x: 300, z: 0 }, { x: -300, z: 0 }],
};

describe('missions', () => {
  it('the menu can show the threat of each mission', () => {
    for (const id of [...MISSION_IDS, ...CAMPAIGN_IDS]) expect(MISSIONS[id].threat).toBeLessThanOrEqual(THREATS);
  });

  it('training can be finished step by step', () => {
    const b = missionBattle('training', defaultLoadout('sakal'), 1);
    const say = (c: Partial<PlayerInput>, seconds: number, controls: Partial<PlayerInput['controls']> = {}) => run(b, { ...NO_INPUT, ...c, controls: { ...NO_INPUT.controls, ...controls } }, seconds);
    const lesson = () => b.objectives.find((o) => o.state === 'active')?.text ?? '';
    const reached: string[] = [];
    for (let i = 0; i < 900 && b.phase === 'fighting'; i++) {
      const l = lesson();
      if (l && reached.at(-1) !== l) reached.push(l);
      if (l.startsWith('Left stick')) say({}, 0.3, { throttle: 1 });
      else if (l.startsWith('Right stick')) say({}, 0.3, { torsoYaw: 1 });
      else if (l.startsWith('R3')) say({}, 0.3, { centerTorso: true });
      else if (l.startsWith('RB:')) b.switchSet(), say({}, 0.3);
      else if (l.startsWith('X:')) b.selectTarget(), say({}, 0.3);
      else if (l.includes('coolant')) say({ flush: true }, 0.3);
      else if (l.startsWith('A:')) say({}, 0.3, { jets: true });
      else if (l.startsWith('Y:')) (b.cameraMode = b.cameraMode === 'chase' ? 'cockpit' : 'chase'), say({}, 0.3);
      else if (l.startsWith('D-pad ↑')) b.contacts.mark(b.hostiles()[0]!), say({}, 0.3);
      else if (l.startsWith('D-pad ↓')) b.toggleSilent(), say({}, 0.3);
      else if (l.startsWith('Hold RB')) (b.tool = 'strike'), say({}, 0.3);
      else if (l.startsWith('D-pad →')) b.flare(), say({}, 0.3);
      else if (l.startsWith('D-pad ←')) b.lance.give(b, b.wingmen, 'move', { at: b.player.mech }), say({}, 0.3);
      else {
        if (l.includes('destroy') || l.startsWith('Destroy')) { const u = b.hostiles()[0]; if (u) u.deadFor = 0; b.record.kills++; }
        say({}, 0.3);
      }
    }
    expect(b.phase, reached.join(' | ')).toBe('won');
    expect(reached.length).toBe(15);
  });

  it.each([...MISSION_IDS, ...CAMPAIGN_IDS, 'training', 'proving'] as const)('%s: every important place can be reached', (id) => {
    const m = MISSIONS[id];
    const arena = createArena(m);
    for (const b of arena.buildings) if (b.kind === 'gate' || b.tag === 'lock' || (m.pools && b.kind === 'door')) b.dead = true;
    // Rivers can be drained, lava sinks, and cables bring down derricks.
    for (const p of arena.pools) p.level = p.goal = p.dive ? p.level : -99;
    for (const b of arena.buildings) if (b.kind === 'derrick') Object.assign(b, { d: b.h, h: 13, x: b.x - Math.sin(b.falls ?? 0) * b.h / 2, z: b.z - Math.cos(b.falls ?? 0) * b.h / 2, yaw: b.falls ?? 0, cos: Math.cos(b.falls ?? 0), sin: Math.sin(b.falls ?? 0), y: b.y - 12.6, bridge: true }), arena.sort(b);
    for (const p of PLACES[id]) expect(arena.pathLength('t', p, m.start, 0), JSON.stringify(p)).not.toBeNull();
    expect(arena.obstacle(m.start.x, m.start.z, arena.terrain.height(m.start.x, m.start.z), 6)).toBeNull();
  });

  it('icefield is lost when nobody defends', () => {
    const b = missionBattle('icefield', defaultLoadout('rys'), 3);
    b.units = b.units.filter((u) => u.team === 1 || u.player);
    b.infantry.squads = b.infantry.of(1);
    run(b, NO_INPUT, 420);
    expect(b.phase).toBe('lost');
  });

  it('arena sends growing waves', () => {
    const b = missionBattle('arena', defaultLoadout('sakal'), 1);
    run(b, NO_INPUT, 6);
    expect(b.hostiles().length).toBeGreaterThan(0);
    const first = b.hostiles().length;
    for (let wave = 0; wave < 4; wave++) {
      for (const u of b.hostiles()) u.deadFor = 0;
      run(b, NO_INPUT, 8.2);
    }
    expect(b.hostiles().length).toBeGreaterThan(first);
  });
});
