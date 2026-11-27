import proj4 from 'proj4';

export interface Crs {
  toLngLat: (x: number, y: number) => [number, number];
  metersPerUnit: number;
}

export function createCrs(wkt: string): Crs {
  const converter = proj4(wkt, 'EPSG:4326');
  // proj4 sets to_meter from the WKT's UNIT, but its Projection type doesn't declare it.
  const projection = new proj4.Proj(wkt);
  const metersPerUnit = 'to_meter' in projection ? projection.to_meter : undefined;
  return {
    toLngLat: (x, y) => converter.forward<[number, number]>([x, y]),
    metersPerUnit: typeof metersPerUnit === 'number' ? metersPerUnit : 1,
  };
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

  const { toLngLat, metersPerUnit } = crs;
  const [originLng, originLat] = toLngLat((minX + maxX) / 2, (minY + maxY) / 2);
  const originZ = ((minZ + maxZ) / 2) * metersPerUnit;

  for (let i = 0; i < positions.length; i += 3) {
    const [lng, lat] = toLngLat(at(i), at(i + 1));
    offsets[i] = lng - originLng;
    offsets[i + 1] = lat - originLat;
    offsets[i + 2] = at(i + 2) * metersPerUnit - originZ;
  }
  return { origin: [originLng, originLat, originZ], offsets };
}
