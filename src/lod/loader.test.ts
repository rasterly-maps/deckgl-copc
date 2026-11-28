import { describe, expect, it, vi } from 'vitest';

import type { NodeKey } from '../copc/hierarchy.ts';
import { Loader } from './loader.ts';

interface TestNode {
  key: NodeKey;
  pointCount: number;
}

/** A loader whose requests stay pending until the test settles them. Each node has one point. */
function createLoader(maxLoadedPoints = Infinity) {
  const requestedKeys: NodeKey[] = [];
  const loadedKeys: NodeKey[] = [];
  const keyToSettle = new Map<NodeKey, { resolve: (node: TestNode) => void; reject: () => void }>();
  const loader = new Loader<TestNode>(
    (key) => {
      requestedKeys.push(key);
      return new Promise((resolve, reject) => keyToSettle.set(key, { resolve, reject }));
    },
    (key) => loadedKeys.push(key),
    maxLoadedPoints,
  );

  // Lets the loader's promise callbacks run.
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
  const finish = (key: NodeKey) => {
    keyToSettle.get(key)?.resolve({ key, pointCount: 1 });
    return settled();
  };
  const fail = (key: NodeKey) => {
    keyToSettle.get(key)?.reject();
    return settled();
  };
  const loadedNodeKeys = () => [...loader.keyToLoadedNode.keys()];
  return { loader, requestedKeys, loadedKeys, finish, fail, loadedNodeKeys };
}

describe('Loader', () => {
  it('runs at most 6 requests, most important first', () => {
    const { loader, requestedKeys } = createLoader();
    loader.request(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);

    expect(requestedKeys).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('keeps a loaded node and starts the next request', async () => {
    const { loader, requestedKeys, loadedKeys, finish } = createLoader();
    loader.request(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    await finish('b');

    expect(loader.keyToLoadedNode.get('b')).toEqual({ key: 'b', pointCount: 1 });
    expect(loadedKeys).toEqual(['b']);
    expect(requestedKeys).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  });

  it('drops queued nodes that are no longer requested, but finishes running ones', async () => {
    const { loader, requestedKeys, finish } = createLoader();
    loader.request(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    loader.request(['h', 'a']);
    await finish('c');

    expect(loader.keyToLoadedNode.has('c')).toBe(true);
    expect(requestedKeys).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'h']);
  });

  it('never requests a node twice', async () => {
    const { loader, requestedKeys, finish } = createLoader();
    loader.request(['a', 'b']);
    loader.request(['a', 'b']);
    await finish('a');
    loader.request(['a', 'b', 'c']);

    expect(requestedKeys).toEqual(['a', 'b', 'c']);
  });

  it("doesn't retry a node that failed", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { loader, requestedKeys, loadedKeys, fail } = createLoader();
    loader.request(['a']);
    await fail('a');
    loader.request(['a']);

    expect(requestedKeys).toEqual(['a']);
    expect(loadedKeys).toEqual([]);
    expect(loader.keyToLoadedNode.has('a')).toBe(false);
  });

  it('drops the nodes requested longest ago once over maxLoadedPoints', async () => {
    const { loader, finish, loadedNodeKeys } = createLoader(2);
    loader.request(['a', 'b', 'c']);
    await finish('a');
    await finish('b');
    await finish('c');
    // 'a' loaded first, but was requested last.
    loader.request(['a']);

    expect(loadedNodeKeys()).toEqual(['c', 'a']);
  });

  it('never drops a requested node', async () => {
    const { loader, finish, loadedNodeKeys } = createLoader(1);
    loader.request(['a', 'b']);
    await finish('a');
    await finish('b');
    loader.request(['a', 'b']);

    expect(loadedNodeKeys()).toEqual(['a', 'b']);
  });

  it('loads a dropped node again when it is requested', async () => {
    const { loader, requestedKeys, finish, loadedNodeKeys } = createLoader(1);
    loader.request(['a']);
    await finish('a');
    loader.request(['b']);
    await finish('b');
    loader.request(['b']);
    expect(loadedNodeKeys()).toEqual(['b']);

    loader.request(['a']);
    expect(requestedKeys).toEqual(['a', 'b', 'a']);
  });

  it('applies a new maxLoadedPoints on the next request', async () => {
    const { loader, finish, loadedNodeKeys } = createLoader(2);
    loader.request(['a', 'b']);
    await finish('a');
    await finish('b');
    loader.maxLoadedPoints = 1;
    loader.request(['b']);

    expect(loadedNodeKeys()).toEqual(['b']);
  });
});
