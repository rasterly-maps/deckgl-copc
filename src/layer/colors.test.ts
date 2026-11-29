import { describe, expect, it } from 'vitest';

import type { LoadedNode } from '../copc/load.ts';
import { colorPoints, getPercentiles } from './colors.ts';

/** Points at elevations `z` (metres), around an origin 100 m up. */
function node(z: number[], fields: Partial<LoadedNode> = {}): LoadedNode {
  return {
    pointCount: z.length,
    origin: [0, 0, 100],
    offsets: new Float32Array(z.flatMap((elevation) => [0, 0, elevation - 100])),
    rgb: null,
    intensities: new Uint16Array(z.length),
    classifications: new Uint8Array(z.length),
    ...fields,
  };
}

const RANGE: [number, number] = [50, 150];

describe('colorPoints', () => {
  it('colors elevation from purple to yellow, clamped to the range', () => {
    const colors = colorPoints(node([50, 150, 0, 200]), { type: 'elevation' }, RANGE);
    expect([...colors]).toEqual([68, 1, 84, 253, 231, 37, 68, 1, 84, 253, 231, 37]);
  });

  it("uses the file's RGB", () => {
    const rgb = new Uint8ClampedArray([1, 2, 3]);
    expect(colorPoints(node([50], { rgb }), { type: 'rgb' }, null)).toBe(rgb);
  });

  it('colors intensity grey, on a square-root curve', () => {
    const intensities = new Uint16Array([0, 16384, 65535]);
    const colors = colorPoints(node([0, 0, 0], { intensities }), { type: 'intensity' }, null);
    expect([...colors]).toEqual([0, 0, 0, 128, 128, 128, 255, 255, 255]);
  });

  it('colors ASPRS classes, other classes light grey, and custom colors over both', () => {
    const classifications = new Uint8Array([2, 6, 64]);
    const points = node([0, 0, 0], { classifications });
    expect([...colorPoints(points, { type: 'classification' }, null)]).toEqual([
      166, 116, 64, 225, 85, 60, 210, 210, 210,
    ]);
    const colors = { 6: [1, 2, 3], 64: [4, 5, 6] } as Record<number, [number, number, number]>;
    expect([...colorPoints(points, { type: 'classification', colors }, null)]).toEqual([
      166, 116, 64, 1, 2, 3, 4, 5, 6,
    ]);
  });
});

describe('getPercentiles', () => {
  it('takes percentiles by nearest rank', () => {
    const sortedValues = Float64Array.from({ length: 101 }, (_, i) => i * 10);
    expect(getPercentiles(sortedValues, [1, 99])).toEqual([10, 990]);
  });
});
