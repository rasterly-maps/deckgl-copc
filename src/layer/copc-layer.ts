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

import { decodeNode } from '../copc/decode.ts';
import { Hierarchy, ROOT_KEY } from '../copc/hierarchy.ts';
import type { NodeKey } from '../copc/hierarchy.ts';
import { createCrs, projectNodeGeometry, projectPositions } from '../copc/project.ts';
import type { Crs } from '../copc/project.ts';
import { selectNodes } from '../lod/select.ts';
import type { NodeGeometry } from '../lod/select.ts';

export type LngLatBounds = [[number, number], [number, number]]; // [[west, south], [east, north]]

interface _CopcLayerProps {
  url: string;
  lazPerfWasmUrl: string;
  onLoad?: ((info: { bounds: LngLatBounds }) => void) | null;
  onSelect?: ((info: { keys: NodeKey[]; pointCount: number }) => void) | null;
  showNodeBoxes?: boolean;
}

export type CopcLayerProps = _CopcLayerProps & CompositeLayerProps;

interface ProjectedNode {
  pointCount: number;
  origin: [number, number, number];
  offsets: Float32Array;
  colors: Uint8ClampedArray; // RGB
}

interface OpenFile {
  copc: Copc;
  crs: Crs;
  hierarchy: Hierarchy;
  keyToNodeGeometry: Map<NodeKey, NodeGeometry>;
}

type CopcLayerState = { file?: OpenFile; selectedKeys?: NodeKey[]; node?: ProjectedNode };

type Position = [number, number, number];
type Edge = [Position, Position];

/** Draws a COPC file. For now: the root node's points, and the selected nodes' boxes. */
export class CopcLayer extends CompositeLayer<Required<_CopcLayerProps>> {
  static override layerName = 'CopcLayer';
  static override defaultProps: DefaultProps<CopcLayerProps> = {
    onLoad: { type: 'function', value: null },
    onSelect: { type: 'function', value: null },
    showNodeBoxes: false,
  };

  declare state: CopcLayerState;

  override shouldUpdateState({ changeFlags }: UpdateParameters<this>): boolean {
    return changeFlags.propsOrDataChanged || changeFlags.viewportChanged;
  }

  override updateState({ props, oldProps, changeFlags }: UpdateParameters<this>): void {
    if (props.url !== oldProps.url) {
      void this._loadRoot(props.url, props.lazPerfWasmUrl);
    } else if (changeFlags.viewportChanged) {
      this._selectNodes();
    }
  }

  private async _loadRoot(url: string, lazPerfWasmUrl: string): Promise<void> {
    const copc = await Copc.create(url);
    if (copc.wkt === undefined) {
      throw new Error(`${url}: the file has no WKT`);
    }

    const crs = createCrs(copc.wkt);
    this.props.onLoad?.({ bounds: lngLatBounds(crs, copc.header.min, copc.header.max) });

    const hierarchy = await Hierarchy.load(url, copc.info.rootHierarchyPage);
    const node = hierarchy.keyToNode.get(ROOT_KEY);
    if (node === undefined) {
      throw new Error(`${url}: the file has no root node`);
    }

    this.setState({ file: { copc, crs, hierarchy, keyToNodeGeometry: new Map() } });
    this._selectNodes();

    const lazPerf = await createLazPerf({ locateFile: () => lazPerfWasmUrl });
    const compressed = await Copc.loadCompressedPointDataBuffer(url, node);
    const { pointCount, positions, colors } = await decodeNode(copc, node, compressed, lazPerf);
    const { origin, offsets } = projectPositions(crs, positions);

    const colors8 = new Uint8ClampedArray(pointCount * 3).fill(255);
    if (colors !== null) colors.forEach((value, i) => (colors8[i] = value >> 8));

    this.setState({ node: { pointCount, origin, offsets, colors: colors8 } });
  }

  private _selectNodes(): void {
    const { file } = this.state;
    if (file === undefined) return;

    const { copc, crs, hierarchy, keyToNodeGeometry } = file;
    const getNodeGeometry = (key: NodeKey) => {
      let geometry = keyToNodeGeometry.get(key);
      if (geometry === undefined) {
        geometry = projectNodeGeometry(crs, copc.info, key);
        keyToNodeGeometry.set(key, geometry);
      }
      return geometry;
    };
    const selectedKeys = selectNodes(hierarchy.keyToNode, getNodeGeometry, this.context.viewport);
    this.setState({ selectedKeys });

    let pointCount = 0;
    for (const key of selectedKeys) {
      pointCount += hierarchy.keyToNode.get(key)?.pointCount ?? 0;
    }
    this.props.onSelect?.({ keys: selectedKeys, pointCount });
  }

  renderLayers(): Layer[] {
    return [this._renderRootNode(), this._renderNodeBoxes()].filter((layer) => layer !== null);
  }

  private _renderRootNode(): PointCloudLayer | null {
    const { node } = this.state;
    if (node === undefined) return null;

    const subLayerProps = this.getSubLayerProps({ id: ROOT_KEY }) as PointCloudLayerProps;
    return new PointCloudLayer(subLayerProps, {
      data: {
        length: node.pointCount,
        attributes: {
          getPosition: { value: node.offsets, size: 3 },
          getColor: { value: node.colors, size: 3 },
        },
      },
      coordinateSystem: 'lnglat-offsets',
      coordinateOrigin: node.origin,
      pointSize: 2,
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
