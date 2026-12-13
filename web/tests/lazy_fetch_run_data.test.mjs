/**
 * Frontend unit, component, and regression tests for lazy-fetching visible run data
 * with immutable client caching.
 *
 * Verifies:
 * 1. `useRunSteps` and `useRunArtifacts` accept `{ enabled, isActive }` options,
 *    set `staleTime: Infinity` and `refetchOnWindowFocus: false` when `isActive` is false,
 *    bypass immutable caching when `isActive` is true, and keep backward compatibility
 *    with omitted options (`SubagentTray`) and positional boolean `isActive`.
 * 2. Off-screen `MessageItem` instances do NOT invoke `getRunSteps` or `listRunArtifacts`
 *    until `IntersectionObserver` (configured with `rootMargin: '300px'`) reports intersection,
 *    and remain latched visible afterward.
 * 3. Active run `MessageItem` (`isActiveRun: true`) fetches eagerly without waiting for intersection.
 * 4. Plain user messages (`role: 'user'`) without `attachments` or `[Attached Files in /workspace]`
 *    trigger 0 `listRunArtifacts` calls, whereas user messages with attachments or the attachment
 *    block marker DO fetch artifacts when visible.
 * 5. Regression: refocusing the window after 15+ seconds triggers 0 refetches for completed
 *    run steps and artifacts queries.
 * 6. Regression: an unlinked deliverable on a historical run invalidates `listRunArtifacts`
 *    at most once even when the expected artifact row remains absent.
 * 7. Fallback: when `IntersectionObserver` is unavailable (`undefined`), `MessageItem` falls
 *    back to eager fetching.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from '../node_modules/vite/dist/node/index.js';
import { QueryClient, QueryClientProvider } from '../node_modules/@tanstack/react-query/build/modern/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err?.stack ?? err}`);
    failed += 1;
  }
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  return null;
}

/**
 * Virtual browser test module served by Vite so real React 19 `createRoot` +
 * `@tanstack/react-query` + `MessageItem` effects run in Chromium with full DOM APIs.
 */
const BROWSER_HARNESS_MODULE = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { api } from '/src/lib/api.ts';
import MessageItem from '/src/components/chat/MessageItem.tsx';

function tick(ms = 40) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error((msg ? msg + ': ' : '') + 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(msg || 'Assertion failed');
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: true,
        staleTime: 10_000,
      },
    },
  });
}

function installMockIO() {
  const instances = [];
  class MockIntersectionObserver {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options || {};
      this.observed = new Set();
      this.disconnected = false;
      instances.push(this);
    }
    observe(el) {
      this.observed.add(el);
    }
    unobserve(el) {
      this.observed.delete(el);
    }
    disconnect() {
      this.disconnected = true;
      this.observed.clear();
    }
    trigger(el, isIntersecting) {
      this.callback([{ target: el, isIntersecting }], this);
    }
    triggerAll(isIntersecting) {
      const entries = [...this.observed].map((target) => ({ target, isIntersecting }));
      if (entries.length > 0) this.callback(entries, this);
    }
  }
  const orig = window.IntersectionObserver;
  window.IntersectionObserver = MockIntersectionObserver;
  return {
    instances,
    restore() {
      window.IntersectionObserver = orig;
    },
  };
}

async function mount(element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(element);
  await tick(60);
  return {
    container,
    rerender(nextEl) {
      root.render(nextEl);
    },
    async unmount() {
      root.unmount();
      await tick(20);
      container.remove();
    },
  };
}

function wrap(queryClient, child) {
  return React.createElement(
    MemoryRouter,
    null,
    React.createElement(QueryClientProvider, { client: queryClient }, child),
  );
}

const origGetRunSteps = api.getRunSteps.bind(api);
const origListRunArtifacts = api.listRunArtifacts.bind(api);

async function runBrowserTests() {
  const results = [];
  async function runOne(name, fn) {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (err) {
      results.push({ name, ok: false, error: err && err.stack ? err.stack : String(err) });
    } finally {
      api.getRunSteps = origGetRunSteps;
      api.listRunArtifacts = origListRunArtifacts;
    }
  }

  await runOne('off-screen MessageItem does not fetch until IntersectionObserver intersects (300px rootMargin) and latches visible', async () => {
    const io = installMockIO();
    const stepCalls = [];
    const artifactCalls = [];
    api.getRunSteps = async (runId) => {
      stepCalls.push(runId);
      return [{ id: 's1', run_id: runId, step_number: 1, event_type: 'thought', payload: { content: 'Thinking' }, created_at: '2026-01-01T00:00:00Z' }];
    };
    api.listRunArtifacts = async (runId) => {
      artifactCalls.push(runId);
      return [];
    };

    const qc = makeQueryClient();
    const msg = {
      id: 'm-offscreen-1',
      session_id: 's-1',
      role: 'assistant',
      content: 'Historical reply',
      created_at: '2026-01-01T00:00:00Z',
      run_id: 'run-offscreen-1',
    };

    const mounted = await mount(wrap(qc, React.createElement(MessageItem, { message: msg, isActiveRun: false })));
    try {
      assertEqual(io.instances.length, 1, 'Expected shared IntersectionObserver instance');
      assertEqual(io.instances[0].options.rootMargin, '300px', 'Expected 300px rootMargin');
      assertEqual(stepCalls.length, 0, 'Off-screen message must not invoke getRunSteps');
      assertEqual(artifactCalls.length, 0, 'Off-screen message must not invoke listRunArtifacts');

      // Non-intersecting callback must keep queries disabled
      io.instances[0].triggerAll(false);
      await tick(50);
      assertEqual(stepCalls.length, 0, 'Non-intersecting entry must not trigger getRunSteps');
      assertEqual(artifactCalls.length, 0, 'Non-intersecting entry must not trigger listRunArtifacts');

      // Intersecting callback latches visible and fetches once
      io.instances[0].triggerAll(true);
      await tick(80);
      assertEqual(stepCalls.length, 1, 'Intersecting message should invoke getRunSteps once');
      assertEqual(artifactCalls.length, 1, 'Intersecting message should invoke listRunArtifacts once');
      assertEqual(stepCalls[0], 'run-offscreen-1');
      assertEqual(artifactCalls[0], 'run-offscreen-1');
      assertEqual(io.instances[0].observed.size, 0, 'Element should be unobserved after one-way latch');
    } finally {
      await mounted.unmount();
      io.restore();
    }
  });

  await runOne('active run MessageItem fetches eagerly even without intersection', async () => {
    const io = installMockIO();
    const stepCalls = [];
    const artifactCalls = [];
    api.getRunSteps = async (runId) => { stepCalls.push(runId); return []; };
    api.listRunArtifacts = async (runId) => { artifactCalls.push(runId); return []; };

    const qc = makeQueryClient();
    const msg = {
      id: 'm-active-1',
      session_id: 's-1',
      role: 'assistant',
      content: 'Streaming reply',
      created_at: '2026-01-01T00:00:00Z',
      run_id: 'run-active-1',
    };

    const mounted = await mount(wrap(qc, React.createElement(MessageItem, { message: msg, isActiveRun: true })));
    try {
      assertEqual(stepCalls.length, 1, 'Active run must fetch steps immediately');
      assertEqual(artifactCalls.length, 1, 'Active run must fetch artifacts immediately');
    } finally {
      await mounted.unmount();
      io.restore();
    }
  });

  await runOne('plain user messages without attachments or marker trigger 0 listRunArtifacts calls, while attached user messages fetch when visible', async () => {
    const io = installMockIO();
    const stepCalls = [];
    const artifactCalls = [];
    api.getRunSteps = async (runId) => { stepCalls.push(runId); return []; };
    api.listRunArtifacts = async (runId) => { artifactCalls.push(runId); return []; };

    const qc = makeQueryClient();
    const plainUserMsg = {
      id: 'm-user-plain',
      session_id: 's-1',
      role: 'user',
      content: 'Just a plain text question',
      created_at: '2026-01-01T00:00:00Z',
      run_id: 'run-user-plain',
    };
    const markerUserMsg = {
      id: 'm-user-marker',
      session_id: 's-1',
      role: 'user',
      content: 'Check this file\\n\\n[Attached Files in /workspace]\\n- \`notes.txt\` (path: \`/workspace/notes.txt\`, type: \`text/plain\`, size: 120 B)',
      created_at: '2026-01-01T00:00:01Z',
      run_id: 'run-user-marker',
    };
    const arrayUserMsg = {
      id: 'm-user-array',
      session_id: 's-1',
      role: 'user',
      content: 'Uploaded directly',
      created_at: '2026-01-01T00:00:02Z',
      run_id: 'run-user-array',
      attachments: [{ name: 'pic.png', workspace_path: '/workspace/pic.png', content_type: 'image/png', size_bytes: 512 }],
    };

    const mounted = await mount(
      wrap(
        qc,
        React.createElement(
          React.Fragment,
          null,
          React.createElement(MessageItem, { message: plainUserMsg }),
          React.createElement(MessageItem, { message: markerUserMsg }),
          React.createElement(MessageItem, { message: arrayUserMsg }),
        ),
      ),
    );
    try {
      // Trigger intersection on all observed elements
      for (const inst of io.instances) inst.triggerAll(true);
      await tick(80);

      assertEqual(stepCalls.length, 0, 'User messages never call getRunSteps');
      assertTrue(!artifactCalls.includes('run-user-plain'), 'Plain user message must not invoke listRunArtifacts');
      assertTrue(artifactCalls.includes('run-user-marker'), 'User message with attachment marker must invoke listRunArtifacts');
      assertTrue(artifactCalls.includes('run-user-array'), 'User message with attachments array must invoke listRunArtifacts');
    } finally {
      await mounted.unmount();
      io.restore();
    }
  });

  await runOne('regression: refocusing window after 15s triggers 0 refetches for completed run queries', async () => {
    const io = installMockIO();
    const stepCalls = [];
    const artifactCalls = [];
    api.getRunSteps = async (runId) => { stepCalls.push(runId); return []; };
    api.listRunArtifacts = async (runId) => { artifactCalls.push(runId); return []; };

    const qc = makeQueryClient();
    const msg = {
      id: 'm-focus-1',
      session_id: 's-1',
      role: 'assistant',
      content: 'Completed turn',
      created_at: '2026-01-01T00:00:00Z',
      run_id: 'run-focus-1',
    };

    const mounted = await mount(wrap(qc, React.createElement(MessageItem, { message: msg, isActiveRun: false })));
    const realDateNow = Date.now;
    try {
      io.instances[0].triggerAll(true);
      await tick(80);
      assertEqual(stepCalls.length, 1);
      assertEqual(artifactCalls.length, 1);

      // Advance clock by 20 seconds (> 15s and > global 10s staleTime) and trigger React Query focusManager
      const future = realDateNow() + 20_000;
      Date.now = () => future;
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await tick(80);

      assertEqual(stepCalls.length, 1, 'Completed run steps must not refetch on window focus after 15s');
      assertEqual(artifactCalls.length, 1, 'Completed run artifacts must not refetch on window focus after 15s');
    } finally {
      Date.now = realDateNow;
      await mounted.unmount();
      io.restore();
    }
  });

  await runOne('regression: unlinked deliverable on historical run invalidates at most once when artifact row stays absent', async () => {
    const io = installMockIO();
    let stepFetches = 0;
    let artifactFetches = 0;
    api.getRunSteps = async (runId) => {
      stepFetches += 1;
      return [
        {
          id: 'step-deliv-1',
          run_id: runId,
          step_number: 1,
          event_type: 'tool_result',
          payload: {
            tool_name: 'deliver_file',
            result: { ok: true, artifact_id: 'missing-art-id', path: '/workspace/missing.pdf' },
          },
          created_at: '2026-01-01T00:00:00Z',
        },
      ];
    };
    api.listRunArtifacts = async () => {
      artifactFetches += 1;
      // Artifact row intentionally stays absent
      return [];
    };

    const qc = makeQueryClient();
    const msg = {
      id: 'm-unlinked-1',
      session_id: 's-1',
      role: 'assistant',
      content: 'Delivered file',
      created_at: '2026-01-01T00:00:00Z',
      run_id: 'run-unlinked-1',
    };

    const mounted = await mount(wrap(qc, React.createElement(MessageItem, { message: msg, isActiveRun: false })));
    try {
      io.instances[0].triggerAll(true);
      await tick(250);

      assertEqual(stepFetches, 1, 'Steps should be fetched once');
      // 1 initial fetch + at most 1 invalidation refetch = 2 total (never loops!)
      assertEqual(artifactFetches, 2, 'Historical unlinked deliverable must invalidate at most once (1 initial + 1 retry)');
    } finally {
      await mounted.unmount();
      io.restore();
    }
  });

  await runOne('fallback: when IntersectionObserver is unavailable, MessageItem fetches eagerly', async () => {
    const origIO = window.IntersectionObserver;
    const stepCalls = [];
    const artifactCalls = [];
    api.getRunSteps = async (runId) => { stepCalls.push(runId); return []; };
    api.listRunArtifacts = async (runId) => { artifactCalls.push(runId); return []; };

    // Remove IntersectionObserver to simulate jsdom/non-IO runtime
    delete window.IntersectionObserver;
    const qc = makeQueryClient();
    const msg = {
      id: 'm-no-io-1',
      session_id: 's-1',
      role: 'assistant',
      content: 'Fallback reply',
      created_at: '2026-01-01T00:00:00Z',
      run_id: 'run-no-io-1',
    };

    const mounted = await mount(wrap(qc, React.createElement(MessageItem, { message: msg, isActiveRun: false })));
    try {
      assertEqual(stepCalls.length, 1, 'Without IntersectionObserver, getRunSteps must fetch eagerly');
      assertEqual(artifactCalls.length, 1, 'Without IntersectionObserver, listRunArtifacts must fetch eagerly');
    } finally {
      await mounted.unmount();
      window.IntersectionObserver = origIO;
    }
  });

  return results;
}

window.__RUN_LAZY_FETCH_TESTS__ = runBrowserTests;
`;

async function runBrowserSuiteViaCDP(baseUrl) {
  const chromeBin = findChromeBinary();
  if (!chromeBin) {
    throw new Error('No headless Chrome/Chromium binary found for DOM component tests');
  }
  const debugPort = 9222 + Math.floor(Math.random() * 500);
  const chrome = spawn(
    chromeBin,
    [
      '--headless',
      '--no-sandbox',
      '--disable-gpu',
      `--remote-debugging-port=${debugPort}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  try {
    let wsUrl = null;
    for (let i = 0; i < 40; i += 1) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        const targets = await res.json();
        const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (pageTarget) {
          wsUrl = pageTarget.webSocketDebuggerUrl;
          break;
        }
      } catch {
        // Retry until DevTools port is ready
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!wsUrl) throw new Error('Timed out waiting for headless Chrome DevTools WebSocket');

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });

    let msgId = 0;
    const pending = new Map();
    const errors = [];
    ws.addEventListener('message', (ev) => {
      const data = JSON.parse(String(ev.data));
      if (data.method === 'Runtime.exceptionThrown') {
        errors.push(
          data.params?.exceptionDetails?.exception?.description ??
            data.params?.exceptionDetails?.text ??
            'Unknown browser exception',
        );
      }
      if (data.id && pending.has(data.id)) {
        const { resolve, reject } = pending.get(data.id);
        pending.delete(data.id);
        if (data.error) reject(new Error(data.error.message));
        else resolve(data.result);
      }
    });

    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++msgId;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.navigate', { url: `${baseUrl}/__lazy_fetch_test__.html` });

    // Wait for test harness module to load
    let loaded = false;
    for (let i = 0; i < 60; i += 1) {
      const check = await send('Runtime.evaluate', {
        expression: 'typeof window.__RUN_LAZY_FETCH_TESTS__ === "function"',
        returnByValue: true,
      });
      if (check?.result?.value === true) {
        loaded = true;
        break;
      }
      if (errors.length > 0) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!loaded) {
      throw new Error(`Browser harness failed to load. Errors: ${errors.join('; ') || 'timeout'}`);
    }

    const evalRes = await send('Runtime.evaluate', {
      expression: 'window.__RUN_LAZY_FETCH_TESTS__()',
      awaitPromise: true,
      returnByValue: true,
    });

    ws.close();

    if (evalRes?.exceptionDetails) {
      throw new Error(
        evalRes.exceptionDetails.exception?.description ??
          evalRes.exceptionDetails.text ??
          'Browser harness exception',
      );
    }
    return evalRes.result.value;
  } finally {
    chrome.kill('SIGKILL');
  }
}

console.log('Running lazy-fetch run data unit & component tests...');

const VIRTUAL_HARNESS_ID = '/__lazy_fetch_harness__.js';
const harnessPlugin = {
  name: 'lazy-fetch-test-harness',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (req.url === '/__lazy_fetch_test__.html') {
        const rawHtml =
          '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
          `<script type="module" src="${VIRTUAL_HARNESS_ID}"></script>` +
          '</body></html>';
        const html = await server.transformIndexHtml(req.url, rawHtml);
        res.setHeader('Content-Type', 'text/html');
        res.end(html);
        return;
      }
      next();
    });
  },
  resolveId(id) {
    if (id === VIRTUAL_HARNESS_ID) return id;
    return undefined;
  },
  load(id) {
    if (id === VIRTUAL_HARNESS_ID) return BROWSER_HARNESS_MODULE;
    return undefined;
  },
};

const viteServer = await createServer({
  root: webRoot,
  plugins: [harnessPlugin],
  server: { host: '127.0.0.1', port: 0 },
  logLevel: 'error',
});

try {
  await viteServer.listen();
  const address = viteServer.httpServer.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  // 1. Unit tests for useRunSteps & useRunArtifacts options and cache policy
  const { runStepsKey, runArtifactsKey, useRunSteps, useRunArtifacts } =
    await viteServer.ssrLoadModule('/src/queries/runs.ts');

  await test('useRunSteps and useRunArtifacts configure staleTime: Infinity and refetchOnWindowFocus: false for inactive runs', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: 10_000, refetchOnWindowFocus: true },
      },
    });

    function Probe() {
      useRunSteps('run-inactive-opt', 0, { isActive: false, enabled: true });
      useRunArtifacts('run-inactive-opt', { isActive: false, enabled: true });
      useRunSteps('run-active-opt', 0, { isActive: true, enabled: true });
      useRunArtifacts('run-active-opt', { isActive: true, enabled: true });
      useRunSteps('run-disabled-opt', 0, { isActive: false, enabled: false });
      useRunArtifacts('run-disabled-opt', { isActive: false, enabled: false });
      // SubagentTray compatibility: omitted options
      useRunArtifacts('run-subagent-default');
      return null;
    }

    renderToString(
      React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(Probe)),
    );

    const getOpts = (queryKey) => {
      const q = queryClient.getQueryCache().find({ queryKey });
      assert.ok(q, `Expected query in cache for ${JSON.stringify(queryKey)}`);
      return q.observers[0]?.options ?? q.options;
    };

    const inactiveSteps = getOpts([...runStepsKey('run-inactive-opt'), 0]);
    const inactiveArtifacts = getOpts(runArtifactsKey('run-inactive-opt'));
    assert.equal(inactiveSteps.staleTime, Infinity);
    assert.equal(inactiveSteps.refetchOnWindowFocus, false);
    assert.equal(inactiveSteps.enabled, true);
    assert.equal(inactiveArtifacts.staleTime, Infinity);
    assert.equal(inactiveArtifacts.refetchOnWindowFocus, false);
    assert.equal(inactiveArtifacts.enabled, true);

    const activeSteps = getOpts([...runStepsKey('run-active-opt'), 0]);
    const activeArtifacts = getOpts(runArtifactsKey('run-active-opt'));
    assert.equal(activeSteps.staleTime, 0);
    assert.equal(activeSteps.refetchOnWindowFocus, true);
    assert.equal(activeArtifacts.staleTime, 0);
    assert.equal(activeArtifacts.refetchOnWindowFocus, true);

    const disabledSteps = getOpts([...runStepsKey('run-disabled-opt'), 0]);
    const disabledArtifacts = getOpts(runArtifactsKey('run-disabled-opt'));
    assert.equal(disabledSteps.enabled, false);
    assert.equal(disabledArtifacts.enabled, false);

    const subagentDefault = getOpts(runArtifactsKey('run-subagent-default'));
    assert.equal(subagentDefault.staleTime, Infinity);
    assert.equal(subagentDefault.refetchOnWindowFocus, false);
    assert.equal(subagentDefault.enabled, true);
  });

  // 2. Real DOM component & regression tests in headless Chromium
  const browserResults = await runBrowserSuiteViaCDP(baseUrl);
  for (const r of browserResults) {
    await test(r.name, async () => {
      if (!r.ok) {
        throw new Error(r.error);
      }
    });
  }
} finally {
  await viteServer.close();
}

console.log(`\nLazy-fetch run data tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
