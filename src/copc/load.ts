import { Copc } from 'copc';
import type { LazPerf } from 'laz-perf';

import { decodeNode } from './decode.ts';
import type { Hierarchy, NodeKey } from './hierarchy.ts';
import { projectPositions } from './project.ts';
import type { Crs } from './project.ts';

/** A node's points, ready to draw. Elevation is `origin[2]` plus the z offset, in metres. */
export interface LoadedNode {
  pointCount: number;
  origin: [number, number, number];
  offsets: Float32Array;
  rgb: Uint8ClampedArray | null;
  intensities: Uint16Array;
  classifications: Uint8Array;
}

/** Fetches, decodes and projects a node's points. */
export async function loadNode(
  url: string,
  copc: Copc,
  crs: Crs,
  hierarchy: Hierarchy,
  lazPerf: LazPerf,
  key: NodeKey,
): Promise<LoadedNode> {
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
