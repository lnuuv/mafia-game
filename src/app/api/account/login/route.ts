import { NextResponse, type NextRequest } from 'next/server';
import { signInSchema } from '@/lib/account';
import { accountView, emailKey, signIn, startSession } from '@/server/account';
import { clientKey, handler, rateLimit, readJson } from '@/server/http';

export const POST = handler(async (req: NextRequest) => {
  await rateLimit(`login:${clientKey(req)}`, 600, 20);
  const input = signInSchema.parse(await readJson(req, 4096));
  // Per account too, so guessing one player's password is slow from any number of addresses.
  await rateLimit(`login-email:${emailKey(input.email)}`, 600, 10);
  const profile = await signIn(input.email, input.password);
  const res = NextResponse.json({ account: accountView(profile) });
  await startSession(res, profile.id);
  return res;
});
