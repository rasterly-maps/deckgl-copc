import type { NodeKey } from '../copc/hierarchy.ts';
import type { LoadedNode } from '../copc/load.ts';

/** The point under the pointer: a picked `CopcLayer`'s `info.object`. */
export interface PickedPoint {
  key: NodeKey; // the node it's in
  position: [number, number, number]; // longitude, latitude, elevation in metres (no offset)
  intensity: number;
  classification: number;
  rgb: [number, number, number] | null;
}

/** Point `index` of a loaded node. */
export function pickPoint(key: NodeKey, node: LoadedNode, index: number): PickedPoint {
  const { origin, offsets, rgb, intensities, classifications } = node;
  const [x = 0, y = 0, z = 0] = offsets.subarray(index * 3, index * 3 + 3);
  let color: PickedPoint['rgb'] = null;
  if (rgb !== null) {
    const [r = 0, g = 0, b = 0] = rgb.subarray(index * 3, index * 3 + 3);
    color = [r, g, b];
  }
  return {
    key,
    position: [origin[0] + x, origin[1] + y, origin[2] + z],
    intensity: intensities[index] ?? 0,
    classification: classifications[index] ?? 0,
    rgb: color,
  };
}
