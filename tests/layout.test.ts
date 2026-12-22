import { afterEach, expect, it, vi } from 'vitest';
import { InputManager } from '../src/input/InputManager';
import { Btn } from '../src/input/gamepad';
import { groupLabel, setRightBumper, tabButtons } from '../src/input/layout';

afterEach(() => {
  setRightBumper(false);
  vi.unstubAllGlobals();
});

function controller() {
  const down = new Set<number>();
  vi.stubGlobal('navigator', { getGamepads: () => [{ index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.has(i), value: 0 })) }] });
  const input = new InputManager({ addEventListener() {} } as unknown as Window);
  input.poll(0);
  return { down, input };
}

it('without the right bumper all four groups fire from other buttons', () => {
  const { down, input } = controller();
  [Btn.RT, Btn.LT, Btn.LB, Btn.B].forEach((b, group) => {
    down.clear();
    down.add(b);
    const { fire, flush } = input.poll(10).player;
    expect(fire.map(Number)).toEqual([0, 1, 2, 3].map((g) => Number(g === group)));
    expect(flush).toBe(false);
  });
  down.clear();
  down.add(Btn.RB);
  expect(input.poll(20).player.fire).toEqual([false, false, false, false]);
  expect(([1, 2, 3, 4] as const).map(groupLabel)).toEqual(['RT', 'LT', 'LB', 'B']);
});

it('D-pad left gives an order on a tap and coolant while held', () => {
  const { down, input } = controller();
  down.add(Btn.Left);
  expect(input.poll(100).player.flush).toBe(false);
  down.clear();
  const tap = input.poll(200);
  expect(tap.tapped.has(Btn.Left)).toBe(true);
  expect(tap.player.flush).toBe(false);
  down.add(Btn.Left);
  input.poll(300);
  expect(input.poll(800).player.flush).toBe(true);
  expect(input.poll(900).player.flush).toBe(true);
  down.clear();
  const end = input.poll(1000);
  expect(end.player.flush).toBe(false);
  expect(end.tapped.has(Btn.Left)).toBe(false);
});

it('the setting brings the right bumper back', () => {
  setRightBumper(true);
  const { down, input } = controller();
  down.add(Btn.RB);
  down.add(Btn.B);
  const { fire, flush } = input.poll(10).player;
  expect(fire).toEqual([false, false, true, false]);
  expect(flush).toBe(true);
});

it('tabs are switched by a matching pair of buttons', () => {
  expect(tabButtons()).toEqual([Btn.LT, Btn.RT]);
  setRightBumper(true);
  expect(tabButtons()).toEqual([Btn.LB, Btn.RB]);
});
