import 'server-only';
import { createClient, type AuthError, type SupabaseClient } from '@supabase/supabase-js';
import type { NextRequest, NextResponse } from 'next/server';
import { usernameKey, type AccountView } from '@/lib/account';
import { randomCode, randomToken, sha256Hex } from './crypto';
import { db, dbFail, isUniqueViolation } from './db';
import { serverEnv } from './env';
import { ApiError } from './errors';

/**
 * Player accounts.
 *
 * Supabase Auth owns the email and password: it stores only a bcrypt hash
 * of the password and sends the 6-digit password reset code. The server
 * talks to it on the player's behalf and never keeps a Supabase session:
 * after each sign-in it opens its own session instead, a random 256-bit
 * token in an httpOnly cookie whose SHA-256 hash is stored in
 * `account_sessions` (the same design as room seats).
 */

export const ACCOUNT_COOKIE = 'mf_account';
const SESSION_DAYS = 180;
/** Extend a session (and its cookie) when it was last extended this long ago. */
const REFRESH_AFTER_MS = 7 * 24 * 3600 * 1000;

export const PROFILE_COLS = 'id, email, username, username_key, full_name, age, friend_code, channel_id, created_at';

export interface ProfileRow {
  id: string;
  email: string;
  username: string;
  username_key: string;
  full_name: string;
  age: number;
  friend_code: string;
  channel_id: string;
  created_at: string;
}

export interface AccountSession {
  sessionId: string;
  token: string;
  refreshedAt: string;
  profile: ProfileRow;
}

export function accountView(p: ProfileRow): AccountView {
  return {
    username: p.username,
    fullName: p.full_name,
    age: p.age,
    email: p.email,
    friendCode: p.friend_code,
    channel: p.channel_id,
  };
}

/** A fresh Supabase Auth client per call: it holds one player's session in memory only. */
function authClient(): SupabaseClient {
  const env = serverEnv();
  return createClient(env.url, env.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Maps Supabase Auth errors to the game's error codes. */
function authFail(context: string, error: AuthError): never {
  switch (error.code) {
    case 'user_already_exists':
    case 'email_exists':
      throw new ApiError('EMAIL_TAKEN', 409);
    case 'weak_password':
      throw new ApiError('WEAK_PASSWORD', 400);
    case 'same_password':
      throw new ApiError('SAME_PASSWORD', 400);
    case 'invalid_credentials':
      throw new ApiError('INVALID_LOGIN', 401);
    case 'email_not_confirmed':
      throw new ApiError('ACCOUNT_INCOMPLETE', 409);
    case 'otp_expired':
      throw new ApiError('CODE_INVALID', 400);
    case 'signup_disabled':
    case 'email_provider_disabled':
      throw new ApiError('SIGNUP_CLOSED', 503);
    case 'email_address_invalid':
    case 'validation_failed':
      throw new ApiError('INVALID_INPUT', 400, { field: 'email' });
    case 'email_address_not_authorized':
      throw new ApiError('EMAIL_NOT_SENT', 503);
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      throw new ApiError('RATE_LIMITED', 429);
  }
  if (error.status === 429) throw new ApiError('RATE_LIMITED', 429);
  if (/sending|smtp|email/i.test(error.message) && (error.status ?? 500) >= 500) {
    console.error(`[account] ${context}: email not sent`, error.message);
    throw new ApiError('EMAIL_NOT_SENT', 503);
  }
  console.error(`[account] ${context}`, error.status, error.code, error.message);
  throw new ApiError('SERVER_ERROR', 500);
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

function setAccountCookie(res: NextResponse, token: string): void {
  res.cookies.set(ACCOUNT_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 3600,
  });
}

export function clearAccountCookie(res: NextResponse): void {
  res.cookies.set(ACCOUNT_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
}

function expiry(): string {
  return new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000).toISOString();
}

/** Opens a game session for the account and sets its cookie on the response. */
export async function startSession(res: NextResponse, userId: string): Promise<void> {
  const token = randomToken(32);
  const { error } = await db()
    .from('account_sessions')
    .insert({ user_id: userId, token_hash: sha256Hex(token), expires_at: expiry() });
  if (error) dbFail('startSession', error);
  setAccountCookie(res, token);
}

/** The signed-in account of this request, or null. */
export async function currentAccount(req: NextRequest): Promise<AccountSession | null> {
  const token = req.cookies.get(ACCOUNT_COOKIE)?.value;
  if (!token || token.length < 20 || token.length > 100) return null;
  const { data, error } = await db()
    .from('account_sessions')
    .select(`id, refreshed_at, expires_at, profile:profiles (${PROFILE_COLS})`)
    .eq('token_hash', sha256Hex(token))
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) dbFail('currentAccount', error);
  const row = data as { id: string; refreshed_at: string; profile: ProfileRow | null } | null;
  if (!row?.profile) return null;
  return { sessionId: row.id, token, refreshedAt: row.refreshed_at, profile: row.profile };
}

export async function requireAccount(req: NextRequest): Promise<AccountSession> {
  const session = await currentAccount(req);
  if (!session) throw new ApiError('NOT_SIGNED_IN', 401);
  return session;
}

/** Keeps an active player signed in: pushes the expiry forward about once a week. */
export async function refreshSession(res: NextResponse, session: AccountSession): Promise<void> {
  if (Date.now() - new Date(session.refreshedAt).getTime() < REFRESH_AFTER_MS) return;
  const { error } = await db()
    .from('account_sessions')
    .update({ refreshed_at: new Date().toISOString(), expires_at: expiry() })
    .eq('id', session.sessionId);
  if (error) {
    console.warn('[account] refresh failed', error.message);
    return;
  }
  setAccountCookie(res, session.token);
}

export async function endSession(session: AccountSession): Promise<void> {
  const { error } = await db().from('account_sessions').delete().eq('id', session.sessionId);
  if (error) dbFail('endSession', error);
}

async function endAllSessions(userId: string): Promise<void> {
  const { error } = await db().from('account_sessions').delete().eq('user_id', userId);
  if (error) dbFail('endAllSessions', error);
}

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

async function loadProfile(userId: string): Promise<ProfileRow | null> {
  const { data, error } = await db().from('profiles').select(PROFILE_COLS).eq('id', userId).maybeSingle();
  if (error) dbFail('loadProfile', error);
  return (data as ProfileRow | null) ?? null;
}

async function assertUsernameFree(key: string, exceptUserId?: string): Promise<void> {
  let query = db().from('profiles').select('id').eq('username_key', key);
  if (exceptUserId) query = query.neq('id', exceptUserId);
  const { data, error } = await query.limit(1);
  if (error) dbFail('assertUsernameFree', error);
  if (data && data.length > 0) throw new ApiError('USERNAME_TAKEN', 409);
}

/** Removes a sign-in account (cascades to its profile, sessions and friends). */
async function deleteAuthUser(userId: string): Promise<void> {
  const { error } = await db().rpc('delete_auth_user', { p_user_id: userId });
  if (error) dbFail('deleteAuthUser', error);
}

async function insertProfile(row: {
  id: string;
  email: string;
  username: string;
  full_name: string;
  age: number;
}): Promise<ProfileRow> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error } = await db()
      .from('profiles')
      .insert({ ...row, username_key: usernameKey(row.username), friend_code: randomCode(8) })
      .select(PROFILE_COLS)
      .single();
    if (!error) return data as ProfileRow;
    if (isUniqueViolation(error) && /friend_code/.test(error.message)) continue; // rare: draw another ID
    if (isUniqueViolation(error)) throw new ApiError('USERNAME_TAKEN', 409);
    dbFail('insertProfile', error);
  }
  throw new ApiError('SERVER_ERROR', 500);
}

// ---------------------------------------------------------------------------
// Sign up, sign in, password reset
// ---------------------------------------------------------------------------

export async function signUp(input: {
  email: string;
  password: string;
  username: string;
  fullName: string;
  age: number;
  language: 'ar' | 'en';
}): Promise<ProfileRow> {
  await assertUsernameFree(usernameKey(input.username));
  const sb = authClient();
  const { data, error } = await sb.auth.signUp({
    email: input.email,
    password: input.password,
    options: { data: { lang: input.language } },
  });
  if (error) authFail('signUp', error);
  if (!data.user || !data.session) {
    // "Confirm email" is still on in Supabase: the account cannot be used yet.
    console.error('[account] sign-up returned no session: turn off "Confirm email" in Supabase Auth');
    throw new ApiError('SIGNUP_CLOSED', 503);
  }
  const userId = data.user.id;
  await sb.auth.signOut({ scope: 'local' }).catch(() => undefined);
  try {
    return await insertProfile({
      id: userId,
      email: input.email,
      username: input.username,
      full_name: input.fullName,
      age: input.age,
    });
  } catch (err) {
    // Undo the half-made account so the email can be used again.
    await deleteAuthUser(userId).catch((e) => console.error('[account] undo sign-up failed', e));
    throw err;
  }
}

/** Checks an email and password with Supabase Auth; returns the auth user's id and email. */
async function checkPassword(email: string, password: string): Promise<{ id: string; email: string }> {
  const sb = authClient();
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) authFail('signIn', error);
  await sb.auth.signOut({ scope: 'local' }).catch(() => undefined);
  return { id: data.user.id, email: data.user.email ?? email };
}

export async function signIn(email: string, password: string): Promise<ProfileRow> {
  const user = await checkPassword(email, password);
  const profile = await loadProfile(user.id);
  if (!profile) {
    // A sign-up that failed half way: remove it so the player can start again.
    await deleteAuthUser(user.id);
    throw new ApiError('ACCOUNT_INCOMPLETE', 409);
  }
  if (profile.email !== user.email) {
    await db().from('profiles').update({ email: user.email }).eq('id', profile.id);
    profile.email = user.email;
  }
  return profile;
}

/** Emails a reset code. Succeeds whether or not the email has an account. */
export async function sendResetCode(email: string): Promise<void> {
  const { error } = await authClient().auth.resetPasswordForEmail(email);
  if (error && error.code !== 'user_not_found') authFail('sendResetCode', error);
}

/** Sets a new password with the emailed code, signs out every other device, and returns the profile. */
export async function resetPassword(email: string, code: string, password: string): Promise<ProfileRow> {
  const sb = authClient();
  const { data, error } = await sb.auth.verifyOtp({ email, token: code, type: 'recovery' });
  if (error) {
    if (error.status === 429) throw new ApiError('RATE_LIMITED', 429);
    if (error.code === 'otp_expired' || error.status === 403 || error.status === 400 || error.status === 401) {
      throw new ApiError('CODE_INVALID', 400);
    }
    authFail('verifyOtp', error);
  }
  if (!data.user || !data.session) throw new ApiError('CODE_INVALID', 400);
  const { error: updateError } = await sb.auth.updateUser({ password });
  if (updateError) authFail('updatePassword', updateError);
  await sb.auth.signOut({ scope: 'global' }).catch(() => undefined);
  const userId = data.user.id;
  await endAllSessions(userId);
  const profile = await loadProfile(userId);
  if (!profile) {
    await deleteAuthUser(userId);
    throw new ApiError('ACCOUNT_INCOMPLETE', 409);
  }
  return profile;
}

export async function updateProfile(
  profile: ProfileRow,
  patch: { username?: string; fullName?: string; age?: number },
): Promise<ProfileRow> {
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.username !== undefined && patch.username !== profile.username) {
    const key = usernameKey(patch.username);
    if (key !== profile.username_key) await assertUsernameFree(key, profile.id);
    update.username = patch.username;
    update.username_key = key;
  }
  if (patch.fullName !== undefined) update.full_name = patch.fullName;
  if (patch.age !== undefined) update.age = patch.age;
  const { data, error } = await db().from('profiles').update(update).eq('id', profile.id).select(PROFILE_COLS).single();
  if (error && isUniqueViolation(error)) throw new ApiError('USERNAME_TAKEN', 409);
  if (error) dbFail('updateProfile', error);
  return data as ProfileRow;
}

/** Deletes the account after checking its password again. */
export async function deleteAccount(profile: ProfileRow, password: string): Promise<void> {
  const user = await checkPassword(profile.email, password);
  if (user.id !== profile.id) throw new ApiError('INVALID_LOGIN', 401);
  await deleteAuthUser(profile.id);
}

// ---------------------------------------------------------------------------
// Lookups used by friends and rooms
// ---------------------------------------------------------------------------

export async function findProfileByFriendCode(code: string): Promise<ProfileRow | null> {
  const { data, error } = await db().from('profiles').select(PROFILE_COLS).eq('friend_code', code).maybeSingle();
  if (error) dbFail('findProfileByFriendCode', error);
  return (data as ProfileRow | null) ?? null;
}

/** Rate-limit key for an email address (hashed, so the table holds no addresses). */
export function emailKey(email: string): string {
  return sha256Hex(`email:${email}`).slice(0, 32);
}

