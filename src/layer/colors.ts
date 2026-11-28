export type ColorBy = 'rgb' | 'intensity' | 'classification' | 'elevation';

/** The point fields a colour can come from. Elevation is `origin[2]` plus the z offset, in metres. */
export interface ColorSource {
  pointCount: number;
  origin: [number, number, number];
  offsets: Float32Array;
  rgb: Uint8ClampedArray | null;
  intensities: Uint16Array;
  classifications: Uint8Array;
}

type Rgb = readonly [number, number, number];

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

/**
 * Each point's RGB for `colorBy`. Elevation runs over `elevationRange` (metres), purple to yellow.
 * Intensity is grey, on a square-root curve, as most points sit low in the 16-bit range. `rgb`
 * falls back to elevation when the file has no colours.
 */
export function colorPoints(
  source: ColorSource,
  colorBy: ColorBy,
  [minElevation, maxElevation]: [number, number],
): Uint8ClampedArray {
  const { pointCount, origin, offsets, rgb, intensities, classifications } = source;
  if (colorBy === 'rgb' && rgb !== null) return rgb;

  const colors = new Uint8ClampedArray(pointCount * 3);
  for (let i = 0; i < pointCount; i++) {
    if (colorBy === 'intensity') {
      colors.fill(Math.sqrt((intensities[i] ?? 0) / 65535) * 255, i * 3, i * 3 + 3);
    } else if (colorBy === 'classification') {
      colors.set(CLASS_TO_COLOR[classifications[i] ?? 0] ?? OTHER_CLASS, i * 3);
    } else {
      const elevation = origin[2] + (offsets[i * 3 + 2] ?? 0);
      const t = (elevation - minElevation) / (maxElevation - minElevation || 1);
      const index = Math.round(Math.min(Math.max(t, 0), 1) * 255);
      colors.set(VIRIDIS.subarray(index * 3, index * 3 + 3), i * 3);
    }
  }
  return colors;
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
