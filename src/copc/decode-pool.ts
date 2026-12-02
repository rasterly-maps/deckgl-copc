import { wrap } from 'comlink';
import type { Remote } from 'comlink';
import type { Copc } from 'copc';

import type { DecodedNode } from './decode.ts';
import type { HierarchyNode } from './hierarchy.ts';

/** What `decode.worker.ts` exposes. Declared here, as the build bundles the worker separately. */
export interface DecodeWorker {
  decode(copc: Copc, node: HierarchyNode, compressed: Uint8Array): Promise<DecodedNode>;
}

interface PoolWorker {
  worker: Worker;
  remote: Remote<DecodeWorker>;
  decodingCount: number;
}

/** Decodes nodes in web workers, each in the least busy one. */
export class DecodePool {
  private readonly _workers: PoolWorker[];

  constructor() {
    // One core stays free for the main thread. The loader runs at most 6 requests anyway. Read here
    // rather than on import, so that importing the package works without `navigator` (Node 20).
    const workerCount = Math.max(1, Math.min(navigator.hardwareConcurrency - 1, 4));
    this._workers = Array.from({ length: workerCount }, () => {
      const worker = new Worker(new URL('./decode.worker.js', import.meta.url), {
        type: 'module',
      });
      return { worker, remote: wrap<DecodeWorker>(worker), decodingCount: 0 };
    });
  }

  async decode(copc: Copc, node: HierarchyNode, compressed: Uint8Array): Promise<DecodedNode> {
    const poolWorker = this._workers.reduce((a, b) => (b.decodingCount < a.decodingCount ? b : a));
    poolWorker.decodingCount++;
    try {
      return await poolWorker.remote.decode(copc, node, compressed);
    } finally {
      poolWorker.decodingCount--;
    }
  }

  /** Stops the workers. Decodes still running never settle. */
  terminate(): void {
    for (const { worker } of this._workers) worker.terminate();
  }
}
