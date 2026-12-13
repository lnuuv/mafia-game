'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { useAccount } from '@/client/account';
import { api, errorCode } from '@/client/api';
import { ErrorNote, Section, Spinner } from '../ui';
import { useRoomCtx } from '../game/context';
import { CheckIcon, UserPlusIcon, UsersIcon } from '@/components/icons';
import type { RoomFriend } from '@/lib/account';

/** Lobby list of the player's friends with an "invite" button each. */
export function FriendInvitePanel() {
  const t = useTranslations('invites');
  const ta = useTranslations('account');
  const { view } = useRoomCtx();
  const { status, account } = useAccount();
  const open = view.room.status === 'lobby' && (view.me.canManage || (view.room.allowJoinByCode && !view.room.locked));
  if (view.room.mode === 'single_device' || !open || status === 'unknown') return null;
  if (!account) {
    return (
      <p className="panel flex flex-wrap items-center justify-between gap-2 p-4 text-sm text-muted">
        <span>
          <UsersIcon className="me-1 text-gold" /> {t('signIn')}
        </span>
        <Link href={`/account?next=${encodeURIComponent(`/room/${view.room.code}`)}`} className="btn btn-outline btn-sm">
          {ta('signIn')}
        </Link>
      </p>
    );
  }
  return <FriendList code={view.room.code} membersKey={view.members.map((m) => m.id).join(',')} />;
}

function FriendList({ code, membersKey }: { code: string; membersKey: string }) {
  const t = useTranslations('invites');
  const [friends, setFriends] = useState<RoomFriend[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ canInvite: boolean; friends: RoomFriend[] }>(`/api/rooms/${code}/friends`)
      .then((r) => setFriends(r.canInvite ? r.friends : []))
      .catch((err) => setError(errorCode(err)));
  }, [code]);

  // Reload when someone joins or leaves (a friend may have just come in).
  useEffect(() => {
    load();
  }, [load, membersKey]);

  async function invite(friend: string) {
    setBusy(friend);
    setError(null);
    try {
      const r = await api<{ friends: RoomFriend[] }>(`/api/rooms/${code}/friends`, { method: 'POST', json: { friend } });
      setFriends(r.friends);
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Section
      title={
        <>
          <UserPlusIcon className="text-gold" /> {t('title')}
        </>
      }
      defaultOpen
    >
      <p className="mb-2 text-xs text-muted">{t('hint')}</p>
      <ErrorNote code={error} />
      {!friends ? (
        <div className="flex justify-center py-3">
          <Spinner />
        </div>
      ) : friends.length === 0 ? (
        <p className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm text-muted">
          {t('noFriends')}
          <Link href="/friends" className="btn btn-outline btn-sm">
            {t('addFriends')}
          </Link>
        </p>
      ) : (
        <ul className="max-h-72 divide-y divide-gold/10 overflow-y-auto">
          {friends.map((f) => (
            <li key={f.code} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate font-semibold">{f.username}</span>
              {f.state === 'in_room' ? (
                <span className="chip shrink-0">
                  <CheckIcon /> {t('inRoom')}
                </span>
              ) : (
                <button
                  type="button"
                  className={f.state === 'invited' ? 'btn btn-ghost btn-sm shrink-0' : 'btn btn-gold btn-sm shrink-0'}
                  disabled={busy !== null}
                  onClick={() => void invite(f.code)}
                >
                  {busy === f.code ? <Spinner /> : f.state === 'invited' ? <CheckIcon /> : <UserPlusIcon />}{' '}
                  {f.state === 'invited' ? t('invited') : t('invite')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
