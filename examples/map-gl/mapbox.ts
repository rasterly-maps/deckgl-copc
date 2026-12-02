// A Mapbox map with deck.gl interleaved, through @deck.gl/mapbox. Mapbox GL draws nothing without an
// access token: set VITE_MAPBOX_TOKEN in examples/map-gl/.env.local.
import type { Layer, PickingInfo } from '@deck.gl/core';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { Map as MapboxMap } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';

import type { MapHost } from './main.ts';

export function createMap(getTooltip: (info: PickingInfo) => string | null): MapHost {
  const accessToken = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined;
  if (accessToken === undefined || accessToken === '') {
    throw new Error('Set VITE_MAPBOX_TOKEN in examples/map-gl/.env.local: Mapbox needs a token.');
  }

  const map = new MapboxMap({
    container: 'map',
    accessToken,
    style: 'mapbox://styles/mapbox/light-v11',
    // Mapbox's styles use the globe, and CopcLayer supports Web Mercator only.
    projection: 'mercator',
    center: [0, 0],
    zoom: 1,
    maxPitch: 80,
  });

  const overlay = new MapboxOverlay({ interleaved: true, getTooltip });
  map.addControl(overlay);

  return {
    fitBounds: (bounds) => map.fitBounds(bounds, { padding: 40, animate: false }),
    setLayers: (layers: Layer[]) => {
      overlay.setProps({ layers });
    },
  };
}
