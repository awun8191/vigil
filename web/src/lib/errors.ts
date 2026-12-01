import type { ApiErrorEnvelope, FailureClass } from '@/types';

/**
 * The backend returns `{code, message, request_id, details}` for every failure, with the same
 * value echoed in the `X-Request-ID` header. Everything the UI shows the user comes from here.
 */
export class ApiError extends Error {
  readonly code: string;
  readonly requestId: string;
  readonly details: unknown;
  readonly status: number;

  constructor(status: number, envelope: Partial<ApiErrorEnvelope> | null) {
    super(envelope?.message ?? `Request failed with status ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = envelope?.code ?? 'UNKNOWN_ERROR';
    this.requestId = envelope?.request_id ?? '';
    this.details = envelope?.details ?? null;
  }

  get failureClass(): FailureClass {
    if (this.status === 409) return 'replayed';
    return 'rejected';
  }
}

/** Auth specifically, so the router can redirect exactly once and nowhere else. */
export class AuthError extends ApiError {
  constructor(status: number, envelope: Partial<ApiErrorEnvelope> | null) {
    super(status, envelope);
    this.name = 'AuthError';
  }
}

/** The request may or may not have reached the server. Always safe to retry with the same key. */
export class NetworkError extends Error {
  readonly failureClass: FailureClass = 'network';

  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}

export function isAuthError(error: unknown): error is AuthError {
  return error instanceof AuthError;
}

export function failureClassOf(error: unknown): FailureClass {
  if (error instanceof NetworkError) return 'network';
  if (error instanceof ApiError) return error.failureClass;
  return 'rejected';
}

/** Translate raw HTTP/provider error messages into concise, user-safe explanations. */
export function friendlyErrorMessage(
  raw: string,
  opts?: { code?: string; statusCode?: number },
): string {
  const trimmed = raw.trim();
  const code = opts?.code ?? '';
  const status = opts?.statusCode;

  if (
    code === 'LLM_PAYMENT_REQUIRED' ||
    status === 402 ||
    /\b402\b|payment required/i.test(trimmed)
  ) {
    return 'Model provider billing or credit limit reached (HTTP 402). Check your provider plan or API credits.';
  }
  if (
    code === 'LLM_AUTH_ERROR' ||
    status === 401 ||
    status === 403 ||
    /\b401\b.*unauthorized|\b403\b.*forbidden|rejected credentials/i.test(trimmed)
  ) {
    return 'Model provider rejected your API credentials. Verify the configured LLM API key.';
  }
  if (
    code === 'LLM_RATE_LIMITED' ||
    status === 429 ||
    /\b429\b|too many requests|rate limit/i.test(trimmed)
  ) {
    return 'Model provider rate limit reached (HTTP 429). Wait a moment and retry.';
  }
  if (
    code === 'LLM_MODEL_NOT_FOUND' ||
    status === 404 ||
    /not found at .* \(HTTP 404\)/i.test(trimmed)
  ) {
    return 'Configured model or provider endpoint was not found (HTTP 404). Check your model settings.';
  }
  if (code === 'LLM_TIMEOUT' || /timed out|timeout/i.test(trimmed)) {
    return 'The model provider timed out while responding. Please try again.';
  }
  if (
    code === 'LLM_UPSTREAM_UNAVAILABLE' ||
    (status !== undefined && status >= 500) ||
    /\b50[0234]\b|temporarily unavailable/i.test(trimmed)
  ) {
    return 'The model provider is temporarily unavailable. Please try again in a moment.';
  }
  if (code === 'LLM_NETWORK_ERROR' || /could not reach model provider/i.test(trimmed)) {
    return 'Could not reach the model provider. Check your network or provider base URL.';
  }
  // Strip raw httpx URL boilerplate if any other HTTP client error leaks through.
  const withoutUrl = trimmed.replace(/\s*for url\s+'[^']+'[\s\S]*/i, '').trim();
  return withoutUrl || 'Something went wrong.';
}

/** Copy safe to render. Never leaks a stack trace or a raw backend payload. */
export function userMessageOf(error: unknown): string {
  if (error instanceof NetworkError) return "Vigil couldn't be reached. Check the connection.";
  if (error instanceof ApiError) {
    return friendlyErrorMessage(error.message, { statusCode: error.status, code: error.code });
  }
  if (error instanceof Error) return friendlyErrorMessage(error.message);
  return 'Something went wrong.';
}
