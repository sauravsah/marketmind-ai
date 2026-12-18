import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPublicRuntimeConfig } from './server/config.mjs';
import { loadEnvironmentFile } from './server/load-env.mjs';
import { handleWorkerRequest } from './server/worker.mjs';
import { LOCAL_SECURITY_HEADERS as SECURITY_HEADERS } from './server/security-headers.mjs';
import { isPublicStaticPath } from './server/static-files.mjs';

await loadEnvironmentFile();

const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT || 4173);
const mime = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

async function proxyWorkerRequest(request, response) {
  const method = request.method || 'GET';
  const webRequest = new Request(`http://localhost:${port}${request.url || '/'}`, {
    method,
    headers: request.headers,
    body: method === 'GET' || method === 'HEAD' ? undefined : request,
    duplex: 'half',
  });
  const webResponse = await handleWorkerRequest(webRequest, process.env, {});
  const headers = { ...SECURITY_HEADERS, ...Object.fromEntries(webResponse.headers.entries()) };
  response.writeHead(webResponse.status, headers);
  if (!webResponse.body) {
    response.end();
    return;
  }
  Readable.fromWeb(webResponse.body).pipe(response);
}

const server = createServer(async (request, response) => {
  if (request.url?.split('?')[0].startsWith('/api/')) {
    try {
      await proxyWorkerRequest(request, response);
    } catch {
      if (!response.headersSent) {
        response.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ error: 'MarketMind server is temporarily unavailable.' }));
      } else {
        response.destroy();
      }
    }
    return;
  }

  // Only the public static allowlist is served, mirroring dist/ on Vercel, so
  // local runs never expose .git, .env, server code, tests, or tool logs.
  let requestedPath = '/';
  try {
    requestedPath = decodeURIComponent(String(request.url || '/').split('?')[0].split('#')[0]);
  } catch {
    requestedPath = '';
  }
  if (requestedPath === '/') requestedPath = '/index.html';
  if (!isPublicStaticPath(requestedPath)) {
    const notFound = await readFile(join(root, '404.html'));
    response.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': mime['.html'] });
    response.end(notFound);
    return;
  }
  const filePath = join(root, normalize(requestedPath).replace(/^[/\\]+/, ''));

  try {
    const contents = await readFile(filePath);
    response.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': mime[extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    response.end(contents);
  } catch {
    const notFound = await readFile(join(root, '404.html'));
    response.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': mime['.html'] });
    response.end(notFound);
  }
});

server.listen(port, () => {
  console.log(`MarketMind AI running at http://localhost:${port}`);
  if (!getPublicRuntimeConfig().firebase.projectId) console.log('Firebase runtime configuration is not set; authentication remains unavailable.');
});
