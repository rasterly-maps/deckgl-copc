import { Copc } from 'copc';
import type { Hierarchy as CopcHierarchy } from 'copc';

export type NodeKey = string; // D-X-Y-Z

/** Where a node's compressed points are in the file, and how many there are. */
export type HierarchyNode = CopcHierarchy.Node;

/** Where a hierarchy page is in the file. */
export type HierarchyPage = CopcHierarchy.Page;

export const ROOT_KEY: NodeKey = '0-0-0-0';

/**
 * The COPC hierarchy loaded so far. It starts with the root page; other pages load on demand with
 * `loadPage`. A page is filed under the key of the node at the top of its subtree, and that node
 * itself is listed inside the page. Nothing is ever removed.
 */
export class Hierarchy {
  readonly url: string;
  private readonly _keyToNode = new Map<NodeKey, HierarchyNode>();
  private readonly _keyToPendingPage = new Map<NodeKey, HierarchyPage>();
  private _loadedPageCount = 0;

  private constructor(url: string, rootPage: HierarchyPage) {
    this.url = url;
    this._keyToPendingPage.set(ROOT_KEY, rootPage);
  }

  /** Loads the root hierarchy page. `rootPage` is `copc.info.rootHierarchyPage`. */
  static async load(url: string, rootPage: HierarchyPage): Promise<Hierarchy> {
    const hierarchy = new Hierarchy(url, rootPage);
    await hierarchy.loadPage(ROOT_KEY);
    return hierarchy;
  }

  get keyToNode(): ReadonlyMap<NodeKey, HierarchyNode> {
    return this._keyToNode;
  }

  /** Pages that are known about but not loaded yet, by the key of their subtree's top node. */
  get keyToPendingPage(): ReadonlyMap<NodeKey, HierarchyPage> {
    return this._keyToPendingPage;
  }

  get loadedPageCount(): number {
    return this._loadedPageCount;
  }

  /**
   * Loads the pending page at `key` and adds its nodes and the pages it points to. Does nothing if
   * no page is pending there, including when it has already loaded.
   */
  async loadPage(key: NodeKey): Promise<void> {
    const page = this._keyToPendingPage.get(key);
    if (page === undefined) return;

    const subtree = await Copc.loadHierarchyPage(this.url, page);

    // A second call for the same page may have finished while this one was waiting.
    if (!this._keyToPendingPage.delete(key)) return;

    this._loadedPageCount++;
    for (const [nodeKey, node] of Object.entries(subtree.nodes)) {
      if (node !== undefined) this._keyToNode.set(nodeKey, node);
    }
    for (const [pageKey, childPage] of Object.entries(subtree.pages)) {
      if (childPage !== undefined) this._keyToPendingPage.set(pageKey, childPage);
    }
  }
}
