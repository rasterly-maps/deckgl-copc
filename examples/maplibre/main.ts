// Draws Autzen's root node with a stock PointCloudLayer, to check that decoding and projection put
// the points in the right place.
import { PointCloudLayer } from '@deck.gl/layers';
import { MapLibreOverlay } from '@deck.gl/maplibre';
import { Copc } from 'copc';
import { createLazPerf } from 'laz-perf';
import lazPerfWasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url';
import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

import { decodeNode } from '../../src/copc/decode.ts';
import { Hierarchy, ROOT_KEY } from '../../src/copc/hierarchy.ts';
import { createCrs, projectPositions } from '../../src/copc/project.ts';

setWorkerUrl(maplibreWorkerUrl);

const AUTZEN_URL = 'https://s3.amazonaws.com/hobu-lidar/autzen-classified.copc.laz';

const map = new MapLibreMap({
  container: 'map',
  style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  center: [0, 0],
  zoom: 1,
});
const overlay = new MapLibreOverlay({ interleaved: true, layers: [] });
map.addControl(overlay);

const copc = await Copc.create(AUTZEN_URL);
if (copc.wkt === undefined) throw new Error('The file has no WKT');
const crs = createCrs(copc.wkt);

const [minX, minY] = copc.header.min;
const [maxX, maxY] = copc.header.max;
const corners = [
  crs.toLngLat(minX, minY),
  crs.toLngLat(maxX, minY),
  crs.toLngLat(minX, maxY),
  crs.toLngLat(maxX, maxY),
];
const lngs = corners.map(([lng]) => lng);
const lats = corners.map(([, lat]) => lat);
map.fitBounds(
  [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ],
  { padding: 40, animate: false },
);

const hierarchy = await Hierarchy.load(AUTZEN_URL, copc.info.rootHierarchyPage);
const node = hierarchy.keyToNode.get(ROOT_KEY);
if (node === undefined) throw new Error('The file has no root node');

const lazPerf = await createLazPerf({ locateFile: () => lazPerfWasmUrl });
const compressed = await Copc.loadCompressedPointDataBuffer(AUTZEN_URL, node);
const { pointCount, positions, colors } = await decodeNode(copc, node, compressed, lazPerf);
const { origin, offsets } = projectPositions(crs, positions);

// LAS colours are 16 bits per channel; deck wants 8.
const colors8 = new Uint8Array(pointCount * 3).fill(255);
if (colors !== null) colors.forEach((value, i) => (colors8[i] = value >> 8));

overlay.setProps({
  layers: [
    new PointCloudLayer({
      id: ROOT_KEY,
      data: {
        length: pointCount,
        attributes: {
          getPosition: { value: offsets, size: 3 },
          getColor: { value: colors8, size: 3, normalized: true },
        },
      },
      coordinateSystem: 'lnglat-offsets',
      coordinateOrigin: origin,
      pointSize: 2,
    }),
  ],
});
console.log(`Drew ${String(pointCount)} points from node ${ROOT_KEY}`);
