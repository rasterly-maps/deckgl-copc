import { WebMercatorViewport } from '@deck.gl/core';
import { Key } from 'copc';
import type { Bounds } from 'copc';
import { describe, expect, test } from 'vitest';

import { createCrs, projectNodeGeometry, projectPositions } from './project.ts';

const AUTZEN_WKT =
  'COMPD_CS["NAD83 / Oregon GIC Lambert (ft) + NAVD88 height (ftUS)",PROJCS["NAD83 / Oregon GIC Lambert (ft)",GEOGCS["NAD83",DATUM["North_American_Datum_1983",SPHEROID["GRS 1980",6378137,298.257222101,AUTHORITY["EPSG","7019"]],AUTHORITY["EPSG","6269"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4269"]],PROJECTION["Lambert_Conformal_Conic_2SP"],PARAMETER["latitude_of_origin",41.75],PARAMETER["central_meridian",-120.5],PARAMETER["standard_parallel_1",43],PARAMETER["standard_parallel_2",45.5],PARAMETER["false_easting",1312335.958],PARAMETER["false_northing",0],UNIT["foot",0.3048,AUTHORITY["EPSG","9002"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],AUTHORITY["EPSG","2992"]],VERT_CS["NAVD88 height (ftUS)",VERT_DATUM["North American Vertical Datum 1988",2005,AUTHORITY["EPSG","5103"]],UNIT["US survey foot",0.304800609601219,AUTHORITY["EPSG","9003"]],AXIS["Gravity-related height",UP],AUTHORITY["EPSG","6360"]]]';
const SOFI_WKT =
  'COMPD_CS["WGS 84 / UTM zone 11N",PROJCS["WGS 84 / UTM zone 11N",GEOGCS["WGS 84 / UTM zone 11N",DATUM["WGS84",SPHEROID["WGS84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["Degree",0.0174532925199433,AUTHORITY["EPSG","9102"]],AUTHORITY["EPSG","32611"]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",-117],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",500000],PARAMETER["false_northing",0],UNIT["Meter",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],AUTHORITY["EPSG","32611"]],VERT_CS["Ellipsoidal Heights",VERT_DATUM["Ellipsoidal Heights",2002,AUTHORITY["EPSG","0"]],UNIT["Meter",1,AUTHORITY["EPSG","9001"]],AXIS["ellipsoidal height",UP]]]';

// UTM zone 11N in metres, with heights in US survey feet.
const UTM_FT_US_WKT2 =
  'COMPOUNDCRS["NAD83(2011) / UTM zone 11N + NAVD88 height (ftUS)",PROJCRS["NAD83(2011) / UTM zone 11N",BASEGEOGCRS["NAD83(2011)",DATUM["NAD83 (National Spatial Reference System 2011)",ELLIPSOID["GRS 1980",6378137,298.257222101,LENGTHUNIT["metre",1]]],PRIMEM["Greenwich",0,ANGLEUNIT["degree",0.0174532925199433]]],CONVERSION["UTM zone 11N",METHOD["Transverse Mercator",ID["EPSG",9807]],PARAMETER["Latitude of natural origin",0,ANGLEUNIT["degree",0.0174532925199433]],PARAMETER["Longitude of natural origin",-117,ANGLEUNIT["degree",0.0174532925199433]],PARAMETER["Scale factor at natural origin",0.9996,SCALEUNIT["unity",1]],PARAMETER["False easting",500000,LENGTHUNIT["metre",1]],PARAMETER["False northing",0,LENGTHUNIT["metre",1]]],CS[Cartesian,2],AXIS["easting",east,ORDER[1],LENGTHUNIT["metre",1]],AXIS["northing",north,ORDER[2],LENGTHUNIT["metre",1]]],VERTCRS["NAVD88 height (ftUS)",VDATUM["North American Vertical Datum 1988"],CS[vertical,1],AXIS["gravity-related height (H)",up,LENGTHUNIT["US survey foot",0.304800609601219]]]]';

// WGS 84 longitude and latitude in degrees, with no vertical CRS, in WKT1 and WKT2 (3D, heights in
// metres).
const WGS84_WKT1 =
  'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4326"]]';
const WGS84_3D_WKT2 =
  'GEOGCRS["WGS 84",DATUM["World Geodetic System 1984",ELLIPSOID["WGS 84",6378137,298.257223563,LENGTHUNIT["metre",1]]],PRIMEM["Greenwich",0,ANGLEUNIT["degree",0.0174532925199433]],CS[ellipsoidal,3],AXIS["geodetic latitude (Lat)",north,ORDER[1],ANGLEUNIT["degree",0.0174532925199433]],AXIS["geodetic longitude (Lon)",east,ORDER[2],ANGLEUNIT["degree",0.0174532925199433]],AXIS["ellipsoidal height (h)",up,ORDER[3],LENGTHUNIT["metre",1]],ID["EPSG",4979]]';

// NAD83 longitude and latitude in degrees, with NAVD88 heights in US survey feet.
const NAD83_FT_US_WKT1 =
  'COMPD_CS["NAD83 + NAVD88 height (ftUS)",GEOGCS["NAD83",DATUM["North_American_Datum_1983",SPHEROID["GRS 1980",6378137,298.257222101,AUTHORITY["EPSG","7019"]],AUTHORITY["EPSG","6269"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4269"]],VERT_CS["NAVD88 height (ftUS)",VERT_DATUM["North American Vertical Datum 1988",2005,AUTHORITY["EPSG","5103"]],UNIT["US survey foot",0.304800609601219,AUTHORITY["EPSG","9003"]],AXIS["Gravity-related height",UP],AUTHORITY["EPSG","6360"]]]';
const NAD83_FT_US_WKT2 =
  'COMPOUNDCRS["NAD83 + NAVD88 height (ftUS)",GEOGCRS["NAD83",DATUM["North American Datum 1983",ELLIPSOID["GRS 1980",6378137,298.257222101,LENGTHUNIT["metre",1]]],PRIMEM["Greenwich",0,ANGLEUNIT["degree",0.0174532925199433]],CS[ellipsoidal,2],AXIS["geodetic latitude (Lat)",north,ORDER[1],ANGLEUNIT["degree",0.0174532925199433]],AXIS["geodetic longitude (Lon)",east,ORDER[2],ANGLEUNIT["degree",0.0174532925199433]]],VERTCRS["NAVD88 height (ftUS)",VDATUM["North American Vertical Datum 1988"],CS[vertical,1],AXIS["gravity-related height (H)",up,LENGTHUNIT["US survey foot",0.304800609601219]]]]';

const US_SURVEY_FOOT = 0.304800609601219;

describe('createCrs', () => {
  test('Autzen: Lambert conformal conic in feet', () => {
    const crs = createCrs(AUTZEN_WKT);
    const [lng, lat] = crs.toLngLat(1312335.958, 0);

    expect(lng).toBeCloseTo(-120.5, 9);
    expect(lat).toBeCloseTo(41.75, 9);
    expect(crs.metersPerUnit).toBe(0.3048);
    expect(crs.metersPerZUnit).toBe(US_SURVEY_FOOT);
  });

  test('SoFi: UTM zone 11N in metres', () => {
    const crs = createCrs(SOFI_WKT);
    const [lng, lat] = crs.toLngLat(500000, 0);

    expect(lng).toBeCloseTo(-117, 9);
    expect(lat).toBeCloseTo(0, 9);
    expect(crs.metersPerUnit).toBe(1);
    expect(crs.metersPerZUnit).toBe(1);
  });

  test('heights in the horizontal unit without a vertical CRS', () => {
    const projcs = AUTZEN_WKT.slice(AUTZEN_WKT.indexOf('PROJCS'), AUTZEN_WKT.indexOf(',VERT_CS'));
    expect(createCrs(projcs).metersPerZUnit).toBe(0.3048);
  });

  test('heights from a WKT2 vertical CRS, which proj4 drops', () => {
    const crs = createCrs(UTM_FT_US_WKT2);
    expect(crs.metersPerUnit).toBe(1);
    expect(crs.metersPerZUnit).toBe(US_SURVEY_FOOT);
  });

  // Spacing in degrees needs metres per degree (about 111 km), and heights are in metres, not in
  // the horizontal unit.
  test.each([
    ['WKT1', WGS84_WKT1],
    ['WKT2', WGS84_3D_WKT2],
  ])('longitude and latitude in degrees (%s)', (_, wkt) => {
    const crs = createCrs(wkt);
    const [lng, lat] = crs.toLngLat(-122.68, 45.52);

    expect(lng).toBeCloseTo(-122.68, 9);
    expect(lat).toBeCloseTo(45.52, 9);
    expect(crs.metersPerUnit).toBeCloseTo(111_320, -3); // within 500 m
    expect(crs.metersPerZUnit).toBe(1);
  });

  test.each([
    ['WKT1', NAD83_FT_US_WKT1],
    ['WKT2', NAD83_FT_US_WKT2],
  ])('longitude and latitude in degrees, heights from the vertical CRS (%s)', (_, wkt) => {
    const crs = createCrs(wkt);

    expect(crs.metersPerUnit).toBeCloseTo(111_320, -3);
    expect(crs.metersPerZUnit).toBe(US_SURVEY_FOOT);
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
      expect(origin[2] + (dZ ?? NaN)).toBeCloseTo((z ?? NaN) * US_SURVEY_FOOT, 3);
    }
  });

  test('origin is the first point', () => {
    const { origin, offsets } = projectPositions(crs, positions);
    const [lng, lat] = crs.toLngLat(635577.79, 848882.15);

    expect(origin).toEqual([lng, lat, 406.14 * US_SURVEY_FOOT]);
    expect([...offsets.subarray(0, 3)]).toEqual([0, 0, 0]);
  });

  test('no points', () => {
    const { origin, offsets } = projectPositions(crs, new Float64Array(0));

    expect(origin).toEqual([0, 0, 0]);
    expect(offsets.length).toBe(0);
  });
});

describe('projectNodeGeometry', () => {
  const crs = createCrs(AUTZEN_WKT);
  // A cube around Autzen stadium, in feet, with points 50 ft apart at the root.
  const info = { cube: [635000, 848000, 0, 640000, 853000, 5000] as Bounds, spacing: 50 };
  const cubeElevations: [number, number] = [0, 5000 * 0.3048];

  test("the root's box is its cube's corners in deck's common space", () => {
    const { box, spacing } = projectNodeGeometry(crs, info, '0-0-0-0', cubeElevations, 0);

    // deck scales heights at the view's latitude, so centre the view on the cube.
    const [longitude, latitude] = crs.toLngLat(637500, 850500);
    const viewport = new WebMercatorViewport({ width: 100, height: 100, longitude, latitude });
    const project = (x: number, y: number, z: number) =>
      viewport.projectPosition([...crs.toLngLat(x, y), z * 0.3048]);
    const corners = [
      project(635000, 848000, 0),
      project(640000, 848000, 0),
      project(635000, 853000, 0),
      project(640000, 853000, 0),
    ];
    const xs = corners.map(([x]) => x);
    const ys = corners.map(([, y]) => y);
    const [, , topZ] = project(637500, 850500, 5000);

    expect(box[0]).toBeCloseTo(Math.min(...xs), 9);
    expect(box[1]).toBeCloseTo(Math.min(...ys), 9);
    expect(box[2]).toBe(0);
    expect(box[3]).toBeCloseTo(Math.max(...xs), 9);
    expect(box[4]).toBeCloseTo(Math.max(...ys), 9);
    expect(box[5]).toBeCloseTo(topZ, 9);
    expect(spacing).toBeCloseTo((topZ / 5000) * 50, 12);
  });

  test("a child's box is inside its parent's, with half the spacing", () => {
    const parent = projectNodeGeometry(crs, info, '0-0-0-0', cubeElevations, 0);
    const child = projectNodeGeometry(crs, info, '1-1-0-1', cubeElevations, 0);

    const [minX, minY, minZ, maxX, maxY, maxZ] = child.box;
    expect(minX).toBeGreaterThanOrEqual(parent.box[0]);
    expect(minY).toBeGreaterThanOrEqual(parent.box[1]);
    expect(minZ).toBeGreaterThanOrEqual(parent.box[2]);
    expect(maxX).toBeLessThanOrEqual(parent.box[3]);
    expect(maxY).toBeLessThanOrEqual(parent.box[4]);
    expect(maxZ).toBeLessThanOrEqual(parent.box[5]);
    expect(child.spacing / parent.spacing).toBeCloseTo(0.5, 3);
  });

  test("clamps the box's heights to the file's elevations, then adds the offset", () => {
    // The data is at 100–200 m. The root's cube goes up to 1524 m; its upper child '1-0-0-1' starts
    // at 762 m, above the data.
    const elevations: [number, number] = [100, 200];
    const heightOf = (key: string, offset: number) => {
      const { box, spacing } = projectNodeGeometry(crs, info, key, elevations, offset);
      // Spacing is 50 ft (15.24 m) at the root, so this converts common units to metres.
      const metresPerCommon = 15.24 / 2 ** Key.parse(key)[0] / spacing;
      return [box[2] * metresPerCommon, box[5] * metresPerCommon];
    };

    const [rootMin, rootMax] = heightOf('0-0-0-0', 0);
    expect(rootMin).toBeCloseTo(100, 6);
    expect(rootMax).toBeCloseTo(200, 6);
    const [offsetMin, offsetMax] = heightOf('0-0-0-0', -100);
    expect(offsetMin).toBeCloseTo(0, 6);
    expect(offsetMax).toBeCloseTo(100, 6);
    const [aboveMin, aboveMax] = heightOf('1-0-0-1', 0);
    expect(aboveMin).toBeCloseTo(200, 6);
    expect(aboveMax).toBeCloseTo(200, 6);
  });
});
