'use strict';

/**
 * Tiny dependency-free HTTP service used to demonstrate the delivery
 * pipeline. It intentionally uses only Node's built-in http module so
 * the container image stays small and `npm install` is never required.
 */

const http = require('node:http');
const os = require('node:os');

const PORT = Number(process.env.PORT) || 3000;
const APP_NAME = process.env.APP_NAME || 'gitops-cicd-aws-eks';
const APP_VERSION = process.env.APP_VERSION || '1.0.0';
const startedAt = new Date();

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendHtml(res, statusCode, html) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html),
  });
  res.end(html);
}

const homePage = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${APP_NAME}</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 3rem auto; max-width: 42rem; padding: 0 1rem; line-height: 1.6; color: #17202a; }
    code { background: #eef2f5; padding: 0.1rem 0.35rem; border-radius: 4px; }
    .card { border: 1px solid #d7dee5; border-radius: 12px; padding: 1.25rem 1.5rem; }
  </style>
</head>
<body>
  <div class="card">
    <h1>GitOps CI/CD on AWS EKS</h1>
    <p>This small service exists to prove the pipeline end to end:
    Jenkins builds and scans it, pushes a container image, updates the
    Kubernetes manifest in Git, and ArgoCD syncs the change to EKS.</p>
    <p>Try <code>/health</code>, <code>/ready</code> and <code>/api/info</code>.</p>
  </div>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'method not allowed' });
  }

  switch (url.pathname) {
    case '/':
      return sendHtml(res, 200, homePage);
    case '/health':
      // Liveness: the process is up and answering.
      return sendJson(res, 200, { status: 'ok' });
    case '/ready':
      // Readiness: safe to receive traffic.
      return sendJson(res, 200, { status: 'ready' });
    case '/api/info':
      return sendJson(res, 200, {
        app: APP_NAME,
        version: APP_VERSION,
        hostname: os.hostname(),
        startedAt: startedAt.toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
      });
    default:
      return sendJson(res, 404, { error: 'not found', path: url.pathname });
  }
});

server.listen(PORT, () => {
  console.log(`${APP_NAME} v${APP_VERSION} listening on port ${PORT}`);
});

// Let Kubernetes terminate the pod cleanly during rollouts.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`received ${signal}, shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10000).unref();
  });
}
