/**
 * Minimal browser preview builder for React Native, mirroring
 * `web/src/components/chat/LiveBrowserCard.tsx:buildBrowserPreviews`.
 *
 * Input is raw `GET /runs/{id}/steps` rows plus `GET /artifacts/run/{id}`
 * rows. Output uses the RN `BrowserPreview` shape with
 * `screenshotArtifactId`; the caller resolves that id to a
 * `screenshotUri` via `artifactStreamUrl` plus auth headers.
 * Node-testable: pure, no React, no network.
 */

export interface RawStep {
  step_number: number;
  event_type: string;
  payload: Record<string, unknown>;
}

export interface RawArtifact {
  id: string;
  path: string;
}

export interface BrowserElement {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tag?: string | null;
  text?: string | null;
  selector?: string | null;
}

export interface BrowserViewport {
  width: number;
  height: number;
}

export interface BrowserActionStep {
  id: string;
  toolName: string;
  label: string;
  url: string;
  status: 'running' | 'error' | 'success';
  screenshotArtifactId: string | null;
  elements?: BrowserElement[];
  viewport?: BrowserViewport | null;
}

export interface BrowserPreview {
  id: string;
  url: string;
  title: string | null;
  status: 'running' | 'error' | 'success';
  statusText: string;
  elementCount?: number;
  elements?: BrowserElement[];
  viewport?: BrowserViewport | null;
  liveViewUrl?: string | null;
  interactiveLiveViewUrl?: string | null;
  expiresAt?: string | null;
  screenshotArtifactId: string | null;
  error?: string | null;
  history: BrowserActionStep[];
}

const BROWSER_TOOL_NAMES = new Set([
  'browser_navigate',
  'browser_snapshot',
  'browser_click',
  'browser_type',
  'browser_scroll',
  'browser_press_key',
  'browser_cua_task',
]);

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function formatActionLabel(toolName: string, args: Record<string, unknown>): string {
  if (toolName === 'browser_navigate') {
    const url = text(args.url);
    return url ? `Open ${url}` : 'Navigate';
  }
  if (toolName === 'browser_click') return 'Click';
  if (toolName === 'browser_type') return 'Type';
  if (toolName === 'browser_scroll') return 'Scroll';
  if (toolName === 'browser_press_key') return 'Key press';
  if (toolName === 'browser_snapshot') return 'Snapshot';
  if (toolName === 'browser_cua_task') return 'CUA task';
  return toolName.replace(/^browser_/, '');
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseViewport(value: unknown): BrowserViewport | null {
  const rec = record(value);
  if (!rec) return null;
  const width = num(rec.width);
  const height = num(rec.height);
  if (width === null || height === null || width <= 0 || height <= 0) return null;
  return { width, height };
}

function parseElements(value: unknown): BrowserElement[] {
  if (!Array.isArray(value)) return [];
  const out: BrowserElement[] = [];
  for (const item of value) {
    const rec = record(item);
    if (!rec) continue;
    const id = text(rec.id);
    const x = num(rec.x);
    const y = num(rec.y);
    if (!id || x === null || y === null) continue;
    const width = num(rec.width) ?? 0;
    const height = num(rec.height) ?? 0;
    out.push({
      id,
      x,
      y,
      width,
      height,
      tag: text(rec.tag),
      text: text(rec.text),
      selector: text(rec.selector),
    });
    if (out.length >= 200) break;
  }
  return out;
}

export function buildBrowserPreviews(
  steps: RawStep[],
  artifacts: RawArtifact[] = [],
): BrowserPreview[] {
  const artifactByPath = new Map(artifacts.map((a) => [a.path, a.id]));
  const items: BrowserPreview[] = [];
  const byCallId = new Map<string, BrowserPreview>();
  let current: BrowserPreview | null = null;

  for (const step of steps) {
    const payload = step.payload ?? {};
    const toolName = text(payload.tool_name);
    if (step.event_type === 'tool_call') {
      if (!toolName || !BROWSER_TOOL_NAMES.has(toolName)) continue;
      const args = record(payload.arguments) ?? {};
      const id = text(payload.tool_call_id) ?? `browser-${step.step_number}`;
      const url: string = text(args.url) ?? current?.url ?? '';
      if (!current) {
        current = {
          id,
          url,
          title: null,
          status: 'running',
          statusText: 'Running',
          elementCount: 0,
          elements: [],
          viewport: null,
          liveViewUrl: null,
          interactiveLiveViewUrl: null,
          expiresAt: null,
          screenshotArtifactId: null,
          error: null,
          history: [],
        };
        items.push(current);
      } else {
        current.status = 'running';
        current.statusText = 'Running';
        if (text(args.url)) current.url = text(args.url)!;
      }
      current.history.push({
        id,
        toolName,
        label: formatActionLabel(toolName, args),
        url,
        status: 'running',
        screenshotArtifactId: null,
      });
      byCallId.set(id, current);
      continue;
    }
    if (step.event_type !== 'tool_result') continue;
    if (!toolName || !BROWSER_TOOL_NAMES.has(toolName)) continue;
    const callId = text(payload.tool_call_id);
    const preview =
      (callId ? byCallId.get(callId) : undefined) ?? current ?? items[items.length - 1];
    if (!preview) continue;
    const result = record(payload.result);
    const content = result ? record(result.content) : null;
    const ok = result?.ok === true;
    preview.status = ok ? 'success' : 'error';
    preview.statusText = ok ? 'Snapshot' : 'Error';
    const url = content ? text(content.url) : null;
    if (url) preview.url = url;
    const title = content ? text(content.title) : null;
    if (title) preview.title = title;
    if (content && Array.isArray(content.elements)) {
      const elements = parseElements(content.elements);
      preview.elements = elements;
      preview.elementCount = elements.length;
    }
    const viewport = content ? parseViewport(content.viewport) : null;
    if (viewport) preview.viewport = viewport;
    if (content) {
      const live = text(content.live_view_url);
      if (live) preview.liveViewUrl = live;
      const interactive = text(content.interactive_live_view_url);
      if (interactive) preview.interactiveLiveViewUrl = interactive;
      const expires = text(content.session_expires_at);
      if (expires) preview.expiresAt = expires;
    }
    if (!ok) {
      preview.error =
        text(result?.error) ?? text(content?.error) ?? 'The browser step failed.';
    } else {
      preview.error = null;
    }
    const path = text(content?.path) ?? text(result?.artifact_ref);
    const artifactId =
      text(content?.artifact_id) ??
      text(result?.artifact_id) ??
      (path ? artifactByPath.get(path) : undefined) ??
      null;
    if (artifactId) preview.screenshotArtifactId = artifactId;
    const entry =
      (callId ? preview.history.find((h) => h.id === callId) : undefined) ??
      preview.history[preview.history.length - 1];
    if (entry) {
      entry.status = ok ? 'success' : 'error';
      entry.url = preview.url;
      if (artifactId) entry.screenshotArtifactId = artifactId;
      if (preview.elements) entry.elements = preview.elements;
      if (preview.viewport) entry.viewport = preview.viewport;
    }
  }

  return items.filter(
    (p) => p.url || p.screenshotArtifactId || p.status === 'error',
  );
}
