import { describe, expect, it } from 'vitest';
import { route, sampleRoute, populationFor } from '../../src/sim/crowd';
describe('visual crowd', () => {
  const r = route([[0,0],[0,10],[10,10]]);
  it('uses distance rather than waypoint count', () => expect(sampleRoute(r,15)).toMatchObject({x:5,z:10}));
  it('returns smoothly along the same path', () => expect(sampleRoute(r,25)).toMatchObject({x:5,z:10}));
  it('wraps repeated walks', () => expect(sampleRoute(r,45)).toMatchObject({x:0,z:5}));
  it('handles an empty path', () => expect(sampleRoute(route([]),42)).toMatchObject({x:0,z:0}));
  it('caps visual headcount without changing the economy', () => {
    expect(populationFor(100,8,4)).toBe(8);
    expect(populationFor(0,8,4)).toBe(0);
    expect(populationFor(2,8,1)).toBe(2);
  });
});
