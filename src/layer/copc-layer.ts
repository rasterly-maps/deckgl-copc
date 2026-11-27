import { CompositeLayer } from '@deck.gl/core';
import type { CompositeLayerProps, DefaultProps, Material, UpdateParameters } from '@deck.gl/core';
import { PointCloudLayer } from '@deck.gl/layers';
import type { PointCloudLayerProps } from '@deck.gl/layers';
import { Copc } from 'copc';
import { createLazPerf } from 'laz-perf';

import { decodeNode } from '../copc/decode.ts';
import { Hierarchy, ROOT_KEY } from '../copc/hierarchy.ts';
import { createCrs, projectPositions } from '../copc/project.ts';
import type { Crs } from '../copc/project.ts';

export type LngLatBounds = [[number, number], [number, number]]; // [[west, south], [east, north]]

interface _CopcLayerProps {
  url: string;
  lazPerfWasmUrl: string;
  onLoad?: ((info: { bounds: LngLatBounds }) => void) | null;
}

export type CopcLayerProps = _CopcLayerProps & CompositeLayerProps;

interface ProjectedNode {
  pointCount: number;
  origin: [number, number, number];
  offsets: Float32Array;
  colors: Uint8ClampedArray; // RGB
}

type CopcLayerState = { node?: ProjectedNode };

/** Draws a COPC file. For now: the root node only. */
export class CopcLayer extends CompositeLayer<Required<_CopcLayerProps>> {
  static override layerName = 'CopcLayer';
  static override defaultProps: DefaultProps<CopcLayerProps> = {
    onLoad: { type: 'function', value: null },
  };

  declare state: CopcLayerState;

  override updateState({ props, oldProps }: UpdateParameters<this>): void {
    if (props.url !== oldProps.url) void this._loadRoot(props.url, props.lazPerfWasmUrl);
  }

  private async _loadRoot(url: string, lazPerfWasmUrl: string): Promise<void> {
    const copc = await Copc.create(url);
    if (copc.wkt === undefined) throw new Error(`${url}: the file has no WKT`);
    const crs = createCrs(copc.wkt);
    this.props.onLoad?.({ bounds: lngLatBounds(crs, copc.header.min, copc.header.max) });

    const hierarchy = await Hierarchy.load(url, copc.info.rootHierarchyPage);
    const node = hierarchy.keyToNode.get(ROOT_KEY);
    if (node === undefined) throw new Error(`${url}: the file has no root node`);

    const lazPerf = await createLazPerf({ locateFile: () => lazPerfWasmUrl });
    const compressed = await Copc.loadCompressedPointDataBuffer(url, node);
    const { pointCount, positions, colors } = await decodeNode(copc, node, compressed, lazPerf);
    const { origin, offsets } = projectPositions(crs, positions);

    const colors8 = new Uint8ClampedArray(pointCount * 3).fill(255);
    if (colors !== null) colors.forEach((value, i) => (colors8[i] = value >> 8));

    this.setState({ node: { pointCount, origin, offsets, colors: colors8 } });
  }

  renderLayers(): PointCloudLayer | null {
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
