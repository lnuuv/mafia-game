import { NextResponse, type NextRequest } from 'next/server';
import { signUpSchema } from '@/lib/account';
import { accountView, emailKey, signUp, startSession } from '@/server/account';
import { clientKey, handler, rateLimit, readJson } from '@/server/http';

/** Creates an account (email, password, username, name, age) and signs it in. */
export const POST = handler(async (req: NextRequest) => {
  await rateLimit(`signup:${clientKey(req)}`, 3600, 5);
  const input = signUpSchema.parse(await readJson(req, 4096));
  await rateLimit(`signup-email:${emailKey(input.email)}`, 3600, 5);
  const profile = await signUp(input);
  const res = NextResponse.json({ account: accountView(profile) }, { status: 201 });
  await startSession(res, profile.id);
  return res;
});
