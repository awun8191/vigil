/**
 * SSE stream helper on expo/fetch (React Native core fetch has no body
 * stream). Supports Last-Event-ID resume. No live wiring in this task —
 * chat and runs will use this later.
 *
 * `parseSseBuffer` is the pure, node-testable parser core: feed it text
 * chunks, it emits complete events and keeps the remainder.
 */

export interface SseEvent {
  event: string;
  data: string;
  id: string | null;
}

export interface SseStreamOptions {
  headers?: Record<string, string>;
  lastEventId?: string | null;
  signal?: AbortSignal;
  onEvent: (event: SseEvent) => void;
  onDone?: () => void;
  onError?: (error: Error) => void;
}

/**
 * Pure incremental SSE parser. Returns complete events plus the
 * unconsumed tail to prepend to the next chunk.
 */
export function parseSseBuffer(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  // Split on blank lines (LF or CRLF); the last part may be incomplete.
  const parts = buffer.split(/\r?\n\r?\n/);
  const rest = parts.pop() ?? '';
  for (const part of parts) {
    let event = 'message';
    let data: string[] = [];
    let id: string | null = null;
    for (const rawLine of part.split(/\r?\n/)) {
      const line = rawLine.startsWith(':') ? null : rawLine; // comment/heartbeat
      if (line === null) continue;
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'event') event = value || 'message';
      else if (field === 'data') data.push(value);
      else if (field === 'id') id = value || null;
    }
    if (data.length > 0) {
      events.push({ event, data: data.join('\n'), id });
    }
  }
  return { events, rest };
}

export async function streamSse(url: string, options: SseStreamOptions): Promise<void> {
  // expo/fetch gives a web-Response with a streaming reader; the RN core
  // fetch resolves the body only when fully received.
  const { fetch: expoFetch } = await import('expo/fetch');
  const headers: Record<string, string> = {
    Accept: 'text/event-stream',
    // Android TransparentCompressionInterceptor advertises br and buffers
    // small SSE chunks until close; pin to gzip/identity so deltas flush.
    'Accept-Encoding': 'gzip, identity',
    ...(options.headers ?? {}),
  };
  if (options.lastEventId) headers['Last-Event-ID'] = options.lastEventId;

  let response: Response;
  try {
    response = await expoFetch(url, { headers, signal: options.signal });
  } catch (error) {
    options.onError?.(error instanceof Error ? error : new Error('Stream connection failed'));
    return;
  }
  if (!response.ok || !response.body) {
    options.onError?.(new Error(`Stream failed with status ${response.status}`));
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let tail = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      tail += decoder.decode(value, { stream: true });
      const { events, rest } = parseSseBuffer(tail);
      tail = rest;
      for (const event of events) options.onEvent(event);
    }
    if (tail.trim()) {
      const { events } = parseSseBuffer(`${tail}\n\n`);
      for (const event of events) options.onEvent(event);
    }
    options.onDone?.();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    options.onError?.(error instanceof Error ? error : new Error('Stream read failed'));
  } finally {
    reader.releaseLock();
  }
}
