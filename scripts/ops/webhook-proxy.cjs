/**
 * Proxy HTTP loopback restringido para recibir webhooks GitHub en desarrollo (DEV).
 * Expone únicamente POST /api/v1/github/webhook (o /api/v1/projects/:id/github/webhook)
 * hacia el backend local, rechazando toda otra ruta o método (HTTP 404 / 405).
 * Nunca expone la superficie general del backend 3001 a través del túnel.
 */
const http = require('node:http');

const LISTEN_HOST = '127.0.0.1';
const LISTEN_PORT = Number(process.env.WEBHOOK_PROXY_PORT || 3228);
const TARGET_HOST = '127.0.0.1';
const TARGET_PORT = Number(process.env.BACKEND_TARGET_PORT || 3001);
const ALLOWED_PATH_RE = /^\/api\/v1\/(?:projects\/[^/]+\/)?github\/webhook$/;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

function createWebhookProxyServer() {
  return http.createServer((req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const rawUrl = req.url || '/';
    const pathname = rawUrl.split('?')[0];

    if (!ALLOWED_PATH_RE.test(pathname)) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ statusCode: 404, message: 'Ruta bloqueada por proxy webhook restringido.' }));
      return;
    }

    if (method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST' });
      res.end(JSON.stringify({ statusCode: 405, message: 'Método no permitido en endpoint webhook.' }));
      return;
    }

    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        aborted = true;
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ statusCode: 413, message: 'Payload excede el límite permitido.' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      const body = Buffer.concat(chunks);
      const forwardHeaders = { ...req.headers, host: `${TARGET_HOST}:${TARGET_PORT}`, 'content-length': String(body.length) };
      delete forwardHeaders.connection;

      const proxyReq = http.request(
        {
          hostname: TARGET_HOST,
          port: TARGET_PORT,
          path: pathname,
          method: 'POST',
          headers: forwardHeaders,
          timeout: 15_000,
        },
        (proxyRes) => {
          res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
          proxyRes.pipe(res);
        },
      );

      proxyReq.on('timeout', () => {
        proxyReq.destroy(new Error('Upstream timeout'));
      });

      proxyReq.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ statusCode: 502, message: 'Backend destino no disponible.' }));
        }
      });

      proxyReq.end(body);
    });
  });
}

if (require.main === module) {
  const server = createWebhookProxyServer();
  server.listen(LISTEN_PORT, LISTEN_HOST, () => {
    console.log(
      JSON.stringify({
        service: 'traceflow-dev-webhook-proxy',
        listen: `http://${LISTEN_HOST}:${LISTEN_PORT}`,
        target: `http://${TARGET_HOST}:${TARGET_PORT}`,
        allowedMethods: ['POST'],
        allowedPattern: ALLOWED_PATH_RE.source,
      }),
    );
  });
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      server.close(() => process.exit(0));
    });
  }
}

module.exports = { createWebhookProxyServer, ALLOWED_PATH_RE };
