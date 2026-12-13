import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import { after, before, describe, it } from 'node:test';

const WEB_ROOT = new URL('..', import.meta.url).pathname;

function makeStep(stepNumber, eventType = 'message_delta', payload = { delta: `c${stepNumber}` }, runId = 'run-1') {
  return {
    run_id: runId,
    step_number: stepNumber,
    event_type: eventType,
    payload,
    created_at: '2026-01-01T00:00:00.000Z',
  };
}

let viteServer;
let runsModule;
let chatModule;

before(async () => {
  viteServer = await createServer({
    root: WEB_ROOT,
    logLevel: 'silent',
    server: { middlewareMode: true },
    appType: 'custom',
  });
  runsModule = await viteServer.ssrLoadModule('/src/queries/runs.ts');
  chatModule = await viteServer.ssrLoadModule('/src/queries/chat.ts');
});

after(async () => {
  await viteServer?.close();
});

describe('mergeSteps', () => {
  it('skips sorting on strictly ascending in-order appends', () => {
    const { mergeSteps } = runsModule;
    let sortCalls = 0;
    const origSort = Array.prototype.sort;
    Array.prototype.sort = function (...args) {
      sortCalls += 1;
      return origSort.apply(this, args);
    };

    try {
      let current = [];
      for (let i = 1; i <= 300; i += 1) {
        current = mergeSteps(current, [makeStep(i)]);
      }
      assert.equal(current.length, 300);
      assert.equal(current[0].step_number, 1);
      assert.equal(current[299].step_number, 300);
      assert.equal(sortCalls, 0, 'in-order appends must not invoke Array.prototype.sort');
    } finally {
      Array.prototype.sort = origSort;
    }
  });

  it('preserves deduplication, event_type override, and ordering for out-of-order and replayed frames', () => {
    const { mergeSteps } = runsModule;
    const initial = [makeStep(1, 'thought', { content: 'start' }), makeStep(3, 'message_delta', { delta: 'b' })];
    const incoming = [
      makeStep(2, 'message_delta', { delta: 'a' }),
      makeStep(3, 'message_delta', { delta: 'duplicate-ignored' }),
      makeStep(4, 'message_delta', { delta: 'c' }),
      makeStep(4, 'run_completed', { content: 'abc' }),
    ];

    const merged = mergeSteps(initial, incoming);
    assert.deepEqual(
      merged.map((s) => s.step_number),
      [1, 2, 3, 4],
    );
    // Identical step_number + event_type keeps original frame
    assert.equal(merged[2].payload.delta, 'b');
    // Different event_type on same step_number overrides (e.g. terminal frame)
    assert.equal(merged[3].event_type, 'run_completed');
  });
});

describe('advanceStreamedTextCursor', () => {
  it('processes only steps.slice(lastIndex) on appends and resets on boundary or new run', () => {
    const { advanceStreamedTextCursor } = chatModule;
    let cursor = { runId: null, lastIndex: 0, lastStep: null, text: '' };

    const steps1 = [
      makeStep(1, 'thought', { content: 'planning' }),
      makeStep(2, 'message_delta', { delta: 'Hello ' }),
    ];
    cursor = advanceStreamedTextCursor(cursor, 'run-1', steps1);
    assert.equal(cursor.text, 'Hello ');
    assert.equal(cursor.lastIndex, 2);

    // Append more deltas — verify only slice(2) is called
    const steps2 = [...steps1, makeStep(3, 'message_delta', { delta: 'world!' })];
    const sliceArgs = [];
    const origSlice = steps2.slice.bind(steps2);
    steps2.slice = (...args) => {
      sliceArgs.push(args);
      return origSlice(...args);
    };
    cursor = advanceStreamedTextCursor(cursor, 'run-1', steps2);
    assert.deepEqual(sliceArgs, [[2]]);
    assert.equal(cursor.text, 'Hello world!');
    assert.equal(cursor.lastIndex, 3);

    // Terminal event does not wipe streamed text
    const steps3 = [...steps2, makeStep(4, 'run_completed', { content: 'Hello world!' })];
    cursor = advanceStreamedTextCursor(cursor, 'run-1', steps3);
    assert.equal(cursor.text, 'Hello world!');

    // Tool call boundary resets text for the next generation turn
    const steps4 = [
      ...steps2,
      makeStep(4, 'tool_call', { tool_name: 'search' }),
      makeStep(5, 'message_delta', { delta: 'Final answer' }),
    ];
    cursor = advanceStreamedTextCursor(cursor, 'run-1', steps4);
    assert.equal(cursor.text, 'Final answer');

    // New run resets cursor
    cursor = advanceStreamedTextCursor(cursor, 'run-2', [makeStep(1, 'message_delta', { delta: 'New' }, 'run-2')]);
    assert.equal(cursor.text, 'New');
    assert.equal(cursor.runId, 'run-2');
  });
});

async function runInHeadlessChrome(url) {
  const chromePath = '/usr/bin/google-chrome';
  const port = 9300 + Math.floor(Math.random() * 500);
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      `--remote-debugging-port=${port}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  try {
    let wsUrl = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`);
        const targets = await res.json();
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {
        // Chrome still starting
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!wsUrl) throw new Error('Timed out waiting for headless Chrome DevTools endpoint');

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });

    let msgId = 0;
    const pending = new Map();
    const pageErrors = [];
    ws.addEventListener('message', (event) => {
      const data = JSON.parse(String(event.data));
      if (data.method === 'Runtime.exceptionThrown') {
        pageErrors.push(data.params?.exceptionDetails?.exception?.description || data.params?.exceptionDetails?.text || 'Runtime exception');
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
    await send('Page.navigate', { url });

    // Poll for window.__STREAM_TEST_RESULT__
    let result = null;
    for (let i = 0; i < 100; i += 1) {
      if (pageErrors.length > 0) {
        throw new Error(`Browser page error: ${pageErrors.join('; ')}`);
      }
      const evalRes = await send('Runtime.evaluate', {
        expression: 'window.__STREAM_TEST_RESULT__ ? JSON.stringify(window.__STREAM_TEST_RESULT__) : null',
        returnByValue: true,
      });
      if (evalRes?.result?.value) {
        result = JSON.parse(evalRes.result.value);
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    ws.close();
    if (!result) throw new Error('Timed out waiting for browser test harness result');
    if (result.error) throw new Error(result.error);
    return result;
  } finally {
    chrome.kill('SIGKILL');
  }
}

describe('StreamingMessageBubble', () => {
  it('commits at most 20 times in a simulated 1-second 60 FPS stream and flushes immediately on end', async (t) => {
    if (!existsSync('/usr/bin/google-chrome')) {
      t.skip('google-chrome not available');
      return;
    }

    // Serve an ephemeral harness page via Vite dev server
    const httpServer = await createServer({
      root: WEB_ROOT,
      logLevel: 'silent',
      server: { port: 0, host: '127.0.0.1' },
      plugins: [
        {
          name: 'streaming-test-harness',
          configureServer(server) {
            server.middlewares.use('/__test_harness__.html', async (_req, res) => {
              const rawHtml = `<!doctype html><html><body><div id="root"></div><script type="module">
                import React, { Profiler, useState } from 'react';
                import { createRoot } from 'react-dom/client';
                import { StreamingMessageBubble } from '/src/components/chat/MessageStream.tsx';

                async function run() {
                  try {
                    // Deterministic virtual clock + requestAnimationFrame queue
                    let now = 1000;
                    const origNow = performance.now.bind(performance);
                    performance.now = () => now;
                    let nextRafId = 1;
                    const rafQueue = new Map();
                    window.requestAnimationFrame = (cb) => {
                      const id = nextRafId++;
                      rafQueue.set(id, cb);
                      return id;
                    };
                    window.cancelAnimationFrame = (id) => {
                      rafQueue.delete(id);
                    };
                    const stepFrame = async (dtMs) => {
                      now += dtMs;
                      const callbacks = [...rafQueue.values()];
                      rafQueue.clear();
                      for (const cb of callbacks) cb(now);
                      await new Promise((r) => setTimeout(r, 0));
                    };

                    let commits60Hz = 0;
                    let commits120Hz = 0;
                    let setPropsExternal = null;
                    let activeCounter = '60hz';

                    function Harness() {
                      const [state, setState] = useState({ text: '', streaming: true });
                      setPropsExternal = setState;
                      return React.createElement(
                        Profiler,
                        {
                          id: 'bubble',
                          onRender: (_id, phase) => {
                            if (phase === 'update') {
                              if (activeCounter === '60hz') commits60Hz += 1;
                              else if (activeCounter === '120hz') commits120Hz += 1;
                            }
                          },
                        },
                        React.createElement(StreamingMessageBubble, {
                          text: state.text,
                          streaming: state.streaming,
                        }),
                      );
                    }

                    const rootEl = document.getElementById('root');
                    const root = createRoot(rootEl);
                    root.render(React.createElement(Harness));
                    await new Promise((r) => setTimeout(r, 20));

                    // Simulate 1 second at 60 FPS (60 frames x 16.67ms) with a 1,350-char backlog
                    const fullText = 'The quick brown fox jumps over the lazy dog. '.repeat(30);
                    activeCounter = '60hz';
                    setPropsExternal({ text: fullText, streaming: true });
                    await new Promise((r) => setTimeout(r, 0));
                    for (let f = 0; f < 60; f += 1) {
                      await stepFrame(1000 / 60);
                    }
                    // Subtract the single external prop-change update to count smoothing commits
                    const smoothingCommits60Hz = commits60Hz - 1;

                    // Verify immediate flush when streaming becomes false mid-stream
                    const finalPayload = fullText + ' FINAL_END_MARKER';
                    setPropsExternal({ text: finalPayload, streaming: false });
                    await new Promise((r) => setTimeout(r, 10));
                    const flushedText = rootEl.textContent || '';
                    const flushedComplete = flushedText.includes('FINAL_END_MARKER');

                    // Simulate 1 second at 120 FPS (120 frames x 8.33ms)
                    setPropsExternal({ text: '', streaming: true });
                    await new Promise((r) => setTimeout(r, 0));
                    activeCounter = '120hz';
                    setPropsExternal({ text: fullText, streaming: true });
                    await new Promise((r) => setTimeout(r, 0));
                    for (let f = 0; f < 120; f += 1) {
                      await stepFrame(1000 / 120);
                    }
                    const smoothingCommits120Hz = commits120Hz - 1;

                    performance.now = origNow;
                    window.__STREAM_TEST_RESULT__ = {
                      smoothingCommits60Hz,
                      smoothingCommits120Hz,
                      flushedComplete,
                    };
                  } catch (err) {
                    window.__STREAM_TEST_RESULT__ = { error: String(err?.stack || err) };
                  }
                }
                run();
              </script></body></html>`;
              const transformed = await server.transformIndexHtml('/__test_harness__.html', rawHtml);
              res.setHeader('Content-Type', 'text/html');
              res.end(transformed);
            });
          },
        },
      ],
    });

    try {
      await httpServer.listen();
      const address = httpServer.httpServer.address();
      const url = `http://127.0.0.1:${address.port}/__test_harness__.html`;
      const result = await runInHeadlessChrome(url);

      assert.ok(
        result.smoothingCommits60Hz <= 20,
        `Expected <= 20 commits in 1s at 60 FPS, got ${result.smoothingCommits60Hz}`,
      );
      assert.ok(
        result.smoothingCommits60Hz >= 1,
        `Expected at least 1 commit during 60 FPS stream, got ${result.smoothingCommits60Hz}`,
      );
      assert.ok(
        result.smoothingCommits120Hz <= 20,
        `Expected <= 20 commits in 1s at 120 FPS, got ${result.smoothingCommits120Hz}`,
      );
      assert.equal(
        result.flushedComplete,
        true,
        'Expected complete final text to flush immediately when streaming becomes false',
      );
    } finally {
      await httpServer.close();
    }
  });
});
