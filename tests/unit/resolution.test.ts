import { describe, expect, it } from 'vitest';
import { nextResolutionScale } from '../../src/core/resolution';
describe('adaptive hardware scaling', () => {
  it('reduces rendered pixels at low FPS', () => expect(nextResolutionScale(1.25, 1.25, 20, 30)).toBeCloseTo(1.4));
  it('recovers quality at sustained high FPS', () => expect(nextResolutionScale(1.6, 1.25, 60, 30)).toBeCloseTo(1.5));
  it('holds within hysteresis band', () => expect(nextResolutionScale(1.5, 1.25, 32, 30)).toBe(1.5));
  it('clamps to the preset bounds', () => {
    expect(nextResolutionScale(2.24, 1.25, 10, 30)).toBe(2.25);
    expect(nextResolutionScale(1.26, 1.25, 70, 30)).toBe(1.25);
  });
  it('ignores invalid measurements', () => expect(nextResolutionScale(1.5, 1.25, NaN, 30)).toBe(1.5));
});
