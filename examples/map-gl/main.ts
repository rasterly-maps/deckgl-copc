// Streams a COPC file with CopcLayer on a MapLibre or Mapbox map, with a panel for each of the
// layer's props and a tooltip for the point under the pointer. The file comes from ?url=, the map
// from ?map= (maplibre, the default, or mapbox).
import type { Layer, PickingInfo } from '@deck.gl/core';

import { CopcLayer } from '../../src/index.ts';
import type { ColorBy, LngLatBounds, PickedPoint } from '../../src/index.ts';

export interface MapHost {
  fitBounds: (bounds: LngLatBounds) => void;
  setLayers: (layers: Layer[]) => void;
}

const params = new URLSearchParams(location.search);
const url = params.get('url');

const mapSelect = document.getElementById('map-select') as HTMLSelectElement;
mapSelect.value = params.get('map') === 'mapbox' ? 'mapbox' : 'maplibre';
mapSelect.addEventListener('input', () => {
  params.set('map', mapSelect.value);
  location.search = params.toString();
});

const stats = document.getElementById('stats') as HTMLDivElement;
const colorBy = document.getElementById('color-by') as HTMLSelectElement;
const elevationPercentiles = document.getElementById('elevation-percentiles') as HTMLSelectElement;
const pointSize = document.getElementById('point-size') as HTMLInputElement;
const maxScreenSpaceError = document.getElementById('max-screen-space-error') as HTMLSelectElement;
const pointBudget = document.getElementById('point-budget') as HTMLSelectElement;
const elevationOffset = document.getElementById('elevation-offset') as HTMLInputElement;
const showNodeBoxes = document.getElementById('show-node-boxes') as HTMLInputElement;
const pickable = document.getElementById('pickable') as HTMLInputElement;

// Only the chosen map's library loads.
const { createMap } =
  mapSelect.value === 'mapbox' ? await import('./mapbox.ts') : await import('./maplibre.ts');
let host: MapHost | undefined;
try {
  host = createMap(({ object }: PickingInfo<PickedPoint>) =>
    object ? describePoint(object) : null,
  );
} catch (error) {
  stats.textContent = (error as Error).message;
}

function render() {
  if (host === undefined) return;
  const { fitBounds, setLayers } = host;
  if (url === null) {
    stats.textContent = 'Add ?url=<COPC URL> to the address to open a file.';
    return;
  }
  const layer = new CopcLayer({
    id: 'copc',
    url,
    onLoad: ({ bounds, elevationRange }) => {
      fitBounds(bounds);
      // Lower a file that floats above the map, which has no terrain. Don't raise one that goes
      // below 0: that can be a few outliers.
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
  setLayers([layer]);
}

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
