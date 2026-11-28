import type { NodeKey } from '../copc/hierarchy.ts';

/**
 * Loads nodes a few at a time, most important first. Each `request` replaces the queue; requests
 * already running finish. A node that fails to load isn't tried again. Loaded nodes are kept up to
 * `maxLoadedPoints`; past that, the nodes requested longest ago are dropped, but never one in the
 * latest request.
 */
export class Loader<T extends { pointCount: number }> {
  private readonly _loadNode: (key: NodeKey) => Promise<T>;
  private readonly _onNodeLoaded: (key: NodeKey) => void;
  private readonly _maxLoadedPoints: number;
  private readonly _maxRequests: number;
  // In the order the nodes were last requested, oldest first.
  private readonly _keyToLoadedNode = new Map<NodeKey, T>();
  private _loadedPointCount = 0;
  private readonly _loadingKeys = new Set<NodeKey>();
  private readonly _failedKeys = new Set<NodeKey>();
  private _queue: NodeKey[] = [];

  constructor(
    loadNode: (key: NodeKey) => Promise<T>,
    onNodeLoaded: (key: NodeKey) => void,
    maxLoadedPoints: number,
    maxRequests = 4,
  ) {
    this._loadNode = loadNode;
    this._onNodeLoaded = onNodeLoaded;
    this._maxLoadedPoints = maxLoadedPoints;
    this._maxRequests = maxRequests;
  }

  get keyToLoadedNode(): ReadonlyMap<NodeKey, T> {
    return this._keyToLoadedNode;
  }

  /** Queues the nodes that aren't loaded or loading yet, keeping the order of `keys`. */
  request(keys: NodeKey[]): void {
    for (const key of keys) {
      const node = this._keyToLoadedNode.get(key);
      if (node !== undefined) {
        this._keyToLoadedNode.delete(key);
        this._keyToLoadedNode.set(key, node);
      }
    }
    this._evict(new Set(keys));

    this._queue = keys.filter(
      (key) =>
        !this._keyToLoadedNode.has(key) &&
        !this._loadingKeys.has(key) &&
        !this._failedKeys.has(key),
    );
    this._startRequests();
  }

  private _evict(requestedKeys: Set<NodeKey>): void {
    for (const [key, node] of this._keyToLoadedNode) {
      if (this._loadedPointCount <= this._maxLoadedPoints) return;
      if (requestedKeys.has(key)) continue;
      this._keyToLoadedNode.delete(key);
      this._loadedPointCount -= node.pointCount;
    }
  }

  private _startRequests(): void {
    while (this._loadingKeys.size < this._maxRequests) {
      const key = this._queue.shift();
      if (key === undefined) return;
      void this._load(key);
    }
  }

  private async _load(key: NodeKey): Promise<void> {
    this._loadingKeys.add(key);
    try {
      const node = await this._loadNode(key);
      this._keyToLoadedNode.set(key, node);
      this._loadedPointCount += node.pointCount;
      this._onNodeLoaded(key);
    } catch (error) {
      this._failedKeys.add(key);
      console.error(`${key}: failed to load`, error);
    } finally {
      this._loadingKeys.delete(key);
      this._startRequests();
    }
  }
}
