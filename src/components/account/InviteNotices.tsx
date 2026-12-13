'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAccount } from '@/client/account';
import { api, errorCode } from '@/client/api';
import { canVibrate, chime } from '@/client/feedback';
import { getPrefs } from '@/client/prefs';
import { rememberRoom } from '@/client/recent';
import { subscribeUser } from '@/client/realtime';
import { ErrorNote, Spinner } from '@/components/ui';
import { BellIcon } from '@/components/icons';
import type { RoomInviteView } from '@/lib/account';

const POLL_MS = 60_000;

/** A short buzz (or chime) when a new invitation arrives. */
function notify(): void {
  if (getPrefs().vibration && canVibrate()) navigator.vibrate([120, 60, 120]);
  else chime();
}

/**
 * "Come and play" notices from friends, on every page while signed in.
 * A ping on the account's channel (or a slow poll) fetches the list.
 */
export function InviteNotices() {
  const { account } = useAccount();
  if (!account) return null;
  return <Notices channel={account.channel} />;
}

function Notices({ channel }: { channel: string }) {
  const t = useTranslations('invites');
  const locale = useLocale() as 'ar' | 'en';
  const router = useRouter();
  const pathname = usePathname();
  const [invites, setInvites] = useState<RoomInviteView[]>([]);
  const [busy, setBusy] = useState<'join' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const seen = useRef<Set<string> | null>(null);

  const load = useCallback(() => {
    api<{ invites: RoomInviteView[] }>('/api/account/invites')
      .then((r) => {
        // Buzz for invitations that arrive while the app is open (not for ones already waiting).
        if (seen.current && r.invites.some((i) => !seen.current!.has(i.id))) notify();
        seen.current = new Set(r.invites.map((i) => i.id));
        setInvites(r.invites);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const off = subscribeUser(channel, load);
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(), POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      off();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [channel, load]);

  // Not while already in that room.
  const invite = invites.find((i) => pathname !== `/room/${i.room.code}`);
  if (!invite) return null;

  async function answer(action: 'accept' | 'decline') {
    if (!invite) return;
    setBusy(action === 'accept' ? 'join' : 'decline');
    setError(null);
    try {
      if (action === 'decline') {
        await api('/api/account/invites', { method: 'POST', json: { id: invite.id, action, language: locale } });
      } else {
        const res = await api<{ code: string }>('/api/account/invites', { method: 'POST', json: { id: invite.id, action, language: locale } });
        rememberRoom(res.code, invite.room.name);
        router.push(`/room/${res.code}`);
      }
      setInvites((list) => list.filter((i) => i.id !== invite.id));
    } catch (err) {
      const code = errorCode(err);
      if (code === 'NAME_TAKEN') {
        // Someone in the room already uses this name: pick another one on the join screen.
        setInvites((list) => list.filter((i) => i.id !== invite.id));
        router.push(`/room/${invite.room.code}`);
      } else {
        setError(code);
        if (code === 'INVITE_EXPIRED' || code === 'ROOM_IN_GAME' || code === 'ROOM_NOT_FOUND') {
          window.setTimeout(() => setInvites((list) => list.filter((i) => i.id !== invite.id)), 2500);
        }
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center px-3">
      <div role="alertdialog" aria-live="polite" className="pointer-events-auto panel panel-strong w-full max-w-md space-y-3 p-4 shadow-2xl">
        <p className="flex items-start gap-2 font-semibold">
          <BellIcon className="mt-1 text-gold" />
          <span>{t('notice', { name: invite.from, room: invite.room.name })}</span>
        </p>
        <ErrorNote code={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => void answer('decline')}>
            {busy === 'decline' && <Spinner />} {t('decline')}
          </button>
          <button type="button" className="btn btn-gold btn-sm" disabled={busy !== null} onClick={() => void answer('accept')}>
            {busy === 'join' && <Spinner />} {t('join')}
          </button>
        </div>
      </div>
    </div>
  );
}
