import { CompositeLayer } from '@deck.gl/core';
import type {
  CompositeLayerProps,
  DefaultProps,
  Layer,
  Material,
  UpdateParameters,
} from '@deck.gl/core';
import { LineLayer, PointCloudLayer } from '@deck.gl/layers';
import type { LineLayerProps, PointCloudLayerProps } from '@deck.gl/layers';
import { Bounds, Copc, Key } from 'copc';
import { createLazPerf } from 'laz-perf';
import type { LazPerf } from 'laz-perf';

import { decodeNode } from '../copc/decode.ts';
import { Hierarchy } from '../copc/hierarchy.ts';
import type { NodeKey } from '../copc/hierarchy.ts';
import { createCrs, projectNodeGeometry, projectPositions } from '../copc/project.ts';
import type { Crs } from '../copc/project.ts';
import { Loader } from '../lod/loader.ts';
import { DEFAULT_SELECT_OPTIONS, selectNodes } from '../lod/select.ts';
import type { NodeGeometry } from '../lod/select.ts';
import { colorPoints } from './colors.ts';
import type { ColorBy, ColorSource } from './colors.ts';

// Loaded nodes kept for when the view comes back to them, in point budgets. About 20 bytes a point
// with colours, so about 60 MB at the default budget.
const MAX_LOADED_POINTS_FACTOR = 3;

export type LngLatBounds = [[number, number], [number, number]]; // [[west, south], [east, north]]

interface _CopcLayerProps {
  url: string;
  lazPerfWasmUrl: string;
  onLoad?: ((info: { bounds: LngLatBounds }) => void) | null;
  onSelect?: ((info: { keys: NodeKey[]; pointCount: number; loadedCount: number }) => void) | null;
  showNodeBoxes?: boolean;
  colorBy?: ColorBy;
  pointSize?: number;
  maxScreenSpaceError?: number | null;
  pointBudget?: number;
}

export type CopcLayerProps = _CopcLayerProps & CompositeLayerProps;

type ProjectedNode = ColorSource;

interface OpenFile {
  copc: Copc;
  crs: Crs;
  hierarchy: Hierarchy;
  keyToNodeGeometry: Map<NodeKey, NodeGeometry>;
  loader: Loader<ProjectedNode>;
  requestedPageKeys: Set<NodeKey>;
  elevationRange: [number, number]; // metres
}

type CopcLayerState = {
  file?: OpenFile;
  selectedKeys?: NodeKey[];
  nodeToColors: WeakMap<ProjectedNode, Uint8ClampedArray>;
};

type Position = [number, number, number];
type Edge = [Position, Position];

/** Draws a COPC file: the nodes the view needs, as they load. */
export class CopcLayer extends CompositeLayer<Required<_CopcLayerProps>> {
  static override layerName = 'CopcLayer';
  static override defaultProps: DefaultProps<CopcLayerProps> = {
    onLoad: { type: 'function', value: null },
    onSelect: { type: 'function', value: null },
    showNodeBoxes: false,
    colorBy: 'rgb',
    pointSize: 2,
    maxScreenSpaceError: null,
    pointBudget: DEFAULT_SELECT_OPTIONS.pointBudget,
  };

  declare state: CopcLayerState;

  override shouldUpdateState({ changeFlags }: UpdateParameters<this>): boolean {
    return changeFlags.propsOrDataChanged || changeFlags.viewportChanged;
  }

  override initializeState(): void {
    this.setState({ nodeToColors: new WeakMap() });
  }

  override updateState({ props, oldProps, changeFlags }: UpdateParameters<this>): void {
    if (props.url !== oldProps.url) {
      void this._open(props.url, props.lazPerfWasmUrl);
    } else if (
      changeFlags.viewportChanged ||
      props.pointSize !== oldProps.pointSize ||
      props.maxScreenSpaceError !== oldProps.maxScreenSpaceError ||
      props.pointBudget !== oldProps.pointBudget
    ) {
      this._selectNodes();
    }
    if (props.colorBy !== oldProps.colorBy) {
      this.setState({ nodeToColors: new WeakMap() });
    }
  }

  private async _open(url: string, lazPerfWasmUrl: string): Promise<void> {
    const copc = await Copc.create(url);
    if (copc.wkt === undefined) {
      throw new Error(`${url}: the file has no WKT`);
    }

    const crs = createCrs(copc.wkt);
    this.props.onLoad?.({ bounds: lngLatBounds(crs, copc.header.min, copc.header.max) });

    const [hierarchy, lazPerf] = await Promise.all([
      Hierarchy.load(url, copc.info.rootHierarchyPage),
      createLazPerf({ locateFile: () => lazPerfWasmUrl }),
    ]);
    const loader = new Loader<ProjectedNode>(
      (key) => loadNode(url, copc, crs, hierarchy, lazPerf, key),
      () => {
        this._selectNodes();
      },
      MAX_LOADED_POINTS_FACTOR * this.props.pointBudget,
    );

    this.setState({
      file: {
        copc,
        crs,
        hierarchy,
        keyToNodeGeometry: new Map(),
        loader,
        requestedPageKeys: new Set(),
        elevationRange: [
          copc.header.min[2] * crs.metersPerUnit,
          copc.header.max[2] * crs.metersPerUnit,
        ],
      },
    });
    this._selectNodes();
  }

  private _selectNodes(): void {
    const { file } = this.state;
    if (file === undefined) return;

    const { copc, crs, hierarchy, keyToNodeGeometry, loader, requestedPageKeys } = file;
    const getNodeGeometry = (key: NodeKey) => {
      let geometry = keyToNodeGeometry.get(key);
      if (geometry === undefined) {
        geometry = projectNodeGeometry(crs, copc.info, key);
        keyToNodeGeometry.set(key, geometry);
      }
      return geometry;
    };
    const { nodeKeys: selectedKeys, pageKeys } = selectNodes(
      hierarchy.keyToNode,
      hierarchy.keyToPendingPage,
      getNodeGeometry,
      this.context.viewport,
      {
        ...DEFAULT_SELECT_OPTIONS,
        maxScreenSpaceError: this.props.maxScreenSpaceError ?? 2 * this.props.pointSize,
        pointBudget: this.props.pointBudget,
      },
    );
    this.setState({ selectedKeys });
    loader.maxLoadedPoints = MAX_LOADED_POINTS_FACTOR * this.props.pointBudget;
    loader.request(selectedKeys);

    // Pages are small and every node below them waits on them, so they load right away.
    for (const key of pageKeys) {
      if (requestedPageKeys.has(key)) continue;
      requestedPageKeys.add(key);
      hierarchy.loadPage(key).then(
        () => {
          this._selectNodes();
        },
        (error: unknown) => {
          console.error(`${key}: hierarchy page failed to load`, error);
        },
      );
    }

    let pointCount = 0;
    let loadedCount = 0;
    for (const key of selectedKeys) {
      pointCount += hierarchy.keyToNode.get(key)?.pointCount ?? 0;
      if (loader.keyToLoadedNode.has(key)) loadedCount++;
    }
    this.props.onSelect?.({ keys: selectedKeys, pointCount, loadedCount });
  }

  renderLayers(): Layer[] {
    const boxes = this._renderNodeBoxes();
    return boxes === null ? this._renderNodes() : [...this._renderNodes(), boxes];
  }

  /** One layer per selected node that has loaded. */
  private _renderNodes(): PointCloudLayer[] {
    const { file, selectedKeys } = this.state;
    if (file === undefined || selectedKeys === undefined) return [];

    return selectedKeys.flatMap((key) => {
      const node = file.loader.keyToLoadedNode.get(key);
      return node === undefined ? [] : [this._renderNode(key, node, file)];
    });
  }

  private _renderNode(key: NodeKey, node: ProjectedNode, file: OpenFile): PointCloudLayer {
    const { nodeToColors } = this.state;
    let colors = nodeToColors.get(node);
    if (colors === undefined) {
      colors = colorPoints(node, this.props.colorBy, file.elevationRange);
      nodeToColors.set(node, colors);
    }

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
      coordinateOrigin: node.origin,
      pointSize: this.props.pointSize,
      material: { unlit: true } as Material,
    });
  }

  private _renderNodeBoxes(): LineLayer<Edge> | null {
    const { file, selectedKeys } = this.state;
    if (!this.props.showNodeBoxes || file === undefined || selectedKeys === undefined) return null;

    const { crs, copc } = file;
    const edges = selectedKeys.flatMap((key) =>
      cellEdges(crs, Bounds.stepTo(copc.info.cube, Key.parse(key))),
    );
    const subLayerProps = this.getSubLayerProps({ id: 'node-boxes' }) as LineLayerProps<Edge>;
    return new LineLayer<Edge>(subLayerProps, {
      data: edges,
      getSourcePosition: ([source]) => source,
      getTargetPosition: ([, target]) => target,
      getColor: [255, 0, 128],
    });
  }
}

/** Fetches, decodes and projects a node's points. */
async function loadNode(
  url: string,
  copc: Copc,
  crs: Crs,
  hierarchy: Hierarchy,
  lazPerf: LazPerf,
  key: NodeKey,
): Promise<ProjectedNode> {
  const node = hierarchy.keyToNode.get(key);
  if (node === undefined) {
    throw new Error(`${key}: no such node`);
  }

  const compressed = await Copc.loadCompressedPointDataBuffer(url, node);
  const decoded = await decodeNode(copc, node, compressed, lazPerf);
  const { pointCount, positions, colors, intensities, classifications } = decoded;
  const { origin, offsets } = projectPositions(crs, positions);
  const rgb = colors === null ? null : Uint8ClampedArray.from(colors, (value) => value >> 8);

  return { pointCount, origin, offsets, rgb, intensities, classifications };
}

/**
 * The 12 edges of a node's octree cell, projected corner by corner. Not the box `selectNodes()` uses:
 * that one is aligned to the map, so where the file's CRS is rotated against map north it is a bit
 * larger, and neighbours overlap.
 */
function cellEdges(crs: Crs, [minX, minY, minZ, maxX, maxY, maxZ]: Bounds): Edge[] {
  // Corner i takes the max of x, y and z for bits 1, 2 and 4. An edge joins two corners that
  // differ in one bit.
  const corner = (i: number): Position => [
    ...crs.toLngLat(i & 1 ? maxX : minX, i & 2 ? maxY : minY),
    (i & 4 ? maxZ : minZ) * crs.metersPerUnit,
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
