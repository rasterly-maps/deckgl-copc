import { Copc } from 'copc';

import type { DecodePool } from './decode-pool.ts';
import type { Hierarchy, NodeKey } from './hierarchy.ts';

/** A node's points, ready to draw. Elevation is `origin[2]` plus the z offset, in metres. */
export interface LoadedNode {
  pointCount: number;
  origin: [number, number, number];
  offsets: Float32Array;
  rgb: Uint8ClampedArray | null;
  intensities: Uint16Array;
  classifications: Uint8Array;
}

/** Fetches a node's points, and decodes and projects them in a worker. */
export async function loadNode(
  url: string,
  copc: Copc,
  hierarchy: Hierarchy,
  decodePool: DecodePool,
  key: NodeKey,
): Promise<LoadedNode> {
  const node = hierarchy.keyToNode.get(key);
  if (node === undefined) {
    throw new Error(`${key}: no such node`);
  }

  const compressed = await Copc.loadCompressedPointDataBuffer(url, node);
  const projected = await decodePool.decode(copc, node, compressed);
  const { pointCount, origin, offsets, colors, intensities, classifications } = projected;
  const rgb = colors === null ? null : Uint8ClampedArray.from(colors, (value) => value >> 8);

  return { pointCount, origin, offsets, rgb, intensities, classifications };
}
