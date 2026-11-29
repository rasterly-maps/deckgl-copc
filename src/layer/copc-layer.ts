import { CompositeLayer } from '@deck.gl/core';
import type {
  CompositeLayerProps,
  DefaultProps,
  GetPickingInfoParams,
  Layer,
  LayerContext,
  Material,
  PickingInfo,
  UpdateParameters,
} from '@deck.gl/core';
import { LineLayer, PointCloudLayer } from '@deck.gl/layers';
import type { LineLayerProps, PointCloudLayerProps } from '@deck.gl/layers';
import { Bounds, Copc, Key } from 'copc';

import { DecodePool } from '../copc/decode-pool.ts';
import { Hierarchy, ROOT_KEY } from '../copc/hierarchy.ts';
import type { NodeKey } from '../copc/hierarchy.ts';
import { loadNode } from '../copc/load.ts';
import type { LoadedNode } from '../copc/load.ts';
import { createCrs, projectNodeGeometry } from '../copc/project.ts';
import type { Crs } from '../copc/project.ts';
import { Loader } from '../lod/loader.ts';
import { DEFAULT_SELECT_OPTIONS, selectNodes } from '../lod/select.ts';
import type { NodeGeometry, Selection } from '../lod/select.ts';
import { colorPoints, getElevations, getPercentiles } from './colors.ts';
import type { ColorBy } from './colors.ts';
import { pickPoint } from './pick.ts';

// Loaded nodes kept for when the view comes back to them, in point budgets. About 20 bytes a point
// with colors, so about 60 MB at the default budget.
const MAX_LOADED_POINTS_FACTOR = 3;

const DEFAULT_ELEVATION_PERCENTILES: [number, number] = [1, 99];

export type LngLatBounds = [[number, number], [number, number]]; // [[west, south], [east, north]]

interface _CopcLayerProps {
  url: string;
  lazPerfWasmUrl: string;
  onLoad?: ((info: { bounds: LngLatBounds; elevationRange: [number, number] }) => void) | null;
  onSelect?: ((info: { keys: NodeKey[]; pointCount: number; loadedCount: number }) => void) | null;
  showNodeBoxes?: boolean;
  colorBy?: ColorBy;
  pointSize?: number;
  maxScreenSpaceError?: number | null;
  pointBudget?: number;
  elevationOffset?: number;
}

export type CopcLayerProps = _CopcLayerProps & CompositeLayerProps;

interface OpenFile {
  copc: Copc;
  crs: Crs;
  hierarchy: Hierarchy;
  decodePool: DecodePool;
  keyToNodeGeometry: Map<NodeKey, NodeGeometry>;
  loader: Loader<LoadedNode>;
  requestedPageKeys: Set<NodeKey>;
  elevationRange: [number, number]; // metres
  hasRgb: boolean;
  sortedRootElevations: Float64Array | null; // for elevation colors, once the root node loads
}

type CopcLayerState = {
  file?: OpenFile | undefined;
  selection?: Selection | undefined;
  nodeToColors: WeakMap<LoadedNode, Uint8ClampedArray>;
  colorSettingsKey: string; // `colorBy` and its range as JSON, for `nodeToColors`
  abortController: AbortController;
};

type Position = [number, number, number];
type Edge = [Position, Position];

/** Draws a COPC file: the nodes the view needs, as they load. A picked point is a `PickedPoint`. */
export class CopcLayer extends CompositeLayer<Required<_CopcLayerProps>> {
  static override layerName = 'CopcLayer';
  static override defaultProps: DefaultProps<CopcLayerProps> = {
    onLoad: { type: 'function', value: null },
    onSelect: { type: 'function', value: null },
    showNodeBoxes: false,
    colorBy: { type: 'object', value: { type: 'rgb' } },
    pointSize: 2,
    maxScreenSpaceError: null,
    pointBudget: DEFAULT_SELECT_OPTIONS.pointBudget,
    elevationOffset: 0,
  };

  declare state: CopcLayerState;

  override initializeState(): void {
    this.setState({
      nodeToColors: new WeakMap(),
      colorSettingsKey: '',
      abortController: new AbortController(),
    });
  }

  override shouldUpdateState({ changeFlags }: UpdateParameters<this>): boolean {
    return changeFlags.propsOrDataChanged || changeFlags.viewportChanged;
  }

  override updateState({ props, oldProps, changeFlags }: UpdateParameters<this>): void {
    // Selection boxes include the offset.
    if (props.elevationOffset !== oldProps.elevationOffset) {
      this.state.file?.keyToNodeGeometry.clear();
    }
    if (props.url !== oldProps.url) {
      this._open(props.url, props.lazPerfWasmUrl);
    } else if (
      changeFlags.viewportChanged ||
      props.elevationOffset !== oldProps.elevationOffset ||
      props.pointSize !== oldProps.pointSize ||
      props.maxScreenSpaceError !== oldProps.maxScreenSpaceError ||
      props.pointBudget !== oldProps.pointBudget
    ) {
      this._selectNodes();
    }
  }

  override finalizeState(context: LayerContext): void {
    this._close();
    super.finalizeState(context);
  }

  private _open(url: string, lazPerfWasmUrl: string): void {
    this._close();
    const abortController = new AbortController();
    this.setState({ abortController });
    const { signal } = abortController;

    openFile(url, lazPerfWasmUrl, signal, () => this._currentLayer(signal)?._selectNodes()).then(
      (file) => {
        const layer = this._currentLayer(signal);
        if (layer === null) {
          file.decodePool.terminate();
          return;
        }
        layer.setState({ file });
        const { crs, copc } = file;
        const bounds = lngLatBounds(crs, copc.header.min, copc.header.max);
        layer.props.onLoad?.({ bounds, elevationRange: file.elevationRange });
        layer._selectNodes();
      },
      (error: unknown) => {
        this._currentLayer(signal)?.raiseError(error as Error, `${url}: failed to open`);
      },
    );
  }

  /** Stops loading the file and drops it. Requests already running finish, and are ignored. */
  private _close(): void {
    this.state.abortController.abort();
    this.state.file?.loader.request([]);
    this.state.file?.decodePool.terminate();
    this.setState({ file: undefined, selection: undefined });
  }

  /**
   * The layer for async work to call back, or null once `signal` is aborted. deck makes a new
   * layer for every new set of props and moves the state to it, so `this` may be an old layer,
   * with old props.
   */
  private _currentLayer(signal: AbortSignal): this | null {
    return signal.aborted ? null : (this.internalState?.layer ?? null);
  }

  private _selectNodes(): void {
    const { file, abortController } = this.state;
    if (file === undefined) return;

    const { copc, crs, hierarchy, keyToNodeGeometry, loader, requestedPageKeys, elevationRange } =
      file;
    const { signal } = abortController;
    const getNodeGeometry = (key: NodeKey) => {
      let geometry = keyToNodeGeometry.get(key);
      if (geometry === undefined) {
        geometry = projectNodeGeometry(
          crs,
          copc.info,
          key,
          elevationRange,
          this.props.elevationOffset,
        );
        keyToNodeGeometry.set(key, geometry);
      }
      return geometry;
    };
    const selection = selectNodes(
      hierarchy.keyToNode,
      hierarchy.keyToPendingPage,
      getNodeGeometry,
      this.context.viewport,
      {
        ...DEFAULT_SELECT_OPTIONS,
        maxScreenSpaceError: this.props.maxScreenSpaceError ?? 2 * this.props.pointSize,
        pointBudget: this.props.pointBudget,
      },
      this.state.selection,
    );
    const { nodeKeys, pageKeys } = selection;
    this.setState({ selection });
    loader.maxLoadedPoints = MAX_LOADED_POINTS_FACTOR * this.props.pointBudget;
    loader.request(nodeKeys);

    // Pages are small and every node below them waits on them, so they load right away.
    for (const key of pageKeys) {
      if (requestedPageKeys.has(key)) continue;
      requestedPageKeys.add(key);
      hierarchy.loadPage(key).then(
        () => this._currentLayer(signal)?._selectNodes(),
        (error: unknown) => {
          this._currentLayer(signal)?.raiseError(
            error as Error,
            `${key}: hierarchy page failed to load`,
          );
        },
      );
    }

    let pointCount = 0;
    let loadedCount = 0;
    for (const key of nodeKeys) {
      pointCount += hierarchy.keyToNode.get(key)?.pointCount ?? 0;
      if (loader.keyToLoadedNode.has(key)) loadedCount++;
    }
    this.props.onSelect?.({ keys: nodeKeys, pointCount, loadedCount });
  }

  override getPickingInfo({ info, sourceLayer }: GetPickingInfoParams): PickingInfo {
    // A node's layer id is this layer's id, a dash and the node's key.
    const key = sourceLayer?.id.slice(this.id.length + 1);
    const node = key === undefined ? undefined : this.state.file?.loader.keyToLoadedNode.get(key);
    if (key !== undefined && node !== undefined && info.index >= 0) {
      info.object = pickPoint(key, node, info.index);
    }
    return info;
  }

  renderLayers(): Layer[] {
    const boxes = this._renderNodeBoxes();
    return boxes === null ? this._renderNodes() : [...this._renderNodes(), boxes];
  }

  /** One layer per selected node that has loaded. */
  private _renderNodes(): PointCloudLayer[] {
    const { file, selection } = this.state;
    if (file === undefined || selection === undefined) return [];

    const colorBy: ColorBy =
      this.props.colorBy.type === 'rgb' && !file.hasRgb
        ? { type: 'elevation' }
        : this.props.colorBy;
    const valueRange = this._getValueRangeForColor(file, colorBy);
    const colorSettingsKey = JSON.stringify([colorBy, valueRange]);
    if (colorSettingsKey !== this.state.colorSettingsKey) {
      // Not `setState`: this only drops cached colors, and needs no redraw.
      this.state.colorSettingsKey = colorSettingsKey;
      this.state.nodeToColors = new WeakMap();
    }

    const { nodeToColors } = this.state;
    return selection.nodeKeys.flatMap((key) => {
      const node = file.loader.keyToLoadedNode.get(key);
      if (node === undefined) return [];

      let colors = nodeToColors.get(node);
      if (colors === undefined) {
        colors = colorPoints(node, colorBy, valueRange);
        nodeToColors.set(node, colors);
      }
      return [this._renderNode(key, node, colors)];
    });
  }

  /**
   * The [min, max] elevations (metres) at the first and last color, or null when not coloring by
   * elevation. Percentiles come from the root node; until it loads, the header's range.
   */
  private _getValueRangeForColor(file: OpenFile, colorBy: ColorBy): [number, number] | null {
    if (colorBy.type !== 'elevation') return null;

    if (file.sortedRootElevations === null) {
      const root = file.loader.keyToLoadedNode.get(ROOT_KEY);
      if (root === undefined) return file.elevationRange;
      file.sortedRootElevations = getElevations(root).sort();
    }
    return getPercentiles(
      file.sortedRootElevations,
      colorBy.percentiles ?? DEFAULT_ELEVATION_PERCENTILES,
    );
  }

  private _renderNode(key: NodeKey, node: LoadedNode, colors: Uint8ClampedArray): PointCloudLayer {
    const subLayerProps = this.getSubLayerProps({ id: key }) as PointCloudLayerProps;
    return new PointCloudLayer(subLayerProps, {
      data: {
        length: node.pointCount,
        attributes: {
          getPosition: { value: node.offsets, size: 3 },
          getColor: { value: colors, size: 3 },
        },
      },
      coordinateSystem: 'lnglat-offsets',
      coordinateOrigin: [
        node.origin[0],
        node.origin[1],
        node.origin[2] + this.props.elevationOffset,
      ],
      pointSize: this.props.pointSize,
      material: { unlit: true } as Material,
    });
  }

  private _renderNodeBoxes(): LineLayer<Edge> | null {
    const { file, selection } = this.state;
    if (!this.props.showNodeBoxes || file === undefined || selection === undefined) return null;

    const { crs, copc, elevationRange } = file;
    const { elevationOffset } = this.props;
    const edges = selection.nodeKeys.flatMap((key) =>
      cellEdges(
        crs,
        Bounds.stepTo(copc.info.cube, Key.parse(key)),
        elevationRange,
        elevationOffset,
      ),
    );
    const subLayerProps = this.getSubLayerProps({ id: 'node-boxes' }) as LineLayerProps<Edge>;
    return new LineLayer<Edge>(subLayerProps, {
      data: edges,
      getSourcePosition: ([source]) => source,
      getTargetPosition: ([, target]) => target,
      getColor: [255, 0, 128],
      pickable: false,
    });
  }
}

async function openFile(
  url: string,
  lazPerfWasmUrl: string,
  signal: AbortSignal,
  onNodeLoaded: () => void,
): Promise<OpenFile> {
  const copc = await Copc.create(url);
  signal.throwIfAborted();
  if (copc.wkt === undefined) {
    throw new Error('the file has no WKT');
  }

  const crs = createCrs(copc.wkt);
  const hierarchy = await Hierarchy.load(url, copc.info.rootHierarchyPage);
  const decodePool = new DecodePool(lazPerfWasmUrl);
  // `_selectNodes` sets `maxLoadedPoints` before every request.
  const loader = new Loader<LoadedNode>(
    (key) => loadNode(url, copc, crs, hierarchy, decodePool, key),
    onNodeLoaded,
    Infinity,
  );
  return {
    copc,
    crs,
    hierarchy,
    decodePool,
    keyToNodeGeometry: new Map(),
    loader,
    requestedPageKeys: new Set(),
    elevationRange: [
      copc.header.min[2] * crs.metersPerUnit,
      copc.header.max[2] * crs.metersPerUnit,
    ],
    hasRgb: [7, 8].includes(copc.header.pointDataRecordFormat), // COPC's formats with RGB
    sortedRootElevations: null,
  };
}

/**
 * The 12 edges of a node's octree cell, projected corner by corner, with heights clamped and offset
 * as in `projectNodeGeometry()`. Not the box `selectNodes()` uses: that one is aligned to the map,
 * so where the file's CRS is rotated against map north it is a bit larger, and neighbours overlap.
 */
function cellEdges(
  crs: Crs,
  [minX, minY, minZ, maxX, maxY, maxZ]: Bounds,
  [minElevation, maxElevation]: [number, number],
  elevationOffset: number,
): Edge[] {
  const toElevation = (z: number) =>
    Math.min(Math.max(z * crs.metersPerUnit, minElevation), maxElevation) + elevationOffset;
  // Corner i takes the max of x, y and z for bits 1, 2 and 4. An edge joins two corners that
  // differ in one bit.
  const corner = (i: number): Position => [
    ...crs.toLngLat(i & 1 ? maxX : minX, i & 2 ? maxY : minY),
    toElevation(i & 4 ? maxZ : minZ),
  ];
  const edges: Edge[] = [];
  for (let i = 0; i < 8; i++) {
    for (const bit of [1, 2, 4]) if ((i & bit) === 0) edges.push([corner(i), corner(i | bit)]);
  }
  return edges;
}

function lngLatBounds(crs: Crs, min: number[], max: number[]): LngLatBounds {
  const [minX = 0, minY = 0] = min;
  const [maxX = 0, maxY = 0] = max;
  const corners = [
    crs.toLngLat(minX, minY),
    crs.toLngLat(maxX, minY),
    crs.toLngLat(minX, maxY),
    crs.toLngLat(maxX, maxY),
  ];
  const lngs = corners.map(([lng]) => lng);
  const lats = corners.map(([, lat]) => lat);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}
