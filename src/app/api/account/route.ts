import { NextResponse, type NextRequest } from 'next/server';
import { updateProfileSchema } from '@/lib/account';
import { accountView, currentAccount, refreshSession, requireAccount, updateProfile } from '@/server/account';
import { handler, rateLimit, readJson } from '@/server/http';

/** The signed-in account (or null). Also keeps an active session from expiring. */
export const GET = handler(async (req: NextRequest) => {
  const session = await currentAccount(req);
  const res = NextResponse.json({ account: session ? accountView(session.profile) : null });
  if (session) await refreshSession(res, session);
  return res;
});

/** Changes the username, name or age. */
export const PATCH = handler(async (req: NextRequest) => {
  const session = await requireAccount(req);
  await rateLimit(`profile:${session.profile.id}`, 600, 20);
  const patch = updateProfileSchema.parse(await readJson(req, 4096));
  const profile = await updateProfile(session.profile, patch);
  return NextResponse.json({ account: accountView(profile) });
});
