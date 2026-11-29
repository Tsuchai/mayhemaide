import { cpSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assetPairs = [
  ['src/renderer/desktop/index.html', 'dist/renderer/desktop/index.html'],
  ['src/renderer/desktop/styles.css', 'dist/renderer/desktop/styles.css'],
  ['src/renderer/overlay/index.html', 'dist/renderer/overlay/index.html'],
  ['src/renderer/overlay/styles.css', 'dist/renderer/overlay/styles.css']
];

for (const [srcRel, destRel] of assetPairs) {
  const dest = resolve(root, destRel);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(resolve(root, srcRel), dest);
}
