import { WebMercatorViewport } from '@deck.gl/core';
import { Bounds, Key } from 'copc';
import { describe, expect, it } from 'vitest';

import type { HierarchyNode, HierarchyPage, NodeKey } from '../copc/hierarchy.ts';
import { DEFAULT_SELECT_OPTIONS, selectNodes } from './select.ts';
import type { NodeGeometry, Selection } from './select.ts';

const viewportAt = (zoom: number, pitch = 0) =>
  new WebMercatorViewport({ width: 800, height: 600, longitude: 0, latitude: 0, zoom, pitch });

// A flat square one common unit across, centred on the view (lng 0, lat 0 is [256, 256]), so it
// is 2^zoom pixels across. The root's points are 1/50 apart: 10.24 px at zoom 9.
const [CX, CY] = viewportAt(0).projectFlat([0, 0]);
const CUBE: Bounds = [CX - 0.5, CY - 0.5, 0, CX + 0.5, CY + 0.5, 0.01];
const ROOT_SPACING = 1 / 50;

const getNodeGeometry = (key: NodeKey): NodeGeometry => {
  const parsed = Key.parse(key);
  return { box: Bounds.stepTo(CUBE, parsed), spacing: ROOT_SPACING / 2 ** parsed[0] };
};

const depthOf = (key: NodeKey) => Key.parse(key)[0];

/** True if `key` is `top` or below it. */
function isUnder(key: NodeKey, top: NodeKey): boolean {
  const [d, x, y, z] = Key.parse(key);
  const [topD, topX, topY, topZ] = Key.parse(top);
  const shift = d - topD;
  return shift >= 0 && x >> shift === topX && y >> shift === topY && z >> shift === topZ;
}

/** Every node down to `maxDepth` (z = 0 only, as the data is flat), each with 1000 points. */
function quadtree(maxDepth: number): Map<NodeKey, HierarchyNode> {
  const keyToNode = new Map<NodeKey, HierarchyNode>();
  for (let d = 0; d <= maxDepth; d++) {
    for (let x = 0; x < 2 ** d; x++) {
      for (let y = 0; y < 2 ** d; y++) {
        keyToNode.set([d, x, y, 0].join('-'), {
          pointCount: 1000,
          pointDataOffset: 0,
          pointDataLength: 0,
        });
      }
    }
  }
  return keyToNode;
}

const keyToNode = quadtree(6);
const noPages = new Map<NodeKey, HierarchyPage>();

describe('selectNodes', () => {
  it('selects only the root when its points are close enough on screen', () => {
    // Zoom 6: the root's points are 1.28 px apart.
    const { nodeKeys } = selectNodes(keyToNode, noPages, getNodeGeometry, viewportAt(6));
    expect(nodeKeys).toEqual(['0-0-0-0']);
  });

  it('refines while points are more than maxScreenSpaceError apart', () => {
    // Zoom 9: 10.24 px at depth 0, 5.12 px at depth 1 and 2.56 px at depth 2, so depths 0 to 2.
    const selected = selectNodes(keyToNode, noPages, getNodeGeometry, viewportAt(9)).nodeKeys;
    expect(selected).toHaveLength(1 + 4 + 16);
    expect(selected[0]).toBe('0-0-0-0');
    expect(Math.max(...selected.map(depthOf))).toBe(2);
  });

  it('skips nodes outside the view', () => {
    // Zoom 11: the view covers the middle of the square, and refines down to depth 4.
    const viewport = viewportAt(11);
    const [west, south, east, north] = viewport.getBounds();
    const [minX, minY] = viewport.projectFlat([west, south]);
    const [maxX, maxY] = viewport.projectFlat([east, north]);
    const inView = (key: NodeKey) => {
      const [x0, y0, , x1, y1] = getNodeGeometry(key).box;
      return x0 < maxX && x1 > minX && y0 < maxY && y1 > minY;
    };

    const depth4 = selectNodes(keyToNode, noPages, getNodeGeometry, viewport).nodeKeys.filter(
      (key) => depthOf(key) === 4,
    );
    const expected = [...keyToNode.keys()].filter((key) => depthOf(key) === 4 && inView(key));
    expect(expected.length).toBeLessThan(256);
    expect(depth4.sort()).toEqual(expected.sort());
  });

  it('refines nodes near the camera further than nodes far away', () => {
    // Pitched, the camera is south of the square looking north. At zoom 10.6, depth 3's points
    // are 3.9 px apart at the centre of the view: under the limit, but not by much.
    const selected = selectNodes(
      keyToNode,
      noPages,
      getNodeGeometry,
      viewportAt(10.6, 60),
    ).nodeKeys;
    const maxDepth = (keys: NodeKey[]) => Math.max(...keys.map(depthOf));
    const isSouth = (key: NodeKey) => getNodeGeometry(key).box[4] <= CY;
    expect(maxDepth(selected.filter(isSouth))).toBeGreaterThan(
      maxDepth(selected.filter((key) => !isSouth(key))),
    );
  });

  it('stops at the point budget, keeping the most important nodes', () => {
    const options = { ...DEFAULT_SELECT_OPTIONS, pointBudget: 2500 };
    const selected = selectNodes(
      keyToNode,
      noPages,
      getNodeGeometry,
      viewportAt(9),
      options,
    ).nodeKeys;
    // Nodes are taken while fewer than 2500 points are selected: three nodes of 1000.
    expect(selected).toHaveLength(3);
    expect(selected[0]).toBe('0-0-0-0');
    expect(selected.slice(1).map(depthOf)).toEqual([1, 1]);
  });

  it('keeps refining a node refined last time until its error drops below the limit / 1.5', () => {
    // Depth 1's points are 3.62 px apart at zoom 8.5 and 2.56 px at zoom 8: both under 4, but
    // only zoom 8 is under 4 / 1.5.
    const select = (zoom: number, previous?: Selection) =>
      selectNodes(keyToNode, noPages, getNodeGeometry, viewportAt(zoom), undefined, previous);
    const atZoom9 = select(9);
    expect(atZoom9.refinedKeys.map(depthOf)).toEqual([0, 1, 1, 1, 1]);

    expect(select(8.5).nodeKeys).toHaveLength(1 + 4);
    expect(select(8.5, atZoom9).nodeKeys).toHaveLength(1 + 4 + 16);
    expect(select(8, atZoom9).nodeKeys).toHaveLength(1 + 4);
  });

  it('keeps the nodes selected last time in a near tie at the point budget', () => {
    // At zoom 9 the four depth-1 nodes are equally important, and the budget takes two.
    const options = { ...DEFAULT_SELECT_OPTIONS, pointBudget: 2500 };
    const select = (previous?: Selection) =>
      selectNodes(keyToNode, noPages, getNodeGeometry, viewportAt(9), options, previous).nodeKeys;
    const first = select();
    const others = ['1-0-0-0', '1-0-1-0', '1-1-0-0', '1-1-1-0'].filter(
      (key) => !first.includes(key),
    );
    const previous = { nodeKeys: ['0-0-0-0', ...others], pageKeys: [], refinedKeys: ['0-0-0-0'] };

    expect(select(previous)).toEqual(['0-0-0-0', ...others]);
  });

  it('stops at maxNodes', () => {
    const options = { ...DEFAULT_SELECT_OPTIONS, maxNodes: 5 };
    const { nodeKeys } = selectNodes(keyToNode, noPages, getNodeGeometry, viewportAt(9), options);
    expect(nodeKeys).toHaveLength(5);
  });

  it('skips empty nodes but refines through them', () => {
    const withEmptyRoot = new Map(keyToNode);
    withEmptyRoot.set('0-0-0-0', { pointCount: 0, pointDataOffset: 0, pointDataLength: 0 });
    const selected = selectNodes(withEmptyRoot, noPages, getNodeGeometry, viewportAt(9)).nodeKeys;
    expect(selected).not.toContain('0-0-0-0');
    expect(selected).toHaveLength(4 + 16);
  });

  it('reports pending pages in view instead of their nodes', () => {
    // Zoom 11 refines down to depth 4. '2-1-1-0' is in view; '2-0-0-0', in a corner, isn't.
    const pageKeys = ['2-1-1-0', '2-0-0-0'];
    const isInPage = (key: NodeKey) => pageKeys.some((pageKey) => isUnder(key, pageKey));
    const withPages = new Map([...keyToNode].filter(([key]) => !isInPage(key)));
    const keyToPendingPage = new Map(
      pageKeys.map((key) => [key, { pageOffset: 0, pageLength: 0 }] as const),
    );

    const selection = selectNodes(withPages, keyToPendingPage, getNodeGeometry, viewportAt(11));
    expect(selection.pageKeys).toEqual(['2-1-1-0']);
    expect(Math.max(...selection.nodeKeys.map(depthOf))).toBe(4);
  });
});
