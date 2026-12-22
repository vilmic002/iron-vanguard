import { describe, expect, it } from 'vitest';
import { fullScreenHeight } from '../src/ui/viewport';

const phone = { innerWidth: 874, innerHeight: 340, screenWidth: 402, screenHeight: 874, iosStandalone: true };

describe('fullScreenHeight', () => {
  it('fills the strip iOS leaves out, in both orientations', () => {
    expect(fullScreenHeight(phone)).toBe(402);
    expect(fullScreenHeight({ ...phone, innerWidth: 402, innerHeight: 812 })).toBe(874);
  });
  it('keeps the height after iOS has enlarged the viewport to match it', () => {
    expect(fullScreenHeight({ ...phone, innerHeight: 402 })).toBe(402);
  });
  it('leaves Safari tabs and split windows alone', () => {
    expect(fullScreenHeight({ ...phone, iosStandalone: false })).toBeNull();
    expect(fullScreenHeight({ ...phone, innerWidth: 600 })).toBeNull();
  });
});
