import { describe, expect, it } from 'vitest';

import { colorPoints } from './colors.ts';
import type { ColorSource } from './colors.ts';

/** Points at elevations `z` (metres), around an origin 100 m up. */
function source(z: number[], fields: Partial<ColorSource> = {}): ColorSource {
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

const ELEVATION_RANGE: [number, number] = [50, 150];

describe('colorPoints', () => {
  it('colours elevation from purple to yellow, clamped to the range', () => {
    const colors = colorPoints(source([50, 150, 0, 200]), 'elevation', ELEVATION_RANGE);
    expect([...colors]).toEqual([68, 1, 84, 253, 231, 37, 68, 1, 84, 253, 231, 37]);
  });

  it("uses the file's RGB, or elevation without it", () => {
    const rgb = new Uint8ClampedArray([1, 2, 3]);
    expect(colorPoints(source([50], { rgb }), 'rgb', ELEVATION_RANGE)).toBe(rgb);
    expect([...colorPoints(source([50]), 'rgb', ELEVATION_RANGE)]).toEqual([68, 1, 84]);
  });

  it('colours intensity grey, on a square-root curve', () => {
    const intensities = new Uint16Array([0, 16384, 65535]);
    const colors = colorPoints(source([0, 0, 0], { intensities }), 'intensity', ELEVATION_RANGE);
    expect([...colors]).toEqual([0, 0, 0, 128, 128, 128, 255, 255, 255]);
  });

  it('colours ASPRS classes, and other classes light grey', () => {
    const classifications = new Uint8Array([2, 6, 64]);
    const colors = colorPoints(
      source([0, 0, 0], { classifications }),
      'classification',
      ELEVATION_RANGE,
    );
    expect([...colors]).toEqual([166, 116, 64, 225, 85, 60, 210, 210, 210]);
  });
});
