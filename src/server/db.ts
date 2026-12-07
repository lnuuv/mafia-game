import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { serverEnv } from './env';
import { ApiError } from './errors';

let client: SupabaseClient | null = null;

/**
 * Privileged database client used only on the server. It authenticates with
 * the server key header checked by RLS (`private.is_server()`), or with the
 * service-role key when one is configured.
 */
export function db(): SupabaseClient {
  if (client) return client;
  const env = serverEnv();
  const key = env.serviceRoleKey ?? env.publishableKey;
  client = createClient(env.url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: env.serverKey ? { 'x-mafia-server-key': env.serverKey } : {} },
    realtime: { params: { eventsPerSecond: 5 } },
  });
  return client;
}

/** Throws a generic server error, logging the underlying cause. */
export function dbFail(context: string, error: unknown): never {
  console.error(`[db] ${context}`, error);
  throw new ApiError('SERVER_ERROR', 500);
}

export function isUniqueViolation(error: { code?: string } | null | undefined): boolean {
  return error?.code === '23505';
}

/** bytea <-> Buffer helpers (PostgREST returns bytea as "\x..." hex). */
export function toBytea(buf: Buffer): string {
  return `\\x${buf.toString('hex')}`;
}

export function fromBytea(value: string): Buffer {
  return Buffer.from(value.startsWith('\\x') ? value.slice(2) : value, 'hex');
}
