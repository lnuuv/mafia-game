'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState, useSyncExternalStore } from 'react';
import { useAccount } from '@/client/account';
import { api, errorCode } from '@/client/api';
import { getNative, scanFailure } from '@/client/native';
import { subscribeUser } from '@/client/realtime';
import { useCopy } from '@/components/account/fields';
import { QrCode } from '@/components/QrCode';
import { QrScanner } from '@/components/QrScanner';
import { ErrorNote, FullScreenLoader, Modal, Spinner, useConfirm } from '@/components/ui';
import { CameraIcon, CheckIcon, CloseIcon, LinkIcon, QrIcon, UserPlusIcon } from '@/components/icons';
import { formatFriendCode, friendCodeSchema, type FriendEntry, type FriendRelation, type FriendsView } from '@/lib/account';
import { parseScanned } from '@/lib/scan';

const subscribeNothing = () => () => undefined;

export function FriendsPanel() {
  const t = useTranslations('friends');
  const ta = useTranslations('account');
  const { status, account } = useAccount();
  if (status === 'unknown') return <FullScreenLoader label={ta('loading')} />;
  if (!account) {
    return (
      <div className="panel panel-strong space-y-4 p-5 text-center">
        <p className="leading-relaxed">{t('signInFirst')}</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Link href="/account?next=/friends" className="btn btn-gold">
            {ta('signIn')}
          </Link>
          <Link href="/account?mode=signup&next=/friends" className="btn btn-outline">
            {ta('signUp')}
          </Link>
        </div>
      </div>
    );
  }
  return <Friends friendCode={account.friendCode} channel={account.channel} />;
}

function Friends({ friendCode, channel }: { friendCode: string; channel: string }) {
  const t = useTranslations('friends');
  const [view, setView] = useState<FriendsView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirm, dialog] = useConfirm();

  const load = useCallback(() => {
    api<FriendsView>('/api/friends')
      .then((v) => {
        setView(v);
        setLoadError(null);
      })
      .catch((err) => setLoadError(errorCode(err)));
  }, []);

  useEffect(() => {
    load();
    // Requests and answers from others arrive as pings on the account's channel.
    const off = subscribeUser(channel, load);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      off();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [channel, load]);

  const act = useCallback(
    async (action: 'request' | 'accept' | 'remove', code: string, username?: string) => {
      setBusy(`${action}:${code}`);
      setActionError(null);
      setNotice(null);
      try {
        const res = await api<{ relation: FriendRelation }>('/api/friends', { method: 'POST', json: { action, code } });
        if (action === 'request' && username !== undefined && res.relation !== 'none') {
          setNotice(t(`result.${res.relation}`, { name: username }));
        }
        load();
        return res.relation;
      } catch (err) {
        setActionError(errorCode(err));
        return null;
      } finally {
        setBusy(null);
      }
    },
    [load, t],
  );

  return (
    <div className="space-y-5">
      <MyId code={friendCode} />
      <AddFriend
        onAdd={async (code) => {
          setNotice(null);
          setActionError(null);
          // Look the player up first so the result can name them.
          try {
            const found = await api<{ username: string; relation: FriendRelation }>(`/api/friends/${code}`);
            if (found.relation === 'self') {
              setActionError('CANNOT_ADD_SELF');
              return false;
            }
            return (await act('request', code, found.username)) !== null;
          } catch (err) {
            setActionError(errorCode(err));
            return false;
          }
        }}
      />
      {notice && (
        <p role="status" className="rounded-xl border border-gold/30 bg-gold/10 px-3 py-2 text-sm text-gold-light">
          {notice}
        </p>
      )}
      <ErrorNote code={actionError ?? loadError} />

      {!view ? (
        !loadError && (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        )
      ) : (
        <>
          {view.incoming.length > 0 && (
            <FriendList title={t('incoming')} entries={view.incoming}>
              {(f) => (
                <>
                  <button type="button" className="btn btn-gold btn-sm" disabled={busy !== null} onClick={() => void act('accept', f.code)}>
                    {busy === `accept:${f.code}` ? <Spinner /> : <CheckIcon />} {t('accept')}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => void act('remove', f.code)}>
                    {t('decline')}
                  </button>
                </>
              )}
            </FriendList>
          )}
          <FriendList title={t('list', { n: view.friends.length })} entries={view.friends} empty={t('empty')}>
            {(f) => (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy !== null}
                onClick={async () => {
                  if (await confirm(t('removeConfirm', { name: f.username }), { danger: true, confirmLabel: t('remove') })) {
                    void act('remove', f.code);
                  }
                }}
              >
                {t('remove')}
              </button>
            )}
          </FriendList>
          {view.outgoing.length > 0 && (
            <FriendList title={t('outgoing')} entries={view.outgoing}>
              {(f) => (
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => void act('remove', f.code)}>
                  <CloseIcon /> {t('cancel')}
                </button>
              )}
            </FriendList>
          )}
        </>
      )}
      {dialog}
    </div>
  );
}

function FriendList({
  title,
  entries,
  empty,
  children,
}: {
  title: string;
  entries: FriendEntry[];
  empty?: string;
  children: (f: FriendEntry) => React.ReactNode;
}) {
  return (
    <section className="panel p-4">
      <h2 className="mb-2 font-bold text-gold-light">{title}</h2>
      {entries.length === 0 ? (
        <p className="py-2 text-sm text-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-gold/10">
          {entries.map((f) => (
            <li key={f.code} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate font-semibold">{f.username}</p>
                <p className="font-mono text-xs tracking-widest text-muted" dir="ltr">
                  {formatFriendCode(f.code)}
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">{children(f)}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** My friend ID, with its add link and QR code. */
function MyId({ code }: { code: string }) {
  const t = useTranslations('friends');
  const tc = useTranslations('common');
  const origin = useSyncExternalStore(subscribeNothing, () => window.location.origin, () => '');
  const [qr, setQr] = useState(false);
  const [copied, copy] = useCopy();
  const link = origin ? `${origin}/f/${code}` : '';
  return (
    <section className="panel panel-strong flex flex-col items-center gap-3 p-5 text-center">
      <p className="text-xs text-muted">{t('myId')}</p>
      <p className="font-mono text-4xl font-bold tracking-[0.2em] text-gold-light" dir="ltr">
        {formatFriendCode(code)}
      </p>
      <p className="max-w-xs text-sm text-muted">{t('shareHint')}</p>
      {qr && link && <QrCode value={link} size={220} label={t('qrLabel')} />}
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => void copy('id', code)}>
          {copied === 'id' ? <CheckIcon /> : null} {copied === 'id' ? tc('copied') : t('copyId')}
        </button>
        <button type="button" className="btn btn-outline btn-sm" disabled={!link} onClick={() => void copy('link', link)}>
          {copied === 'link' ? <CheckIcon /> : <LinkIcon />} {copied === 'link' ? tc('copied') : t('copyLink')}
        </button>
        {typeof navigator !== 'undefined' && 'share' in navigator && link && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigator.share({ url: link }).catch(() => undefined)}>
            {tc('share')}
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setQr((v) => !v)}>
          <QrIcon /> {qr ? t('hideQr') : t('showQr')}
        </button>
      </div>
    </section>
  );
}

/** Add by typing a friend ID, or by scanning a friend's code. */
function AddFriend({ onAdd }: { onAdd: (code: string) => Promise<boolean> }) {
  const t = useTranslations('friends');
  const tj = useTranslations('join');
  const id = useId();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const parsed = friendCodeSchema.safeParse(value);

  const submit = useCallback(
    async (code: string) => {
      setBusy(true);
      if (await onAdd(code)) setValue('');
      setBusy(false);
    },
    [onAdd],
  );

  const onScan = useCallback(
    (text: string) => {
      setScanning(false);
      const result = parseScanned(text, window.location.origin);
      if (!result?.friend) {
        setScanError(t('invalidQr'));
        return;
      }
      setScanError(null);
      setValue(formatFriendCode(result.friend));
      void submit(result.friend);
    },
    [submit, t],
  );

  const startScan = useCallback(async () => {
    setScanError(null);
    const native = getNative();
    if (!native) {
      setScanning(true);
      return;
    }
    if (!native.capabilities.scanner) {
      setScanError(tj('noCamera'));
      return;
    }
    try {
      const text = await native.scanQr();
      if (text) onScan(text);
    } catch (err) {
      const reason = scanFailure(err);
      if (reason === 'busy') return;
      setScanError(reason === 'permission_denied' ? tj('cameraDenied') : tj('noCamera'));
    }
  }, [onScan, tj]);

  return (
    <section className="panel space-y-3 p-5">
      <h2 className="font-bold text-gold-light">{t('add')}</h2>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (parsed.success) void submit(parsed.data);
        }}
      >
        <div>
          <label htmlFor={`${id}-code`} className="label">
            {t('idLabel')}
          </label>
          <input
            id={`${id}-code`}
            className="input text-center font-mono text-2xl tracking-[0.25em] uppercase"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={9}
            placeholder={t('idPlaceholder')}
            dir="ltr"
            value={value}
            onChange={(e) => setValue(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
          />
        </div>
        <button type="submit" className="btn btn-gold w-full" disabled={busy || !parsed.success}>
          {busy ? <Spinner /> : <UserPlusIcon />} {t('send')}
        </button>
      </form>
      <button type="button" className="btn btn-outline w-full" onClick={() => void startScan()}>
        <CameraIcon /> {t('scan')}
      </button>
      {scanError && (
        <p role="alert" className="text-center text-sm text-blood-light">
          {scanError}
        </p>
      )}
      <Modal open={scanning} onClose={() => setScanning(false)}>
        {scanning && <QrScanner onResult={onScan} onClose={() => setScanning(false)} />}
      </Modal>
    </section>
  );
}
