import { NextResponse, type NextRequest } from 'next/server';
import { clearAccountCookie, currentAccount, endSession } from '@/server/account';
import { handler } from '@/server/http';

export const POST = handler(async (req: NextRequest) => {
  const session = await currentAccount(req);
  if (session) await endSession(session);
  const res = NextResponse.json({ account: null });
  clearAccountCookie(res);
  return res;
});
