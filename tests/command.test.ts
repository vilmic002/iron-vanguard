import { describe, expect, it } from 'vitest';
import { Btn } from '../src/input/gamepad';
import { defaultLoadout } from '../src/sim/loadout';
import { NO_INPUT, type PlayerInput } from '../src/sim/battle';
import { glide, intent, openCommand, pressCommand } from '../src/ui/command';
import { missionBattle } from './helpers';

const none = new Set<number>();
const only = (...b: number[]) => new Set(b);

function opened() {
  const b = missionBattle('divided', defaultLoadout('sakal'), 1);
  const v = openCommand(b)!;
  Object.assign(v, { x: -120, z: 600 });
  return { b, v, lance: b.lance.roster(b) };
}

describe('view from above', () => {
  it('sends only whom it has chosen, and queues with the left trigger', () => {
    const { b, v, lance } = opened();
    pressCommand(v, b, only(Btn.RB), none);
    expect(pressCommand(v, b, only(Btn.A), none)).toBe('ok');
    v.z = 520;
    expect(pressCommand(v, b, only(Btn.A), only(Btn.LT))).toBe('ok');
    expect(lance.map((u) => b.lance.steps(u).length)).toEqual([2, 0, 0]);
  });

  it('takes the direction from the line that is drawn, and forgets it with B', () => {
    const { b, v, lance } = opened();
    pressCommand(v, b, only(Btn.RT), only(Btn.RT));
    v.x += 60;
    expect(intent(b, v).face).toBeCloseTo(-Math.PI / 2);
    expect(pressCommand(v, b, only(Btn.B), only(Btn.RT))).toBe('no');
    expect(pressCommand(v, b, none, none)).toBeNull();
    expect(lance.every((u) => !b.lance.steps(u).length)).toBe(true);
    pressCommand(v, b, only(Btn.RT), only(Btn.RT));
    v.z -= 60;
    expect(pressCommand(v, b, none, none)).toBe('ok');
    expect(b.lance.steps(lance[0]!)[0]!.face).toBeCloseTo(0);
  });

  it('closes with B and has nothing to show without a lance', () => {
    const { b, v } = opened();
    expect(pressCommand(v, b, only(Btn.B), none)).toBe('close');
    b.units = b.units.filter((u) => u.player || u.team === 1);
    expect(openCommand(b)).toBeNull();
  });

  const stick = (controls: Partial<PlayerInput['controls']>): PlayerInput => ({ ...NO_INPUT, controls: { ...NO_INPUT.controls, ...controls } });

  it('moves with the left stick towards where it points on the screen, whichever way it looks', () => {
    // North, west, south and east are up; there up and right on the screen are these ways.
    for (const [view, up, right] of [[0, [0, -1], [1, 0]], [Math.PI / 2, [-1, 0], [0, -1]], [Math.PI, [0, 1], [-1, 0]], [-Math.PI / 2, [1, 0], [0, 1]]] as const) {
      const f = { x: 0, z: 0, view, near: 0.5, open: 1 };
      glide(f, stick({ throttle: 1 }), 1, 100, false);
      expect(f.x).toBeCloseTo(up[0] * 100);
      expect(f.z).toBeCloseTo(up[1] * 100);
      Object.assign(f, { x: 0, z: 0 });
      glide(f, stick({ turn: 1 }), 1, 100, false);
      expect(f.x).toBeCloseTo(right[0] * 100);
      expect(f.z).toBeCloseTo(right[1] * 100);
      expect([f.view, f.near]).toEqual([view, 0.5]);
    }
  });

  it('turns or comes closer with the right stick, never both, and stays over its place', () => {
    const f = { x: 5, z: 7, view: 0, near: 0.5, open: 1 };
    glide(f, stick({ torsoYaw: 1, torsoPitch: 0.4 }), 0.1, 100, false);
    expect(f.view).toBeLessThan(0);
    expect(f.near).toBe(0.5);
    const { view } = f;
    glide(f, stick({ torsoYaw: 0.4, torsoPitch: 1 }), 0.1, 100, false);
    expect(f.near).toBeGreaterThan(0.5);
    expect(f).toMatchObject({ x: 5, z: 7, view });
  });
});
