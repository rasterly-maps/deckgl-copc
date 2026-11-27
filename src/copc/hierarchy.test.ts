import { Copc } from 'copc';
import type { Hierarchy as CopcHierarchy } from 'copc';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { Hierarchy, ROOT_KEY } from './hierarchy.ts';
import type { HierarchyPage } from './hierarchy.ts';

vi.mock('copc', () => ({ Copc: { loadHierarchyPage: vi.fn() } }));
const loadHierarchyPage = vi.mocked(Copc.loadHierarchyPage);

const node = (pointCount: number) => ({ pointCount, pointDataOffset: 0, pointDataLength: 0 });

/**
 * A file with two pages. The root page has two nodes and points to the page for 1-1-0-0. That page
 * has node 1-1-0-0 itself and one of its children.
 */
const rootPage: HierarchyPage = { pageOffset: 0, pageLength: 1 };
const childPage: HierarchyPage = { pageOffset: 1, pageLength: 1 };
const pageToSubtree = new Map<HierarchyPage, CopcHierarchy.Subtree>([
  [
    rootPage,
    { nodes: { '0-0-0-0': node(10), '1-0-0-0': node(20) }, pages: { '1-1-0-0': childPage } },
  ],
  [childPage, { nodes: { '1-1-0-0': node(30), '2-2-0-0': node(40) }, pages: {} }],
]);

beforeEach(() => {
  loadHierarchyPage.mockReset().mockImplementation((_url, page) => {
    const subtree = pageToSubtree.get(page);
    if (subtree === undefined) throw new Error('unknown page');
    return Promise.resolve(subtree);
  });
});

describe('Hierarchy', () => {
  test('load reads only the root page', async () => {
    const hierarchy = await Hierarchy.load('url', rootPage);

    expect(loadHierarchyPage).toHaveBeenCalledTimes(1);
    expect(hierarchy.loadedPageCount).toBe(1);
    expect([...hierarchy.keyToNode.keys()]).toEqual(['0-0-0-0', '1-0-0-0']);
    expect([...hierarchy.keyToPendingPage.keys()]).toEqual(['1-1-0-0']);
  });

  test('loadPage adds the page top node and its subtree', async () => {
    const hierarchy = await Hierarchy.load('url', rootPage);
    await hierarchy.loadPage('1-1-0-0');

    expect(hierarchy.loadedPageCount).toBe(2);
    expect(hierarchy.keyToPendingPage.size).toBe(0);
    expect(hierarchy.keyToNode.get('1-1-0-0')?.pointCount).toBe(30);
    expect(hierarchy.keyToNode.get('2-2-0-0')?.pointCount).toBe(40);
  });

  test('loadPage does nothing for a key with no pending page', async () => {
    const hierarchy = await Hierarchy.load('url', rootPage);
    await hierarchy.loadPage('1-0-0-0');
    await hierarchy.loadPage(ROOT_KEY);

    expect(loadHierarchyPage).toHaveBeenCalledTimes(1);
    expect(hierarchy.loadedPageCount).toBe(1);
  });

  test('concurrent loads of one page add it once', async () => {
    const hierarchy = await Hierarchy.load('url', rootPage);
    await Promise.all([hierarchy.loadPage('1-1-0-0'), hierarchy.loadPage('1-1-0-0')]);

    expect(hierarchy.loadedPageCount).toBe(2);
    expect(hierarchy.keyToNode.size).toBe(4);
  });
});
