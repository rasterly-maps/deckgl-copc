// Loads every hierarchy page of a COPC file and prints what it found.
// Usage: pnpm load-hierarchy <url>
import { Copc } from 'copc';

import { Hierarchy } from '../src/copc/hierarchy.ts';

const url = process.argv[2];
if (url === undefined) {
  console.error('Usage: pnpm load-hierarchy <url>');
  process.exit(1);
}

const copc = await Copc.create(url);

const start = performance.now();
const hierarchy = await Hierarchy.load(url, copc.info.rootHierarchyPage);
while (hierarchy.keyToPendingPage.size > 0) {
  const keys = [...hierarchy.keyToPendingPage.keys()];
  await Promise.all(keys.map((key) => hierarchy.loadPage(key)));
}
const ms = performance.now() - start;

let points = 0;
for (const node of hierarchy.keyToNode.values()) {
  points += node.pointCount;
}

console.log(`nodes   ${String(hierarchy.keyToNode.size)}`);
console.log(`pages   ${String(hierarchy.loadedPageCount)}`);
console.log(`points  ${String(points)} (header: ${String(copc.header.pointCount)})`);
console.log(`time    ${ms.toFixed(0)} ms`);
