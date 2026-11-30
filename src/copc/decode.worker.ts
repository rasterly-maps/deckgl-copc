// Decodes nodes off the main thread, for `DecodePool`.
import { expose, transfer } from 'comlink';
import type { Copc } from 'copc';
// The default (web) build refuses to run in a worker.
import { createLazPerf } from 'laz-perf/lib/worker/index.js';

import { decodeNode } from './decode.ts';
import type { DecodedNode } from './decode.ts';
import type { HierarchyNode } from './hierarchy.ts';
import { LAZ_PERF_WASM_BASE64 } from './laz-perf-wasm.gen.ts';

const wasmBinary = Uint8Array.from(atob(LAZ_PERF_WASM_BASE64), (c) => c.charCodeAt(0)).buffer;
const lazPerf = createLazPerf({ wasmBinary });

const decodeWorker = {
  async decode(copc: Copc, node: HierarchyNode, compressed: Uint8Array): Promise<DecodedNode> {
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
