import { NextResponse, type NextRequest } from 'next/server';
import { forgotSchema } from '@/lib/account';
import { emailKey, sendResetCode } from '@/server/account';
import { clientKey, handler, rateLimit, readJson } from '@/server/http';

/** Emails a password reset code. The answer is the same whether or not the email has an account. */
export const POST = handler(async (req: NextRequest) => {
  await rateLimit(`forgot:${clientKey(req)}`, 3600, 8);
  const { email } = forgotSchema.parse(await readJson(req, 4096));
  await rateLimit(`forgot-email:${emailKey(email)}`, 3600, 3);
  await sendResetCode(email);
  return NextResponse.json({ sent: true });
});
