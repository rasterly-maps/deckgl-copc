// Draws Autzen with CopcLayer on a MapLibre map.
import { MapLibreOverlay } from '@deck.gl/maplibre';
import lazPerfWasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url';
import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

import { CopcLayer } from '../../src/layer/copc-layer.ts';

setWorkerUrl(maplibreWorkerUrl);

const AUTZEN_URL = 'https://s3.amazonaws.com/hobu-lidar/autzen-classified.copc.laz';

const map = new MapLibreMap({
  container: 'map',
  style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  center: [0, 0],
  zoom: 1,
});

const layer = new CopcLayer({
  id: 'autzen',
  url: AUTZEN_URL,
  lazPerfWasmUrl,
  onLoad: ({ bounds }) => map.fitBounds(bounds, { padding: 40, animate: false }),
});

map.addControl(new MapLibreOverlay({ interleaved: true, layers: [layer] }));
