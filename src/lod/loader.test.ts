import { describe, expect, it, vi } from 'vitest';

import type { NodeKey } from '../copc/hierarchy.ts';
import { Loader } from './loader.ts';

/** A loader whose requests stay pending until the test settles them. */
function createLoader() {
  const requestedKeys: NodeKey[] = [];
  const loadedKeys: NodeKey[] = [];
  const keyToSettle = new Map<NodeKey, { resolve: (node: string) => void; reject: () => void }>();
  const loader = new Loader<string>(
    (key) => {
      requestedKeys.push(key);
      return new Promise((resolve, reject) => keyToSettle.set(key, { resolve, reject }));
    },
    (key) => loadedKeys.push(key),
  );

  // Lets the loader's promise callbacks run.
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
  const finish = (key: NodeKey) => {
    keyToSettle.get(key)?.resolve(`node ${key}`);
    return settled();
  };
  const fail = (key: NodeKey) => {
    keyToSettle.get(key)?.reject();
    return settled();
  };
  return { loader, requestedKeys, loadedKeys, finish, fail };
}

describe('Loader', () => {
  it('runs at most 4 requests, most important first', () => {
    const { loader, requestedKeys } = createLoader();
    loader.request(['a', 'b', 'c', 'd', 'e', 'f']);

    expect(requestedKeys).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps a loaded node and starts the next request', async () => {
    const { loader, requestedKeys, loadedKeys, finish } = createLoader();
    loader.request(['a', 'b', 'c', 'd', 'e', 'f']);
    await finish('b');

    expect(loader.keyToLoadedNode.get('b')).toBe('node b');
    expect(loadedKeys).toEqual(['b']);
    expect(requestedKeys).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('drops queued nodes that are no longer requested, but finishes running ones', async () => {
    const { loader, requestedKeys, finish } = createLoader();
    loader.request(['a', 'b', 'c', 'd', 'e', 'f']);
    loader.request(['f', 'a']);
    await finish('c');

    expect(loader.keyToLoadedNode.get('c')).toBe('node c');
    expect(requestedKeys).toEqual(['a', 'b', 'c', 'd', 'f']);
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
});
