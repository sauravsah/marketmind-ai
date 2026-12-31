import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { STATIC_FILES, isPublicStaticPath } from '../server/static-files.mjs';

// dist/ is committed for hosts that deploy it as-is. It must be a fresh build
// of the source: run `npm run build` after changing any public file or js/.
async function files(directory) {
  const out = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) out.push(...await files(full));
    else out.push(full);
  }
  return out;
}

test('committed dist/ matches the source (run npm run build)', async () => {
  const stale = [];
  for (const file of STATIC_FILES) {
    const [source, built] = await Promise.all([readFile(file), readFile(join('dist', file)).catch(() => null)]);
    if (!built || !source.equals(built)) stale.push(file);
  }
  for (const file of await files('js')) {
    const built = await readFile(join('dist', file)).catch(() => null);
    if (!isPublicStaticPath(file)) {
      assert.equal(built, null, file);
      continue;
    }
    if (!built || !(await readFile(file)).equals(built)) stale.push(file);
  }
  for (const file of await files('dist/js')) {
    const source = relative('dist', file);
    if (!(await readFile(source).catch(() => null))) stale.push(`${source} (deleted from source)`);
  }
  assert.deepEqual(stale, [], `dist/ is stale for: ${stale.join(', ')}`);
});
