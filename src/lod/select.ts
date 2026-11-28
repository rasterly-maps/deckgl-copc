import type { Viewport } from '@deck.gl/core';
import { Key, Step } from 'copc';
import type { Bounds, Point } from 'copc';

import { ROOT_KEY } from '../copc/hierarchy.ts';
import type { HierarchyNode, HierarchyPage, NodeKey } from '../copc/hierarchy.ts';

/** A node's box ([minX, minY, minZ, maxX, maxY, maxZ]) and point spacing, in deck's common space. */
export interface NodeGeometry {
  box: Bounds;
  spacing: number;
}

export interface SelectOptions {
  pointBudget: number;
  maxScreenSpaceError: number;
  maxNodes: number;
}

export const DEFAULT_SELECT_OPTIONS: SelectOptions = {
  pointBudget: 1_000_000,
  maxScreenSpaceError: 4,
  maxNodes: 150,
};

/** The nodes to draw, and the pending hierarchy pages the view needs, both most important first. */
export interface Selection {
  nodeKeys: NodeKey[];
  pageKeys: NodeKey[];
}

interface Candidate {
  key: NodeKey;
  node: HierarchyNode;
  screenSpaceError: number;
}

interface Plane {
  normal: { x: number; y: number; z: number };
  distance: number;
}

/**
 * Picks the nodes to draw in `viewport`, most important first. Walks down from the root, skips
 * nodes outside the view, and refines a node while its points land more than
 * `maxScreenSpaceError` pixels apart. The candidate whose points are furthest apart on screen goes
 * next, so the limits cut the least important nodes. Where the walk reaches a page in
 * `keyToPendingPage` that is in view, the page's key goes in `pageKeys` and its nodes are skipped.
 */
export function selectNodes(
  keyToNode: ReadonlyMap<NodeKey, HierarchyNode>,
  keyToPendingPage: ReadonlyMap<NodeKey, HierarchyPage>,
  getNodeGeometry: (key: NodeKey) => NodeGeometry,
  viewport: Viewport,
  options: SelectOptions = DEFAULT_SELECT_OPTIONS,
): Selection {
  const planes: Plane[] = Object.values(viewport.getFrustumPlanes());
  const [cameraX = 0, cameraY = 0, cameraZ = 0] = viewport.cameraPosition;
  const cameraPosition: Point = [cameraX, cameraY, cameraZ];
  // On-screen pixels per common unit, at one common unit from the camera.
  const focalPx = ((viewport.projectionMatrix[5] ?? 0) * viewport.height) / 2;

  // The next candidate is the last.
  const candidates: Candidate[] = [];
  const pageKeys: NodeKey[] = [];
  const push = (key: NodeKey) => {
    const node = keyToNode.get(key);
    if (node === undefined && !keyToPendingPage.has(key)) return;
    const geometry = getNodeGeometry(key);
    if (isOutside(geometry.box, planes)) return;
    // A page lists its own top node, so the node is missing until the page loads.
    if (node === undefined) {
      pageKeys.push(key);
      return;
    }

    const screenSpaceError = getScreenSpaceError(geometry, cameraPosition, focalPx);
    insertCandidate(candidates, { key, node, screenSpaceError });
  };

  const nodeKeys: NodeKey[] = [];
  let pointCount = 0;
  push(ROOT_KEY);
  for (let next = candidates.pop(); next !== undefined; next = candidates.pop()) {
    if (pointCount >= options.pointBudget || nodeKeys.length >= options.maxNodes) break;
    // An empty node has nothing to draw, but its children may have points.
    if (next.node.pointCount > 0) {
      nodeKeys.push(next.key);
      pointCount += next.node.pointCount;
    }
    if (next.screenSpaceError > options.maxScreenSpaceError) {
      for (const step of Step.list()) push(Key.toString(Key.step(next.key, step)));
    }
  }
  return { nodeKeys, pageKeys };
}

function insertCandidate(candidates: Candidate[], candidate: Candidate): void {
  let lo = 0;
  let hi = candidates.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((candidates[mid] as Candidate).screenSpaceError < candidate.screenSpaceError) lo = mid + 1;
    else hi = mid;
  }
  candidates.splice(lo, 0, candidate);
}

/**
 * True if the box is entirely outside one of the planes. Near the frustum's corners a box can be
 * outside without failing any one plane; that only costs a draw.
 */
function isOutside([minX, minY, minZ, maxX, maxY, maxZ]: Bounds, planes: Plane[]): boolean {
  return planes.some(({ normal, distance }) => {
    // The corner furthest into the view.
    const x = normal.x >= 0 ? minX : maxX;
    const y = normal.y >= 0 ? minY : maxY;
    const z = normal.z >= 0 ? minZ : maxZ;
    return normal.x * x + normal.y * y + normal.z * z > distance;
  });
}

/** How far apart the node's points land on screen, in pixels, where the node is nearest the camera. */
function getScreenSpaceError(
  { box, spacing }: NodeGeometry,
  cameraPosition: Point,
  focalPx: number,
): number {
  return (spacing * focalPx) / distanceToBox(cameraPosition, box);
}

function distanceToBox([x, y, z]: Point, [minX, minY, minZ, maxX, maxY, maxZ]: Bounds): number {
  const dx = Math.max(minX - x, 0, x - maxX);
  const dy = Math.max(minY - y, 0, y - maxY);
  const dz = Math.max(minZ - z, 0, z - maxZ);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
