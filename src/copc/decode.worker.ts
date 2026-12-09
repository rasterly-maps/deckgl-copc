// Decodes and projects nodes off the main thread, for `DecodePool`.
import { expose, transfer } from 'comlink';
// The default (web) build refuses to run in a worker.
import { createLazPerf } from 'laz-perf/lib/worker/index.js';

import { decodeNode } from './decode.ts';
import type { DecodeWorker, ProjectedNode } from './decode-pool.ts';
import { LAZ_PERF_WASM_BASE64 } from './laz-perf-wasm.gen.js';
import { createCrs, projectPositions } from './project.ts';
import type { Crs } from './project.ts';

const wasmBinary = Uint8Array.from(atob(LAZ_PERF_WASM_BASE64), (c) => c.charCodeAt(0)).buffer;
const lazPerf = createLazPerf({ wasmBinary });

let crs: Crs | undefined;

const decodeWorker: DecodeWorker = {
  async decode(copc, node, compressed) {
    if (copc.wkt === undefined) {
      throw new Error('the file has no WKT');
    }
    crs ??= createCrs(copc.wkt);
    const { positions, ...decoded } = await decodeNode(copc, node, compressed, await lazPerf);
    const projected: ProjectedNode = { ...decoded, ...projectPositions(crs, positions) };

    // Moved to the main thread, not copied.
    const { offsets, colors, intensities, classifications } = projected;
    const buffers = [offsets.buffer, intensities.buffer, classifications.buffer];
    if (colors !== null) buffers.push(colors.buffer);
    return transfer(projected, buffers);
  },
};

expose(decodeWorker);
