import { NextResponse } from 'next/server';
import { db } from '@/server/db';

/** Liveness + configuration check (no secrets in the response). */
export async function GET(): Promise<Response> {
  let database = false;
  let configured = true;
  try {
    const { error } = await db().from('roles').select('id').limit(1);
    database = !error;
  } catch {
    configured = false;
  }
  return NextResponse.json(
    { ok: configured && database, configured, database, time: new Date().toISOString() },
    { status: configured && database ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
