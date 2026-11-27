import { Las } from 'copc';
import type { Copc } from 'copc';
import type { LazPerf } from 'laz-perf';

import type { HierarchyNode } from './hierarchy.ts';

export interface DecodedNode {
  pointCount: number;
  // float64 because float32 can't hold large coords. These never reach the GPU:
  // projection turns them into float32 offsets from a float64 origin per node.
  positions: Float64Array;
  colors: Uint16Array | null;
  intensities: Uint16Array;
  classifications: Uint8Array;
}

const DIMENSIONS = ['X', 'Y', 'Z', 'Red', 'Green', 'Blue', 'Intensity', 'Classification'];

/**
 * Decompresses a node's points with laz-perf and copies the fields we use into typed arrays.
 * `compressed` is the node's bytes, from `Copc.loadCompressedPointDataBuffer`.
 */
export async function decodeNode(
  copc: Copc,
  node: HierarchyNode,
  compressed: Uint8Array,
  lazPerf: LazPerf,
): Promise<DecodedNode> {
  const { header, eb } = copc;
  const buffer = await Las.PointData.decompressChunk(
    compressed,
    { ...header, pointCount: node.pointCount },
    lazPerf,
  );
  const view = Las.View.create(buffer, header, eb, DIMENSIONS);
  const { pointCount } = view;

  const [x, y, z] = [view.getter('X'), view.getter('Y'), view.getter('Z')];
  const positions = new Float64Array(pointCount * 3);
  for (let i = 0; i < pointCount; i++) {
    positions[i * 3] = x(i);
    positions[i * 3 + 1] = y(i);
    positions[i * 3 + 2] = z(i);
  }

  let colors: Uint16Array | null = null;
  if (view.dimensions.Red !== undefined) {
    const [r, g, b] = [view.getter('Red'), view.getter('Green'), view.getter('Blue')];
    colors = new Uint16Array(pointCount * 3);
    for (let i = 0; i < pointCount; i++) {
      colors[i * 3] = r(i);
      colors[i * 3 + 1] = g(i);
      colors[i * 3 + 2] = b(i);
    }
  }

  const intensity = view.getter('Intensity');
  const classification = view.getter('Classification');
  const intensities = new Uint16Array(pointCount);
  const classifications = new Uint8Array(pointCount);
  for (let i = 0; i < pointCount; i++) {
    intensities[i] = intensity(i);
    classifications[i] = classification(i);
  }

  return { pointCount, positions, colors, intensities, classifications };
}
