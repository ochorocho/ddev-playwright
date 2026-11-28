// #ddev-generated
// Live viewer for `ddev playwright follow`. Runs inside the playwright
// container. No dependencies: plain Node http.
//
//   GET  /        viewer page
//   GET  /stream  MJPEG stream of the latest frames
//   GET  /events  Server-Sent Events with the current test/step
//   GET  /status  JSON { frames, status } (used by tests)
//   POST /frame   JPEG frame from follow-fixture.cjs
//   POST /event   JSON status update from follow-fixture.cjs
'use strict';

const http = require('node:http');

const PORT = Number(process.env.PLAYWRIGHT_FOLLOW_PORT || 9325);
const BOUNDARY = 'followframe';

let latestFrame = null;
let frameCount = 0;
let status = { title: 'Waiting for tests…' };
const streamClients = new Set();
const eventClients = new Set();

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Playwright follow-along</title>
<style>
  html, body { margin: 0; height: 100%; background: #16181d; color: #e6e6e6;
    font: 14px/1.4 system-ui, sans-serif; }
  body { display: flex; flex-direction: column; }
  header { padding: 10px 16px; border-bottom: 1px solid #2b2f38; display: flex; gap: 12px; align-items: baseline; }
  header strong { color: #45ba4b; }
  #title { font-weight: 600; }
  #step { color: #9aa3b2; }
  main { flex: 1; display: flex; align-items: center; justify-content: center; padding: 12px; min-height: 0; }
  img { max-width: 100%; max-height: 100%; box-shadow: 0 4px 24px #0008; background: #fff; }
</style>
</head>
<body>
<header><strong>Playwright</strong><span id="title"></span><span id="step"></span></header>
<main><img src="/stream" alt="Live browser view"></main>
<script>
  const title = document.getElementById('title');
  const step = document.getElementById('step');
  const es = new EventSource('/events');
  es.onmessage = (e) => {
    const s = JSON.parse(e.data);
    title.textContent = s.title || '';
    step.textContent = s.detail || '';
  };
</script>
</body>
</html>`;

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function writeFrame(res, frame) {
  res.write(`--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`);
  res.write(frame);
  res.write('\r\n');
}

function broadcastStatus() {
  const data = `data: ${JSON.stringify(status)}\n\n`;
  for (const res of eventClients) res.write(data);
}

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];

  if (req.method === 'POST' && url === '/frame') {
    latestFrame = await readBody(req);
    frameCount++;
    for (const client of streamClients) writeFrame(client, latestFrame);
    res.writeHead(204).end();
    return;
  }

  if (req.method === 'POST' && url === '/event') {
    try {
      status = JSON.parse((await readBody(req)).toString('utf8'));
    } catch (e) {
      res.writeHead(400).end(`Invalid JSON: ${e.message}`);
      return;
    }
    broadcastStatus();
    res.writeHead(204).end();
    return;
  }

  if (req.method !== 'GET') {
    res.writeHead(405).end();
    return;
  }

  switch (url) {
    case '/':
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE);
      return;
    case '/status':
      res.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ frames: frameCount, status }));
      return;
    case '/stream':
      res.writeHead(200, {
        'Content-Type': `multipart/x-mixed-replace; boundary=${BOUNDARY}`,
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      streamClients.add(res);
      if (latestFrame) writeFrame(res, latestFrame);
      req.on('close', () => streamClients.delete(res));
      return;
    case '/events':
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      eventClients.add(res);
      res.write(`data: ${JSON.stringify(status)}\n\n`);
      req.on('close', () => eventClients.delete(res));
      return;
    default:
      res.writeHead(404).end();
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Follow-along viewer listening on :${PORT}`);
});
