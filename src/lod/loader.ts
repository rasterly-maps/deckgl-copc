import type { NodeKey } from '../copc/hierarchy.ts';

/**
 * Loads nodes a few at a time, most important first. Each `request` replaces the queue; requests
 * already running finish. Loaded nodes are kept, and a node that fails to load isn't tried again.
 */
export class Loader<T> {
  private readonly _loadNode: (key: NodeKey) => Promise<T>;
  private readonly _onNodeLoaded: (key: NodeKey) => void;
  private readonly _maxRequests: number;
  private readonly _keyToLoadedNode = new Map<NodeKey, T>();
  private readonly _loadingKeys = new Set<NodeKey>();
  private readonly _failedKeys = new Set<NodeKey>();
  private _queue: NodeKey[] = [];

  constructor(
    loadNode: (key: NodeKey) => Promise<T>,
    onNodeLoaded: (key: NodeKey) => void,
    maxRequests = 4,
  ) {
    this._loadNode = loadNode;
    this._onNodeLoaded = onNodeLoaded;
    this._maxRequests = maxRequests;
  }

  get keyToLoadedNode(): ReadonlyMap<NodeKey, T> {
    return this._keyToLoadedNode;
  }

  /** Queues the nodes that aren't loaded or loading yet, keeping the order of `keys`. */
  request(keys: NodeKey[]): void {
    this._queue = keys.filter(
      (key) =>
        !this._keyToLoadedNode.has(key) &&
        !this._loadingKeys.has(key) &&
        !this._failedKeys.has(key),
    );
    this._startRequests();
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
      this._keyToLoadedNode.set(key, await this._loadNode(key));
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
