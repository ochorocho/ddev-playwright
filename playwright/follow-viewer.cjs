// #ddev-generated
// Live viewer for `ddev playwright follow`. Runs inside the playwright
// container, in the Playwright working directory. No dependencies: plain Node.
//
//   GET  /        viewer page (follow-viewer.html)
//   GET  /stream  MJPEG stream of the latest frames
//   GET  /events  Server-Sent Events: current test, run state, test results, run output
//   GET  /status  JSON { frames, status, running, exitCode } (used by tests)
//   GET  /tests   JSON list of the tests (`playwright test --list`)
//   POST /run     JSON { tests?: [key], project? }: run tests (all without `tests`)
//   POST /stop    stop the current run
//   POST /frame   JPEG frame from follow-fixture.cjs
//   POST /event   JSON status update from follow-fixture.cjs
//
// PLAYWRIGHT_FOLLOW_ARGS: base64 of the NUL-separated `ddev playwright follow`
// arguments; they are added to every list and run.
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const PORT = Number(process.env.PLAYWRIGHT_FOLLOW_PORT || 9325);
const BOUNDARY = 'followframe';
const PAGE = fs.readFileSync(path.join(__dirname, 'follow-viewer.html'));
const OUTPUT_LIMIT = 256 * 1024;
const TEST_LIST_FILE = path.join(os.tmpdir(), 'follow-test-list.txt');
const BASE_ARGS = Buffer.from(process.env.PLAYWRIGHT_FOLLOW_ARGS || '', 'base64')
  .toString('utf8').split('\0').filter((a) => a !== '');

let latestFrame = null;
let frameCount = 0;
let status = { title: 'Waiting for tests…' };
let results = {};
let run = null; // { child } while a run started from the viewer is active
let exitCode = null;
let tests = new Map(); // key -> { file, titles }, from the last listing
let output = ''; // output of the current run, shown in the viewer
const streamClients = new Set();
const eventClients = new Set();

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const body = (await readBody(req)).toString('utf8');
  return body.trim() === '' ? {} : JSON.parse(body);
}

function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
}

function writeFrame(res, frame) {
  res.write(`--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`);
  res.write(frame);
  res.write('\r\n');
}

function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of eventClients) res.write(msg);
}

const runState = () => ({ running: run !== null, exitCode });

// Run output goes to the log (shown by `ddev playwright follow`) and to the viewer
function emitOutput(chunk) {
  const text = String(chunk);
  process.stdout.write(text);
  output = (output + text).slice(-OUTPUT_LIMIT);
  broadcast('output', text);
}

// Same key as follow-fixture.cjs: project + absolute file + titles below the file.
const testKey = (project, absFile, titles) => `${project}|${absFile}|${titles.join(' › ')}`;

// One entry per test and project, so a single entry runs exactly one test.
function collect(suite, rootDir, titles, out) {
  for (const spec of suite.specs || []) {
    const t = [...titles, spec.title];
    for (const project of new Set(spec.tests.map((x) => x.projectName))) {
      out.push({
        key: testKey(project, path.join(rootDir, spec.file), t),
        project,
        file: spec.file,
        line: spec.line,
        titles: t,
        tags: spec.tags || [],
      });
    }
  }
  for (const child of suite.suites || []) collect(child, rootDir, [...titles, child.title], out);
}

function listTests() {
  return new Promise((resolve) => {
    const child = spawn('npx', ['playwright', 'test', '--list', '--reporter=json', ...BASE_ARGS],
      { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('close', (code) => {
      let report;
      try {
        // Config files may log to stdout before the report
        report = JSON.parse(stdout.slice(stdout.indexOf('{')));
      } catch (e) {
        resolve({ tests: [], projects: [], errors: [`playwright test --list failed (exit ${code}): ${stderr || stdout || e.message}`] });
        return;
      }
      const rootDir = report.config.rootDir;
      const list = [];
      for (const fileSuite of report.suites || []) collect(fileSuite, rootDir, [], list);
      tests = new Map(list.map((t) => [t.key, t]));
      resolve({
        tests: list,
        projects: (report.config.projects || []).map((p) => p.name),
        errors: (report.errors || []).map((e) => e.message || String(e)),
        baseArgs: BASE_ARGS,
      });
    });
  });
}

function startRun({ tests: keys, project }) {
  const args = ['playwright', 'test', '--workers=1', '--timeout=0', ...BASE_ARGS];
  if (project) args.push(`--project=${project}`);
  if (Array.isArray(keys)) {
    const unknown = keys.filter((k) => !tests.has(k));
    if (keys.length === 0 || unknown.length > 0) {
      throw new Error(keys.length === 0 ? 'No tests selected.' : `Unknown tests: ${unknown.join(', ')}`);
    }
    const lines = keys.map((k) => {
      const t = tests.get(k);
      return [`[${t.project}]`, t.file, ...t.titles].join(' › ');
    });
    fs.writeFileSync(TEST_LIST_FILE, lines.join('\n') + '\n');
    args.push(`--test-list=${TEST_LIST_FILE}`);
  }

  output = '';
  broadcast('output-all', output);
  emitOutput(`$ npx ${args.join(' ')}\n`);
  // Own process group, so /stop reaches Playwright and its workers
  const child = spawn('npx', args, {
    env: { ...process.env, PLAYWRIGHT_FOLLOW: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8'); // never split a multi-byte character
    stream.on('data', emitOutput);
  }
  run = { child };
  exitCode = null;
  results = {};
  broadcast('run', runState());
  child.on('close', (code, signal) => {
    run = null;
    exitCode = code === null ? signal : code;
    emitOutput(`Run finished (exit ${exitCode}).\n\n`);
    broadcast('run', runState());
  });
}

function stopRun() {
  const { child } = run;
  // SIGINT lets Playwright stop gracefully; force it if that does not work
  process.kill(-child.pid, 'SIGINT');
  const timer = setTimeout(() => {
    if (run && run.child === child) process.kill(-child.pid, 'SIGKILL');
  }, 5000);
  child.on('close', () => clearTimeout(timer));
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
      status = await readJson(req);
    } catch (e) {
      res.writeHead(400).end(`Invalid JSON: ${e.message}`);
      return;
    }
    broadcast('status', status);
    if (status.key) {
      results[status.key] = status.state;
      broadcast('result', { key: status.key, state: status.state });
    }
    res.writeHead(204).end();
    return;
  }

  if (req.method === 'POST' && url === '/run') {
    if (run) {
      json(res, 409, { error: 'A run is already in progress.' });
      return;
    }
    try {
      if (tests.size === 0) await listTests();
      startRun(await readJson(req));
    } catch (e) {
      json(res, 400, { error: e.message });
      return;
    }
    json(res, 202, runState());
    return;
  }

  if (req.method === 'POST' && url === '/stop') {
    if (!run) {
      json(res, 409, { error: 'No run in progress.' });
      return;
    }
    stopRun();
    json(res, 202, runState());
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
      json(res, 200, { frames: frameCount, status, ...runState() });
      return;
    case '/tests':
      json(res, 200, await listTests());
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
      res.write(`event: status\ndata: ${JSON.stringify(status)}\n\n`);
      res.write(`event: run\ndata: ${JSON.stringify(runState())}\n\n`);
      res.write(`event: results\ndata: ${JSON.stringify(results)}\n\n`);
      res.write(`event: output-all\ndata: ${JSON.stringify(output)}\n\n`);
      req.on('close', () => eventClients.delete(res));
      return;
    default:
      res.writeHead(404).end();
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Follow-along viewer listening on :${PORT}`);
});
