// Decodes nodes off the main thread, for `DecodePool`.
import { expose, transfer } from 'comlink';
import type { Copc } from 'copc';
// The default (web) build refuses to run in a worker.
import { createLazPerf } from 'laz-perf/lib/worker/index.js';
import type { LazPerf } from 'laz-perf';

import { decodeNode } from './decode.ts';
import type { DecodedNode } from './decode.ts';
import type { HierarchyNode } from './hierarchy.ts';

let lazPerf: Promise<LazPerf> | undefined;

const decodeWorker = {
  async decode(
    lazPerfWasmUrl: string,
    copc: Copc,
    node: HierarchyNode,
    compressed: Uint8Array,
  ): Promise<DecodedNode> {
    lazPerf ??= createLazPerf({ locateFile: () => lazPerfWasmUrl });
    const decoded = await decodeNode(copc, node, compressed, await lazPerf);
    // Moved to the main thread, not copied.
    const { positions, colors, intensities, classifications } = decoded;
    const buffers = [positions.buffer, intensities.buffer, classifications.buffer];
    if (colors !== null) buffers.push(colors.buffer);
    return transfer(decoded, buffers);
  },
};

export type DecodeWorker = typeof decodeWorker;

expose(decodeWorker);
