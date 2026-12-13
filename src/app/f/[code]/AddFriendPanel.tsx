'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useAccount } from '@/client/account';
import { api, errorCode } from '@/client/api';
import { ErrorNote, FullScreenLoader, Spinner } from '@/components/ui';
import { CheckIcon, UserIcon, UserPlusIcon, UsersIcon } from '@/components/icons';
import { formatFriendCode, type FriendRelation } from '@/lib/account';

interface Found {
  code: string;
  username: string;
  relation: FriendRelation;
}

export function AddFriendPanel({ code }: { code: string | null }) {
  const t = useTranslations('friends');
  const ta = useTranslations('account');
  const { status, account } = useAccount();
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(code ? null : 'FRIEND_NOT_FOUND');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!account || !code) return;
    api<Found>(`/api/friends/${code}`)
      .then(setFound)
      .catch((err) => setError(errorCode(err)));
  }, [account, code]);

  if (!code) return <ErrorNote code={error} />;
  if (status === 'unknown') return <FullScreenLoader label={ta('loading')} />;

  if (!account) {
    const next = encodeURIComponent(`/f/${code}`);
    return (
      <div className="panel panel-strong space-y-4 p-5 text-center">
        <p className="font-mono text-2xl tracking-[0.2em] text-gold-light" dir="ltr">
          {formatFriendCode(code)}
        </p>
        <p className="leading-relaxed">{t('signInFirst')}</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Link href={`/account?next=${next}`} className="btn btn-gold">
            {ta('signIn')}
          </Link>
          <Link href={`/account?mode=signup&next=${next}`} className="btn btn-outline">
            {ta('signUp')}
          </Link>
        </div>
      </div>
    );
  }

  if (error) return <ErrorNote code={error} />;
  if (!found) return <FullScreenLoader label={ta('loading')} />;

  async function answer(action: 'request' | 'accept') {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ relation: FriendRelation }>('/api/friends', { method: 'POST', json: { action, code } });
      setFound((f) => (f ? { ...f, relation: res.relation } : f));
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel panel-strong flex flex-col items-center gap-4 p-6 text-center">
      <span className="flex size-16 items-center justify-center rounded-full border border-gold/40 bg-black/30 text-3xl text-gold">
        <UserIcon />
      </span>
      <div>
        <p className="text-2xl font-bold">{found.username}</p>
        <p className="font-mono text-sm tracking-widest text-muted" dir="ltr">
          {formatFriendCode(found.code)}
        </p>
      </div>
      {found.relation === 'none' && (
        <>
          <p>{t('addPrompt', { name: found.username })}</p>
          <button type="button" className="btn btn-gold w-full" disabled={busy} onClick={() => void answer('request')}>
            {busy ? <Spinner /> : <UserPlusIcon />} {t('send')}
          </button>
        </>
      )}
      {found.relation === 'incoming' && (
        <>
          <p>{t('theyAsked', { name: found.username })}</p>
          <button type="button" className="btn btn-gold w-full" disabled={busy} onClick={() => void answer('accept')}>
            {busy ? <Spinner /> : <CheckIcon />} {t('accept')}
          </button>
        </>
      )}
      {found.relation === 'outgoing' && <p className="text-gold-light">{t('requestSent')}</p>}
      {found.relation === 'friend' && (
        <p className="text-gold-light">
          <CheckIcon /> {t('alreadyFriends')}
        </p>
      )}
      {found.relation === 'self' && <p className="text-muted">{t('thisIsYou')}</p>}
      <Link href="/friends" className="btn btn-ghost btn-sm">
        <UsersIcon /> {t('openFriends')}
      </Link>
    </div>
  );
}
