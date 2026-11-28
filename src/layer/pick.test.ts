import { describe, expect, it } from 'vitest';

import type { LoadedNode } from '../copc/load.ts';
import { pickPoint } from './pick.ts';

const node: LoadedNode = {
  pointCount: 2,
  origin: [-123, 44, 100],
  offsets: new Float32Array([0, 0, 0, 0.5, -0.25, 10]),
  rgb: new Uint8ClampedArray([1, 2, 3, 4, 5, 6]),
  intensities: new Uint16Array([100, 200]),
  classifications: new Uint8Array([2, 6]),
};

describe('pickPoint', () => {
  it("returns the point's position and fields", () => {
    expect(pickPoint('1-0-0-0', node, 1)).toEqual({
      key: '1-0-0-0',
      position: [-122.5, 43.75, 110],
      intensity: 200,
      classification: 6,
      rgb: [4, 5, 6],
    });
  });

  it('has no RGB when the file has none', () => {
    expect(pickPoint('1-0-0-0', { ...node, rgb: null }, 0).rgb).toBeNull();
  });
});
