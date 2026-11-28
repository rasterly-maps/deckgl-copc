// Streams a COPC file with CopcLayer on a MapLibre map, with the selected nodes' boxes. Autzen by
// default; another file with ?url=, e.g. ?url=https://hobu-lidar.s3.amazonaws.com/sofi.copc.laz
import { MapLibreOverlay } from '@deck.gl/maplibre';
import lazPerfWasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url';
import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

import { CopcLayer } from '../../src/layer/copc-layer.ts';

setWorkerUrl(maplibreWorkerUrl);

const AUTZEN_URL = 'https://s3.amazonaws.com/hobu-lidar/autzen-classified.copc.laz';
const url = new URLSearchParams(location.search).get('url') ?? AUTZEN_URL;

const map = new MapLibreMap({
  container: 'map',
  style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  center: [0, 0],
  zoom: 1,
});

const stats = document.getElementById('stats') as HTMLDivElement;

const layer = new CopcLayer({
  id: 'copc',
  url,
  lazPerfWasmUrl,
  onLoad: ({ bounds }) => map.fitBounds(bounds, { padding: 40, animate: false }),
  showNodeBoxes: true,
  onSelect: ({ keys, pointCount, loadedCount }) => {
    stats.textContent =
      `${String(keys.length)} nodes (${pointCount.toLocaleString()} points) selected, ` +
      `${String(loadedCount)} loaded`;
  },
});

map.addControl(new MapLibreOverlay({ interleaved: true, layers: [layer] }));
