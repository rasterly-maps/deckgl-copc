// A MapLibre map with deck.gl interleaved, through @deck.gl/maplibre.
import type { Layer, PickingInfo } from '@deck.gl/core';
import { MapLibreOverlay } from '@deck.gl/maplibre';
import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

import type { MapHost } from './main.ts';

export function createMap(getTooltip: (info: PickingInfo) => string | null): MapHost {
  setWorkerUrl(maplibreWorkerUrl);
  const map = new MapLibreMap({
    container: 'map',
    style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
    center: [0, 0],
    zoom: 1,
    maxPitch: 80,
  });

  const overlay = new MapLibreOverlay({ interleaved: true, getTooltip });
  map.addControl(overlay);

  return {
    fitBounds: (bounds) => map.fitBounds(bounds, { padding: 40, animate: false }),
    setLayers: (layers: Layer[]) => {
      overlay.setProps({ layers });
    },
  };
}
