import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { ZodError } from 'zod';
import { EngineError } from '@/engine/errors';
import { sha256Hex } from './crypto';
import { db } from './db';
import { ApiError } from './errors';

export interface ErrorBody {
  error: { code: string; details?: Record<string, unknown> };
}

const ENGINE_STATUS: Record<string, number> = {
  NOT_ALLOWED: 403,
  NOT_FOUND: 404,
  GAME_OVER: 409,
  ALREADY_SUBMITTED: 409,
};

export function errorResponse(err: unknown): NextResponse<ErrorBody> {
  if (err instanceof ApiError) {
    return NextResponse.json({ error: { code: err.code, details: err.details } }, { status: err.status });
  }
  if (err instanceof EngineError) {
    return NextResponse.json({ error: { code: err.code, details: err.details } }, { status: ENGINE_STATUS[err.code] ?? 400 });
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      { error: { code: 'INVALID_INPUT', details: { issues: err.issues.map((i) => ({ path: i.path.join('.'), code: i.code })) } } },
      { status: 400 },
    );
  }
  console.error('[api] unexpected error', err);
  return NextResponse.json({ error: { code: 'SERVER_ERROR' } }, { status: 500 });
}

/**
 * Rejects state-changing requests sent by other websites (defence in depth on
 * top of SameSite cookies): browsers always attach Origin / Sec-Fetch-Site.
 */
function assertSameOrigin(req: Request): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
  const site = req.headers.get('sec-fetch-site');
  if (site === 'cross-site') throw new ApiError('FORBIDDEN', 403);
  const origin = req.headers.get('origin');
  if (!origin) return; // non-browser clients
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ApiError('FORBIDDEN', 403);
  }
  if (!host || originHost !== host) throw new ApiError('FORBIDDEN', 403);
}

/** Wraps a route handler with uniform error handling, origin checks and no-store caching. */
export function handler<Args extends unknown[]>(fn: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      if (args[0] instanceof Request) assertSameOrigin(args[0]);
      const res = await fn(...args);
      res.headers.set('Cache-Control', 'no-store');
      return res;
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export async function readJson(req: NextRequest, maxBytes = 64 * 1024): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxBytes) throw new ApiError('INVALID_INPUT', 413);
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError('INVALID_INPUT', 400);
  }
}

/** Privacy-preserving client key for rate limiting (hashed IP). */
export function clientKey(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = fwd || req.headers.get('x-real-ip') || 'local';
  return sha256Hex(`ip:${ip}`).slice(0, 32);
}

/** Fixed-window rate limit stored in Postgres (works across serverless instances). */
export async function rateLimit(key: string, windowSeconds: number, max: number): Promise<void> {
  const { data, error } = await db().rpc('hit_rate_limit', { p_key: key, p_window_seconds: windowSeconds, p_max: max });
  if (error) {
    console.warn('[rate-limit] check failed, allowing request', error.message);
    return;
  }
  if (data === false) throw new ApiError('RATE_LIMITED', 429);
}

export function siteOrigin(req: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/$/, '');
  return req.nextUrl.origin;
}
