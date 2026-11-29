# deckgl-copc

Stream [Cloud-Optimized Point Clouds](https://copc.io) (COPC) into [deck.gl](https://deck.gl), loading only the detail the view needs.

Early days: not published yet, and points are decoded on the main thread.

## Try it

```sh
pnpm install
pnpm dev
```

The example opens Autzen on a MapLibre map, with a panel for every prop. Open another file with `?url=<COPC URL>`.

## Usage

```ts
import { MapLibreOverlay } from '@deck.gl/maplibre';
import lazPerfWasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url';
import { CopcLayer } from 'deckgl-copc';

const overlay = new MapLibreOverlay({ interleaved: true });
map.addControl(overlay);
overlay.setProps({
  layers: [
    new CopcLayer({
      id: 'copc',
      url: 'https://s3.amazonaws.com/hobu-lidar/autzen-classified.copc.laz',
      lazPerfWasmUrl,
      elevationOffset: -124,
      onLoad: ({ bounds }) => map.fitBounds(bounds),
    }),
  ],
});
```

## Props

| Prop                  | Default           | Description                                                           |
| --------------------- | ----------------- | --------------------------------------------------------------------- |
| `url`                 |                   | The COPC file. The server must support range requests and CORS.       |
| `lazPerfWasmUrl`      |                   | Where laz-perf's `.wasm` file is served.                              |
| `colorBy`             | `{ type: 'rgb' }` | How to color points: see below.                                       |
| `pointSize`           | `2`               | Point radius in pixels.                                               |
| `pointBudget`         | `1_000_000`       | The most points drawn at once.                                        |
| `maxScreenSpaceError` | `2 × pointSize`   | Load more detail while points are further apart than this, in pixels. |
| `elevationOffset`     | `0`               | Metres added to every height.                                         |
| `showNodeBoxes`       | `false`           | Draw the boxes of the selected nodes.                                 |
| `onLoad`              |                   | Called with `{ bounds, elevationRange }` once the file is open.       |
| `onSelect`            |                   | Called with `{ keys, pointCount, loadedCount }` after each selection. |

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
pnpm dev           # the MapLibre example
pnpm test          # Vitest
pnpm typecheck     # tsc
pnpm lint          # ESLint
pnpm format:check  # Prettier
```
