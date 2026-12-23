import { describe, expect, it } from 'vitest';
import { Btn } from '../src/input/gamepad';
import { defaultLoadout } from '../src/sim/loadout';
import { intent, openCommand, pressCommand } from '../src/ui/command';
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
});
