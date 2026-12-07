'use client';

import type { ApiErrorBody, RoomView } from '@/lib/room-types';

/** Error thrown for non-2xx API responses (code matches `errors.<code>` in the dictionaries). */
export class ClientApiError extends Error {
  constructor(
    public code: string,
    public status: number,
    public details?: Record<string, unknown>,
  ) {
    super(code);
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: json !== undefined ? { 'Content-Type': 'application/json', ...headers } : headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ClientApiError('NETWORK', 0);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ClientApiError(body?.error?.code ?? 'SERVER_ERROR', res.status, body?.error?.details);
  }
  return (await res.json()) as T;
}

export function sendCommand(code: string, cmd: Record<string, unknown> & { type: string }): Promise<RoomView | { left: true }> {
  return api(`/api/rooms/${code}/command`, { method: 'POST', json: cmd });
}

export function errorCode(err: unknown): string {
  return err instanceof ClientApiError ? err.code : 'SERVER_ERROR';
}
