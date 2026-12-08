# deckgl-copc

Stream [Cloud-Optimized Point Clouds](https://copc.io) (COPC) into [deck.gl](https://deck.gl), loading only the detail the view needs.

Early days: the API may change between 0.x versions.

## Demo

**Try it out in the [COPC viewer](https://rasterly.com/copc-viewer).**

<img src="docs/sofi.jpg" alt="SoFi Stadium as a point cloud, colored by elevation" width="800">

_SoFi Stadium, Inglewood, California. Lidar from the US Army Corps of Engineers, colored by elevation._

## Install

```sh
npm install deckgl-copc @deck.gl/core @deck.gl/layers
```

## Try it

```sh
pnpm install
pnpm dev
```

Then open `http://localhost:5173/?url=<COPC URL>`: the map-gl example (`examples/map-gl`) streams that file onto a map, with a panel for every prop. The server must support range requests and CORS. To use Mapbox, set access token as `VITE_MAPBOX_TOKEN` in `examples/map-gl/.env.local`.

## Usage

```ts
import { MapLibreOverlay } from '@deck.gl/maplibre';
import { CopcLayer } from 'deckgl-copc';

const overlay = new MapLibreOverlay({ interleaved: true });
map.addControl(overlay);
overlay.setProps({
  layers: [
    new CopcLayer({
      id: 'copc',
      url: 'https://example.com/points.copc.laz',
      onLoad: ({ bounds }) => map.fitBounds(bounds),
    }),
  ],
});
```

## Props

| Prop                  | Default           | Description                                                                                       |
| --------------------- | ----------------- | ------------------------------------------------------------------------------------------------- |
| `url`                 |                   | The COPC file, absolute or relative to the page. The server must support range requests and CORS. |
| `colorBy`             | `{ type: 'rgb' }` | How to color points: see below.                                                                   |
| `pointSize`           | `2`               | Point radius in pixels.                                                                           |
| `pointBudget`         | `1_000_000`       | The most points drawn at once.                                                                    |
| `maxScreenSpaceError` | `2 × pointSize`   | Load more detail while points are further apart than this, in pixels.                             |
| `elevationOffset`     | `0`               | Metres added to every height.                                                                     |
| `showNodeBoxes`       | `false`           | Draw the boxes of the selected nodes.                                                             |
| `onLoad`              |                   | Called with `{ bounds, elevationRange }` once the file is open.                                   |
| `onSelect`            |                   | Called with `{ keys, pointCount, loadedCount }` after each selection.                             |

`colorBy` is `{ type: 'rgb' | 'elevation' | 'intensity' | 'classification' }`. Elevation colors run between two `percentiles` of the root node's elevations, a sample of the whole file (by default 1 and 99, so outliers don't stretch them); classification takes `colors` by class. RGB falls back to elevation.

```ts
colorBy: { type: 'elevation', percentiles: [5, 95] }
colorBy: { type: 'classification', colors: { 6: [255, 0, 0] } }
```

With `pickable: true`, a picked object is a `PickedPoint`: position, intensity, classification and RGB. Errors go to `onError`.

## Limits

- The map has no terrain, so its ground is at 0 m. Use `elevationOffset` to bring a file's heights to it.
- Web Mercator only.
- Panning stutters while nodes load.
- Tested with MapLibre only.

## Development

Requires Node 22 and pnpm (`corepack enable`).

```sh
pnpm install
pnpm dev           # the map-gl example: ?map=mapbox needs VITE_MAPBOX_TOKEN in examples/map-gl/.env.local
pnpm test          # Vitest
pnpm typecheck     # tsc
pnpm lint          # ESLint
pnpm format:check  # Prettier
pnpm build         # dist/: tsc, and the worker bundled with rolldown
pnpm check:package # publint and attw on the packed package
```
