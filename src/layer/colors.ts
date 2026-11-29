import type { LoadedNode } from '../copc/load.ts';

export type Rgb = [number, number, number];

export type ColorBy =
  | { type: 'rgb' }
  | { type: 'elevation'; percentiles?: [low: number, high: number] }
  | { type: 'intensity' }
  | { type: 'classification'; colors?: Record<number, Rgb> };

const VIRIDIS_STOPS: readonly Rgb[] = [
  [68, 1, 84],
  [71, 44, 122],
  [59, 81, 139],
  [44, 113, 142],
  [33, 144, 141],
  [39, 173, 129],
  [92, 200, 99],
  [170, 220, 50],
  [253, 231, 37],
];

/** ASPRS standard classes (LAS 1.4 R15, table 17). Anything else is light grey. */
const CLASS_TO_COLOR: Readonly<Record<number, Rgb>> = {
  0: [150, 150, 150], // created, never classified
  1: [190, 190, 190], // unclassified
  2: [166, 116, 64], // ground
  3: [150, 210, 100], // low vegetation
  4: [80, 175, 70], // medium vegetation
  5: [30, 120, 50], // high vegetation
  6: [225, 85, 60], // building
  7: [255, 0, 255], // low point (noise)
  9: [50, 120, 230], // water
  10: [130, 90, 170], // rail
  11: [95, 95, 95], // road surface
  13: [235, 235, 120], // wire guard
  14: [250, 205, 50], // wire conductor
  15: [205, 160, 50], // transmission tower
  16: [220, 190, 80], // wire connector
  17: [150, 120, 210], // bridge deck
  18: [255, 0, 128], // high noise
};
const OTHER_CLASS: Rgb = [210, 210, 210];

const VIRIDIS = viridisTable();

export function getElevations(node: LoadedNode): Float64Array {
  const { pointCount, origin, offsets } = node;
  return Float64Array.from({ length: pointCount }, (_, i) => origin[2] + (offsets[i * 3 + 2] ?? 0));
}

export function getPercentiles(
  sortedValues: Float64Array,
  [low, high]: [number, number],
): [number, number] {
  const last = sortedValues.length - 1;
  const at = (percent: number) =>
    sortedValues[Math.round((Math.min(Math.max(percent, 0), 100) / 100) * last)] ?? 0;
  return [at(low), at(high)];
}

/**
 * Each point's RGB for `colorBy`. Elevation runs over `elevationRange` (metres), clamped. Intensity
 * is grey, on a square-root curve, as most points sit low in the 16-bit range.
 */
export function colorPoints(
  node: LoadedNode,
  colorBy: ColorBy,
  elevationRange: [number, number] | null,
): Uint8ClampedArray {
  const { pointCount, rgb, intensities, classifications } = node;
  switch (colorBy.type) {
    case 'rgb': {
      if (rgb === null) {
        throw new Error('no RGB: the layer colors such files by elevation');
      }
      return rgb;
    }
    case 'elevation': {
      if (elevationRange === null) {
        throw new Error('no elevation range to color over');
      }
      const [min, max] = elevationRange;
      const colors = new Uint8ClampedArray(pointCount * 3);
      const elevations = getElevations(node);
      for (let i = 0; i < pointCount; i++) {
        const t = ((elevations[i] ?? 0) - min) / (max - min || 1);
        const index = Math.round(Math.min(Math.max(t, 0), 1) * 255);
        colors.set(VIRIDIS.subarray(index * 3, index * 3 + 3), i * 3);
      }
      return colors;
    }
    case 'intensity': {
      const colors = new Uint8ClampedArray(pointCount * 3);
      for (let i = 0; i < pointCount; i++) {
        colors.fill(Math.sqrt((intensities[i] ?? 0) / 65535) * 255, i * 3, i * 3 + 3);
      }
      return colors;
    }
    case 'classification': {
      const colors = new Uint8ClampedArray(pointCount * 3);
      const classToColor = { ...CLASS_TO_COLOR, ...colorBy.colors };
      for (let i = 0; i < pointCount; i++) {
        colors.set(classToColor[classifications[i] ?? 0] ?? OTHER_CLASS, i * 3);
      }
      return colors;
    }
  }
}

/** Viridis interpolated to 256 RGB entries. */
function viridisTable(): Uint8ClampedArray {
  const table = new Uint8ClampedArray(256 * 3);
  const segments = VIRIDIS_STOPS.length - 1;
  for (let i = 0; i < 256; i++) {
    const t = (i / 255) * segments;
    const k = Math.min(Math.floor(t), segments - 1);
    const [from, to] = [VIRIDIS_STOPS[k] ?? OTHER_CLASS, VIRIDIS_STOPS[k + 1] ?? OTHER_CLASS];
    table.set(
      from.map((value, c) => value + ((to[c] ?? value) - value) * (t - k)),
      i * 3,
    );
  }
  return table;
}
