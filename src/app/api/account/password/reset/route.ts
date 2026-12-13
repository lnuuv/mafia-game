import { NextResponse, type NextRequest } from 'next/server';
import { resetSchema } from '@/lib/account';
import { accountView, emailKey, resetPassword, startSession } from '@/server/account';
import { clientKey, handler, rateLimit, readJson } from '@/server/http';

/** Sets a new password with the emailed code and signs in (every other device is signed out). */
export const POST = handler(async (req: NextRequest) => {
  await rateLimit(`reset:${clientKey(req)}`, 600, 10);
  const input = resetSchema.parse(await readJson(req, 4096));
  // Few tries per email: a 6-digit code cannot be guessed at this pace.
  await rateLimit(`reset-email:${emailKey(input.email)}`, 600, 5);
  const profile = await resetPassword(input.email, input.code, input.password);
  const res = NextResponse.json({ account: accountView(profile) });
  await startSession(res, profile.id);
  return res;
});
