import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATIC_FILES, isPublicStaticPath } from '../server/static-files.mjs';

// Builds dist/ from source.
//   node scripts/build-worker.mjs                 static site + dist/server worker bundle
//   node scripts/build-worker.mjs --static-only   static site only (Vercel)
//
// Vercel serves dist/ as public static files, so its build must not include
// the server bundle: dist/server/** would otherwise be downloadable from the
// production origin. Vercel's API functions import ../server directly.
const staticOnly = process.argv.includes('--static-only');
const project = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dist = join(project, 'dist');


rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
for (const file of STATIC_FILES) {
  const source = join(project, file);
  if (!existsSync(source)) throw new Error(`Static file is missing: ${file}`);
  cpSync(source, join(dist, file));
}
cpSync(join(project, 'js'), join(dist, 'js'), {
  recursive: true,
  filter(source) {
    const path = relative(project, source).split(sep).join('/');
    return !path.endsWith('.js') || isPublicStaticPath(path);
  },
});

if (!staticOnly) {
  mkdirSync(join(dist, 'server'), { recursive: true });
  cpSync(join(project, 'js'), join(dist, 'server', 'js'), { recursive: true });
  for (const file of ['config.mjs', 'firebase-auth.mjs', 'feedback.mjs', 'founding.mjs', 'worker.mjs', 'usage-limits.mjs', 'security-headers.mjs']) {
    cpSync(join(project, 'server', file), join(dist, 'server', file));
  }
  cpSync(join(project, 'functions', 'access.mjs'), join(dist, 'server', 'access.mjs'));
  const rewrite = (path) => writeFileSync(path, readFileSync(path, 'utf8')
    .replaceAll("from '../js/", "from './js/")
    .replaceAll('from "../js/', 'from "./js/')
    .replaceAll("from '../functions/access.mjs'", "from './access.mjs'")
    .replaceAll('from "../functions/access.mjs"', 'from "./access.mjs"'));
  rewrite(join(dist, 'server', 'worker.mjs'));
  rewrite(join(dist, 'server', 'usage-limits.mjs'));
  writeFileSync(join(dist, 'server', 'index.js'), "export { default } from './worker.mjs';\nexport * from './worker.mjs';\n");
}

console.log(`${staticOnly ? 'Static' : 'Static + worker'} build written to ${dist}`);
