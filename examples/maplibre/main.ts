// Streams a COPC file with CopcLayer on a MapLibre map, with a panel for each of the layer's props
// and a tooltip for the point under the pointer. Another file with ?url=.
import { MapLibreOverlay } from '@deck.gl/maplibre';
import lazPerfWasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url';
import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

import { CopcLayer } from '../../src/index.ts';
import type { ColorBy, PickedPoint } from '../../src/index.ts';

setWorkerUrl(maplibreWorkerUrl);

const map = new MapLibreMap({
  container: 'map',
  style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  center: [0, 0],
  zoom: 1,
  maxPitch: 80,
});

const stats = document.getElementById('stats') as HTMLDivElement;
const url = document.getElementById('url') as HTMLSelectElement;
const colorBy = document.getElementById('color-by') as HTMLSelectElement;
const elevationPercentiles = document.getElementById('elevation-percentiles') as HTMLSelectElement;
const pointSize = document.getElementById('point-size') as HTMLInputElement;
const maxScreenSpaceError = document.getElementById('max-screen-space-error') as HTMLSelectElement;
const pointBudget = document.getElementById('point-budget') as HTMLSelectElement;
const elevationOffset = document.getElementById('elevation-offset') as HTMLInputElement;
const showNodeBoxes = document.getElementById('show-node-boxes') as HTMLInputElement;
const pickable = document.getElementById('pickable') as HTMLInputElement;

const urlParam = new URLSearchParams(location.search).get('url');
if (urlParam !== null) {
  url.add(new Option(urlParam.split('/').pop(), urlParam, true, true));
}

const overlay = new MapLibreOverlay({
  interleaved: true,
  getTooltip: ({ object }: { object?: PickedPoint }) => (object ? describePoint(object) : null),
});
map.addControl(overlay);

function render() {
  const layer = new CopcLayer({
    id: 'copc',
    url: url.value,
    lazPerfWasmUrl,
    onLoad: ({ bounds, elevationRange }) => {
      map.fitBounds(bounds, { padding: 40, animate: false });
      // Lower a file that floats above the map, which has no terrain. Don't raise one that goes
      // below 0: that can be a few outliers (SoFi's lowest point is -84 m).
      elevationOffset.value = String(Math.round(-Math.max(elevationRange[0], 0)));
      render();
    },
    showNodeBoxes: showNodeBoxes.checked,
    colorBy: getColorBy(),
    pointSize: Number(pointSize.value),
    maxScreenSpaceError:
      maxScreenSpaceError.value === '' ? null : Number(maxScreenSpaceError.value),
    pointBudget: Number(pointBudget.value),
    elevationOffset: Number(elevationOffset.value),
    pickable: pickable.checked,
    onSelect: ({ keys, pointCount, loadedCount }) => {
      stats.textContent =
        `${String(keys.length)} nodes (${pointCount.toLocaleString()} points) selected, ` +
        `${String(loadedCount)} loaded`;
    },
    onError: (error) => {
      stats.textContent = error.message;
      console.error(error);
      return true;
    },
  });
  overlay.setProps({ layers: [layer] });
}

url.addEventListener('input', render);
colorBy.addEventListener('input', render);
elevationPercentiles.addEventListener('input', render);
pointSize.addEventListener('input', render);
maxScreenSpaceError.addEventListener('input', render);
pointBudget.addEventListener('input', render);
elevationOffset.addEventListener('input', render);
showNodeBoxes.addEventListener('input', render);
pickable.addEventListener('input', render);
render();

function getColorBy(): ColorBy {
  const type = colorBy.value as ColorBy['type'];
  if (type !== 'elevation') return { type };

  const [low = 1, high = 99] = elevationPercentiles.value.split(',').map(Number);
  return { type, percentiles: [low, high] };
}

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
