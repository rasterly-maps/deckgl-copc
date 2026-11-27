// Fetches and decodes one COPC node, and prints how long each step takes.
// Usage: pnpm decode-node <url> <key>
import { Copc } from 'copc';
import { createLazPerf } from 'laz-perf';

import { decodeNode } from '../src/copc/decode.ts';
import { Hierarchy } from '../src/copc/hierarchy.ts';

const args = process.argv.slice(2);
const [url, key] = args;
if (url === undefined || key === undefined || args.length > 2) {
  console.error('Usage: pnpm decode-node <url> <key>');
  process.exit(1);
}

const copc = await Copc.create(url);
const hierarchy = await Hierarchy.load(url, copc.info.rootHierarchyPage);

// The node may be in a page that hasn't loaded yet: load pages a level at a time until it is found.
while (!hierarchy.keyToNode.has(key) && hierarchy.keyToPendingPage.size > 0) {
  const pageKeys = [...hierarchy.keyToPendingPage.keys()];
  await Promise.all(pageKeys.map((pageKey) => hierarchy.loadPage(pageKey)));
}
const node = hierarchy.keyToNode.get(key);
if (node === undefined) {
  console.error(`${key}: no such node`);
  process.exit(1);
}

let start = performance.now();
const lazPerf = await createLazPerf();
const startupMs = performance.now() - start;

start = performance.now();
const compressed = await Copc.loadCompressedPointDataBuffer(url, node);
const fetchMs = performance.now() - start;

start = performance.now();
const { pointCount } = await decodeNode(copc, node, compressed, lazPerf);
const decodeMs = performance.now() - start;

console.log(`key:             ${key}`);
console.log(`points:          ${String(pointCount)}`);
console.log(`laz-perf start:  ${startupMs.toFixed(0)} ms`);
console.log(`fetch:           ${fetchMs.toFixed(0)} ms`);
console.log(`decode:          ${decodeMs.toFixed(1)} ms`);
console.log(`decode/point:    ${((decodeMs * 1000) / pointCount).toFixed(2)} µs`);
