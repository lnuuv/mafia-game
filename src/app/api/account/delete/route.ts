import { NextResponse, type NextRequest } from 'next/server';
import { deleteAccountSchema } from '@/lib/account';
import { clearAccountCookie, deleteAccount, requireAccount } from '@/server/account';
import { handler, rateLimit, readJson } from '@/server/http';

/** Deletes the account and everything tied to it, after checking the password again. */
export const POST = handler(async (req: NextRequest) => {
  const session = await requireAccount(req);
  await rateLimit(`delete:${session.profile.id}`, 600, 5);
  const { password } = deleteAccountSchema.parse(await readJson(req, 4096));
  await deleteAccount(session.profile, password);
  const res = NextResponse.json({ account: null });
  clearAccountCookie(res);
  return res;
});
