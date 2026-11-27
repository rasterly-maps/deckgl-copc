import { describe, expect, test } from 'vitest';

import { createCrs, projectPositions } from './project.ts';

const AUTZEN_WKT =
  'COMPD_CS["NAD83 / Oregon GIC Lambert (ft) + NAVD88 height (ftUS)",PROJCS["NAD83 / Oregon GIC Lambert (ft)",GEOGCS["NAD83",DATUM["North_American_Datum_1983",SPHEROID["GRS 1980",6378137,298.257222101,AUTHORITY["EPSG","7019"]],AUTHORITY["EPSG","6269"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4269"]],PROJECTION["Lambert_Conformal_Conic_2SP"],PARAMETER["latitude_of_origin",41.75],PARAMETER["central_meridian",-120.5],PARAMETER["standard_parallel_1",43],PARAMETER["standard_parallel_2",45.5],PARAMETER["false_easting",1312335.958],PARAMETER["false_northing",0],UNIT["foot",0.3048,AUTHORITY["EPSG","9002"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],AUTHORITY["EPSG","2992"]],VERT_CS["NAVD88 height (ftUS)",VERT_DATUM["North American Vertical Datum 1988",2005,AUTHORITY["EPSG","5103"]],UNIT["US survey foot",0.304800609601219,AUTHORITY["EPSG","9003"]],AXIS["Gravity-related height",UP],AUTHORITY["EPSG","6360"]]]';
const SOFI_WKT =
  'COMPD_CS["WGS 84 / UTM zone 11N",PROJCS["WGS 84 / UTM zone 11N",GEOGCS["WGS 84 / UTM zone 11N",DATUM["WGS84",SPHEROID["WGS84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["Degree",0.0174532925199433,AUTHORITY["EPSG","9102"]],AUTHORITY["EPSG","32611"]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",-117],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",500000],PARAMETER["false_northing",0],UNIT["Meter",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],AUTHORITY["EPSG","32611"]],VERT_CS["Ellipsoidal Heights",VERT_DATUM["Ellipsoidal Heights",2002,AUTHORITY["EPSG","0"]],UNIT["Meter",1,AUTHORITY["EPSG","9001"]],AXIS["ellipsoidal height",UP]]]';

describe('createCrs', () => {
  test('Autzen: Lambert conformal conic in feet', () => {
    const crs = createCrs(AUTZEN_WKT);
    const [lng, lat] = crs.toLngLat(1312335.958, 0);

    expect(lng).toBeCloseTo(-120.5, 9);
    expect(lat).toBeCloseTo(41.75, 9);
    expect(crs.metersPerUnit).toBe(0.3048);
  });

  test('SoFi: UTM zone 11N in metres', () => {
    const crs = createCrs(SOFI_WKT);
    const [lng, lat] = crs.toLngLat(500000, 0);

    expect(lng).toBeCloseTo(-117, 9);
    expect(lat).toBeCloseTo(0, 9);
    expect(crs.metersPerUnit).toBe(1);
  });
});

describe('projectPositions', () => {
  const crs = createCrs(AUTZEN_WKT);
  // 3 points around Autzen stadium, in feet
  const positions = new Float64Array([
    635577.79, 848882.15, 406.14, 639003.73, 853537.66, 615.26, 637290.75, 851209.9, 510.7,
  ]);

  test('origin plus offsets gives back each point', () => {
    const { origin, offsets } = projectPositions(crs, positions);

    expect(offsets).toBeInstanceOf(Float32Array);
    for (let i = 0; i < 3; i++) {
      const [x, y, z] = positions.subarray(i * 3, i * 3 + 3);
      const [lng, lat] = crs.toLngLat(x ?? NaN, y ?? NaN);
      const [dLng, dLat, dZ] = offsets.subarray(i * 3, i * 3 + 3);

      expect(origin[0] + (dLng ?? NaN)).toBeCloseTo(lng, 8);
      expect(origin[1] + (dLat ?? NaN)).toBeCloseTo(lat, 8);
      expect(origin[2] + (dZ ?? NaN)).toBeCloseTo((z ?? NaN) * 0.3048, 3);
    }
  });

  test('origin is the centre of the bounding box', () => {
    const { origin } = projectPositions(crs, positions);
    const [lng, lat] = crs.toLngLat((635577.79 + 639003.73) / 2, (848882.15 + 853537.66) / 2);

    expect(origin).toEqual([lng, lat, ((406.14 + 615.26) / 2) * 0.3048]);
  });

  test('no points', () => {
    const { origin, offsets } = projectPositions(crs, new Float64Array(0));

    expect(origin).toEqual([0, 0, 0]);
    expect(offsets.length).toBe(0);
  });
});
