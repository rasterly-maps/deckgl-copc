// Streams a COPC file with CopcLayer on a MapLibre map, with the selected nodes' boxes, a panel for
// colour, point size and point budget, and a tooltip for the point under the pointer. Autzen by
// default; another file with ?url=, e.g. ?url=https://hobu-lidar.s3.amazonaws.com/sofi.copc.laz
import { MapLibreOverlay } from '@deck.gl/maplibre';
import lazPerfWasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url';
import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

import type { ColorBy } from '../../src/layer/colors.ts';
import { CopcLayer } from '../../src/layer/copc-layer.ts';
import type { PickedPoint } from '../../src/layer/pick.ts';

setWorkerUrl(maplibreWorkerUrl);

const AUTZEN_URL = 'https://s3.amazonaws.com/hobu-lidar/autzen-classified.copc.laz';
const url = new URLSearchParams(location.search).get('url') ?? AUTZEN_URL;

const map = new MapLibreMap({
  container: 'map',
  style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  center: [0, 0],
  zoom: 1,
  maxPitch: 80,
});

const stats = document.getElementById('stats') as HTMLDivElement;
const colorBy = document.getElementById('color-by') as HTMLSelectElement;
const pointSize = document.getElementById('point-size') as HTMLInputElement;
const pointBudget = document.getElementById('point-budget') as HTMLSelectElement;

const overlay = new MapLibreOverlay({
  interleaved: true,
  getTooltip: ({ object }: { object?: PickedPoint }) => (object ? describePoint(object) : null),
});
map.addControl(overlay);

function render() {
  const layer = new CopcLayer({
    id: 'copc',
    url,
    lazPerfWasmUrl,
    onLoad: ({ bounds }) => map.fitBounds(bounds, { padding: 40, animate: false }),
    showNodeBoxes: true,
    colorBy: colorBy.value as ColorBy,
    pointSize: Number(pointSize.value),
    pointBudget: Number(pointBudget.value),
    pickable: true,
    onSelect: ({ keys, pointCount, loadedCount }) => {
      stats.textContent =
        `${String(keys.length)} nodes (${pointCount.toLocaleString()} points) selected, ` +
        `${String(loadedCount)} loaded`;
    },
  });
  overlay.setProps({ layers: [layer] });
}

colorBy.addEventListener('input', render);
pointSize.addEventListener('input', render);
pointBudget.addEventListener('input', render);
render();

// ASPRS standard classes (LAS 1.4 R15, table 17).
const CLASS_NAMES = [
  'never classified',
  'unclassified',
  'ground',
  'low vegetation',
  'medium vegetation',
  'high vegetation',
  'building',
  'low point (noise)',
  'reserved',
  'water',
  'rail',
  'road surface',
  'reserved',
  'wire guard',
  'wire conductor',
  'transmission tower',
  'wire connector',
  'bridge deck',
  'high noise',
];

function describePoint({ position, classification, intensity, rgb }: PickedPoint): string {
  return [
    `Elevation ${position[2].toFixed(1)} m`,
    `Class ${String(classification)}: ${CLASS_NAMES[classification] ?? 'other'}`,
    `Intensity ${String(intensity)}`,
    ...(rgb === null ? [] : [`RGB ${rgb.join(', ')}`]),
  ].join('\n');
}
