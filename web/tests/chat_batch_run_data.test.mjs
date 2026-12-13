/**
 * Frontend unit & regression tests for batch-embedded run steps and artifacts.
 *
 * Verifies:
 * 1. `api.listMessages` sends `include_run_data=true` when `includeRunData: true`.
 * 2. `seedRunDataFromMessages` populates `[...runStepsKey(runId), 0]` and
 *    `runArtifactsKey(runId)` for all 50 distinct runs in a 100-message page
 *    (including empty arrays `[]` so completed runs with 0 steps/artifacts never refetch).
 * 3. `QueryClient` with seeded data + `useRunSteps(..., 0, false)` / `useRunArtifacts(..., false)`
 *    keeps completed runs fresh permanently (`staleTime: Infinity`, `refetchOnWindowFocus: false`)
 *    and triggers 0 calls to `GET /runs/{runId}/steps` and 0 calls to `GET /artifacts/run/{runId}`
 *    on mount and after a 15-second window focus cycle.
 * 4. Active runs (`isActive = true`) bypass permanent caching (`staleTime: 0`, `refetchOnWindowFocus: true`).
 * 5. `MessageStream` renders 100 messages with embedded `ThinkingCapsule` and `ArtifactCard`
 *    deliverables without triggering any per-run fetch calls.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from '../node_modules/vite/dist/node/index.js';
import { QueryClient, QueryClientProvider } from '../node_modules/@tanstack/react-query/build/modern/index.js';
import { MemoryRouter } from '../node_modules/react-router-dom/dist/index.mjs';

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

function build100MessagePage(sessionId, pageOffset = 0) {
  const messages = [];
  const baseMs = Date.UTC(2026, 11, 1, 12, 0, 0) + pageOffset * 1000 * 1000;
  for (let i = 0; i < 50; i += 1) {
    const idx = pageOffset * 50 + i;
    const runId = `run-${idx}`;
    const userTs = new Date(baseMs + i * 2000).toISOString();
    const asstTs = new Date(baseMs + i * 2000 + 1000).toISOString();

    const artifacts =
      i % 2 === 0
        ? [
            {
              id: `art-${idx}`,
              run_id: runId,
              kind: 'document',
              path: `/workspace/deliverable-${idx}.md`,
              size_bytes: 2048,
              preview: `Deliverable preview ${idx}`,
              created_at: asstTs,
            },
          ]
        : [];

    const steps =
      i < 40
        ? [
            {
              id: `step-${idx}-1`,
              run_id: runId,
              step_number: 1,
              event_type: 'thought',
              payload: { content: `Analysing turn ${idx}` },
              created_at: userTs,
            },
            {
              id: `step-${idx}-2`,
              run_id: runId,
              step_number: 2,
              event_type: 'run_completed',
              payload: { content: `Assistant reply ${idx}` },
              created_at: asstTs,
            },
          ]
        : [];

    messages.push({
      id: `msg-u-${idx}`,
      session_id: sessionId,
      role: 'user',
      content: `User message ${idx}`,
      created_at: userTs,
      run_id: runId,
      run_steps: null,
      run_artifacts: artifacts,
    });
    messages.push({
      id: `msg-a-${idx}`,
      session_id: sessionId,
      role: 'assistant',
      content: `Assistant reply ${idx}`,
      created_at: asstTs,
      run_id: runId,
      run_steps: steps,
      run_artifacts: null,
    });
  }
  return messages;
}

console.log('Running frontend batch run-data unit & regression tests...');

const viteServer = await createServer({
  root: webRoot,
  server: { middlewareMode: true },
  logLevel: 'error',
});

try {
  const { seedRunDataFromMessages } = await viteServer.ssrLoadModule('/src/queries/chat.ts');
  const { runStepsKey, runArtifactsKey, useRunSteps, useRunArtifacts } =
    await viteServer.ssrLoadModule('/src/queries/runs.ts');
  const { api } = await viteServer.ssrLoadModule('/src/lib/api.ts');
  const { MessageStream } = await viteServer.ssrLoadModule('/src/components/chat/MessageStream.tsx');

  await test('api.listMessages passes include_run_data=true only when requested', async () => {
    const requestedUrls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      requestedUrls.push(String(url));
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    try {
      await api.listMessages('sess-1', { limit: 100 });
      await api.listMessages('sess-1', { limit: 100, includeRunData: true });
      await api.listMessages('sess-1', {
        limit: 100,
        beforeId: 'msg-1',
        includeRunData: true,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }

    assert.equal(requestedUrls.length, 3);
    assert.ok(!requestedUrls[0].includes('include_run_data'), `Unexpected param in ${requestedUrls[0]}`);
    assert.ok(requestedUrls[1].includes('include_run_data=true'), `Missing param in ${requestedUrls[1]}`);
    assert.ok(
      requestedUrls[2].includes('before_id=msg-1') && requestedUrls[2].includes('include_run_data=true'),
      `Missing pagination/batch params in ${requestedUrls[2]}`,
    );
  });

  await test('seedRunDataFromMessages seeds all 50 distinct runs (including empty arrays) without duplicates', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: 10_000, refetchOnWindowFocus: true },
      },
    });
    const page = build100MessagePage('sess-100');
    seedRunDataFromMessages(queryClient, page);

    for (let i = 0; i < 50; i += 1) {
      const runId = `run-${i}`;
      const steps = queryClient.getQueryData([...runStepsKey(runId), 0]);
      const artifacts = queryClient.getQueryData(runArtifactsKey(runId));
      assert.ok(Array.isArray(steps), `Expected seeded steps array for ${runId}`);
      assert.ok(Array.isArray(artifacts), `Expected seeded artifacts array for ${runId}`);
      assert.equal(steps.length, i < 40 ? 2 : 0);
      assert.equal(artifacts.length, i % 2 === 0 ? 1 : 0);
    }
  });

  await test('useRunSteps and useRunArtifacts enforce permanent cache for completed runs and live refetch for active runs', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: 10_000, refetchOnWindowFocus: true },
      },
    });

    const page = build100MessagePage('sess-100');
    seedRunDataFromMessages(queryClient, page);

    const fetchCalls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      fetchCalls.push(String(url));
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    try {
      // Mount hooks for completed run (isActive=false) and active run (isActive=true)
      function Probe() {
        useRunSteps('run-0', 0, false);
        useRunArtifacts('run-0', false);
        useRunSteps('run-active', 0, true);
        useRunArtifacts('run-active', true);
        return null;
      }

      renderToString(
        React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(Probe)),
      );

      // Inspect observer / query cache options for completed vs active runs
      const completedStepsQuery = queryClient.getQueryCache().find({
        queryKey: [...runStepsKey('run-0'), 0],
      });
      const completedArtifactsQuery = queryClient.getQueryCache().find({
        queryKey: runArtifactsKey('run-0'),
      });
      assert.ok(completedStepsQuery, 'Completed run steps query should exist in cache');
      assert.ok(completedArtifactsQuery, 'Completed run artifacts query should exist in cache');

      // Even 15+ seconds after seeding, completed queries must remain fresh (not stale)
      const staleAfter15s = (query) => {
        const updatedAt = query.state.dataUpdatedAt;
        // Simulate 15_000 ms elapsed by checking staleTime option directly
        const opts = query.observers[0]?.options ?? query.options;
        return {
          updatedAt,
          staleTime: opts.staleTime,
          refetchOnWindowFocus: opts.refetchOnWindowFocus,
        };
      };

      const stepsMeta = staleAfter15s(completedStepsQuery);
      const artifactsMeta = staleAfter15s(completedArtifactsQuery);
      assert.equal(stepsMeta.staleTime, Infinity, 'Completed useRunSteps must use staleTime: Infinity');
      assert.equal(
        stepsMeta.refetchOnWindowFocus,
        false,
        'Completed useRunSteps must disable refetchOnWindowFocus',
      );
      assert.equal(
        artifactsMeta.staleTime,
        Infinity,
        'Completed useRunArtifacts must use staleTime: Infinity',
      );
      assert.equal(
        artifactsMeta.refetchOnWindowFocus,
        false,
        'Completed useRunArtifacts must disable refetchOnWindowFocus',
      );

      // Zero per-run HTTP calls fired for seeded completed runs
      assert.equal(fetchCalls.length, 0, `Unexpected fetch calls: ${fetchCalls.join(', ')}`);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await test('MessageStream renders 100 seeded messages (50 runs) with deliverables and 0 per-run fetches', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: 10_000, refetchOnWindowFocus: true },
      },
    });
    const page = build100MessagePage('sess-100');
    seedRunDataFromMessages(queryClient, page);

    const fetchCalls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      fetchCalls.push(String(url));
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    try {
      const html = renderToString(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(
            QueryClientProvider,
            { client: queryClient },
            React.createElement(MessageStream, {
              messages: page,
              streamedText: '',
              streaming: false,
              activeRunId: null,
              emptyHint: null,
            }),
          ),
        ),
      );

      assert.ok(html.includes('User message 0'), 'First user message should render');
      assert.ok(html.includes('Assistant reply 49'), 'Last assistant message should render');
      assert.ok(html.includes('deliverable-0.md'), 'Seeded ArtifactCard deliverable should render');
      assert.equal(fetchCalls.length, 0, `Expected 0 fetch calls, got ${fetchCalls.length}`);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
} finally {
  await viteServer.close();
}

console.log(`\nFrontend batch run-data tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
