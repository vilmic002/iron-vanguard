import { describe, expect, it } from 'vitest';
import { applyDeadzone, isDown } from '../src/input/gamepad';
import { MECH, NO_CONTROLS, createMech, stepMech, type MechControls } from '../src/sim/mech';
import { Terrain } from '../src/sim/terrain';
import { FrameStats } from '../src/ui/FrameStats';

const terrain = new Terrain();
function run(controls: Partial<MechControls>, seconds: number, mech = createMech(terrain)) {
  for (let i = 0; i < seconds * 60; i++) stepMech(mech, { ...NO_CONTROLS, ...controls }, terrain, 1 / 60);
  return mech;
}

describe('gamepad', () => {
  it('ignores stick drift and reaches full output', () => {
    expect(applyDeadzone(0.1, -0.08)).toEqual([0, 0]);
    expect(applyDeadzone(0, -1)[1]).toBe(-1);
    expect(applyDeadzone(NaN, 0)).toEqual([0, 0]);
  });
  it('keeps diagonal output inside the unit circle', () => {
    expect(Math.hypot(...applyDeadzone(1, 1))).toBeCloseTo(1);
  });
  it('treats a half-pulled trigger as pressed and a missing button as released', () => {
    const pad = { axes: [], buttons: [{ pressed: false, value: 0.5 }] };
    expect(isDown(pad, 0)).toBe(true);
    expect(isDown(pad, 9)).toBe(false);
  });
});

describe('mech', () => {
  it('accelerates with inertia, forward along -Z', () => {
    expect(run({ throttle: 1 }, 0.5).speed).toBeLessThan(MECH.maxSpeed / 2);
    const m = run({ throttle: 1 }, 2.5);
    expect(m.speed).toBeCloseTo(MECH.maxSpeed);
    expect(m.z).toBeLessThan(-15);
  });
  it('turns right to +X', () => {
    const m = run({ turn: 1 }, 1);
    expect(run({ throttle: 1 }, 1, m).x).toBeGreaterThan(1);
  });
  it('twists the torso independently of the legs, up to its limit', () => {
    const m = run({ torsoYaw: 1 }, 5);
    expect(m.heading).toBe(0);
    expect(m.torsoYaw).toBeCloseTo(-MECH.torsoYawLimit);
    expect(run({ centerTorso: true }, 3, m).torsoYaw).toBe(0);
  });
  it('never leaves the map, whichever way it walks', () => {
    for (let a = 0; a < 8; a++) {
      const m = run({ throttle: 1 }, 60, createMech(terrain, 0, 0, (a * Math.PI) / 4));
      expect(Math.max(Math.abs(m.x), Math.abs(m.z))).toBeLessThan(terrain.size / 2);
      expect(m.y).toBeCloseTo(terrain.height(m.x, m.z), 5);
    }
  });
});

describe('frame stats', () => {
  it('reports the average and exposes stutter', () => {
    const s = new FrameStats();
    for (let i = 0; i < 99; i++) s.add(10);
    s.add(100);
    expect(s.summary().fps).toBeCloseTo(100_000 / 1090);
    expect(s.summary().low).toBeCloseTo(10);
  });
});
