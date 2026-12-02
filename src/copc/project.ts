import { lngLatToWorld, unitsPerMeter } from '@math.gl/web-mercator';
import { Bounds, Key } from 'copc';
import type { Info as CopcInfo } from 'copc';
import proj4 from 'proj4';

import type { NodeGeometry } from '../lod/select.ts';
import type { NodeKey } from './hierarchy.ts';

export interface Crs {
  toLngLat: (x: number, y: number) => [number, number];
  metersPerUnit: number; // x and y
  metersPerZUnit: number;
}

const METERS_PER_DEGREE_AT_EQUATOR = 111_320;

export function createCrs(wkt: string): Crs {
  const converter = proj4(wkt, 'EPSG:4326');
  // proj4 sets to_meter from the WKT's UNIT, and keeps a compound CRS's VERT_CS (WKT1 only), but
  // its Projection type declares neither.
  const projection = new proj4.Proj(wkt) as {
    projName?: unknown;
    to_meter?: unknown;
    VERT_CS?: { UNIT?: { convert?: unknown } };
  };
  // Degrees aren't a length, and proj4's to_meter for them differs between WKT1 and WKT2. Spacing
  // only needs a rough figure, so take a degree as length at equator.
  const isLongLat = projection.projName === 'longlat';
  const metersPerUnit = isLongLat
    ? METERS_PER_DEGREE_AT_EQUATOR
    : typeof projection.to_meter === 'number'
      ? projection.to_meter
      : 1;

  const isWkt2 = /^\s*\w+CRS\[/i.test(wkt); // WKT1 uses CS, WKT2 uses MRS
  const verticalUnit = isWkt2 ? getWkt2VerticalUnit(wkt) : projection.VERT_CS?.UNIT?.convert;
  // Without a vertical CRS, heights are in the horizontal unit, or in metres for degrees.
  const metersPerZUnit =
    typeof verticalUnit === 'number' ? verticalUnit : isLongLat ? 1 : metersPerUnit;
  return {
    toLngLat: (x, y) => converter.forward<[number, number]>([x, y]),
    metersPerUnit,
    metersPerZUnit,
  };
}

/** The unit of a WKT2 vertical CRS, which proj4 drops: the first unit inside its `VERTCRS[`. */
function getWkt2VerticalUnit(wkt: string): number | undefined {
  const match = /\bVERT(?:ICAL)?CRS\[.*?\b(?:LENGTH)?UNIT\["[^"]*",\s*([\d.eE+-]+)/s.exec(wkt);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/** A node's positions in deck's `LNGLAT_OFFSETS` coordinate system. */
export interface ProjectedPositions {
  origin: [number, number, number]; // lng, lat, height
  offsets: Float32Array;
}

/**
 * Projects a node's positions (x, y, z per point, in file units) with proj4, one point at a time.
 * The origin is the centre of the points' bounding box, so the offsets stay small enough for
 * float32.
 */
export function projectPositions(crs: Crs, positions: Float64Array): ProjectedPositions {
  const offsets = new Float32Array(positions.length);
  if (positions.length === 0) return { origin: [0, 0, 0], offsets };

  // Callers only pass indices inside `positions`.
  const at = (i: number) => positions[i] as number;

  let [minX, minY, minZ] = [Infinity, Infinity, Infinity];
  let [maxX, maxY, maxZ] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    minX = Math.min(minX, at(i));
    minY = Math.min(minY, at(i + 1));
    minZ = Math.min(minZ, at(i + 2));
    maxX = Math.max(maxX, at(i));
    maxY = Math.max(maxY, at(i + 1));
    maxZ = Math.max(maxZ, at(i + 2));
  }

  const { toLngLat, metersPerZUnit } = crs;
  const [originLng, originLat] = toLngLat((minX + maxX) / 2, (minY + maxY) / 2);
  const originZ = ((minZ + maxZ) / 2) * metersPerZUnit;

  for (let i = 0; i < positions.length; i += 3) {
    const [lng, lat] = toLngLat(at(i), at(i + 1));
    offsets[i] = lng - originLng;
    offsets[i + 1] = lat - originLat;
    offsets[i + 2] = at(i + 2) * metersPerZUnit - originZ;
  }
  return { origin: [originLng, originLat, originZ], offsets };
}

/**
 * A node's box and point spacing in deck's common space, from its octree cell. Cells are cubes,
 * usually much taller than the data, so the box's heights are clamped to the file's
 * `elevationRange`, then raised by `elevationOffset` (both in metres). Heights and spacing are
 * scaled at the cell's latitude rather than the view's, so the result can be cached.
 */
export function projectNodeGeometry(
  crs: Crs,
  { cube, spacing }: Pick<CopcInfo, 'cube' | 'spacing'>,
  key: NodeKey,
  [minElevation, maxElevation]: [number, number],
  elevationOffset: number,
): NodeGeometry {
  const parsedKey = Key.parse(key);
  const [minX, minY, minZ, maxX, maxY, maxZ] = Bounds.stepTo(cube, parsedKey);
  const [, latitude] = crs.toLngLat((minX + maxX) / 2, (minY + maxY) / 2);
  const commonPerMeter = unitsPerMeter(latitude);
  const toCommonZ = (z: number) =>
    (Math.min(Math.max(z * crs.metersPerZUnit, minElevation), maxElevation) + elevationOffset) *
    commonPerMeter;

  const corners = [
    lngLatToWorld(crs.toLngLat(minX, minY)),
    lngLatToWorld(crs.toLngLat(maxX, minY)),
    lngLatToWorld(crs.toLngLat(minX, maxY)),
    lngLatToWorld(crs.toLngLat(maxX, maxY)),
  ];
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  return {
    box: [
      Math.min(...xs),
      Math.min(...ys),
      toCommonZ(minZ),
      Math.max(...xs),
      Math.max(...ys),
      toCommonZ(maxZ),
    ],
    spacing: (spacing / 2 ** parsedKey[0]) * crs.metersPerUnit * commonPerMeter,
  };
}
