'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';
import { setAccount, signOut, useAccount } from '@/client/account';
import { api, errorCode } from '@/client/api';
import { PasswordInput } from '@/components/account/fields';
import { ErrorNote, FullScreenLoader, Modal, Segmented, Spinner } from '@/components/ui';
import { ChevronForwardIcon, LogoutIcon, TrashIcon, UserIcon, UsersIcon } from '@/components/icons';
import {
  AGE_MAX,
  AGE_MIN,
  formatFriendCode,
  PASSWORD_MIN,
  safeNext,
  USERNAME_MAX,
  type AccountView,
} from '@/lib/account';

type Mode = 'signin' | 'signup';

export function AccountPanel({ next, initialMode }: { next?: string; initialMode: Mode }) {
  const t = useTranslations('account');
  const router = useRouter();
  const { status, account } = useAccount();
  const target = safeNext(next);

  // Signed in with somewhere to go back to (e.g. an add-friend link): go there.
  useEffect(() => {
    if (account && target) router.replace(target);
  }, [account, target, router]);

  if (status === 'unknown' || (account && target)) return <FullScreenLoader label={t('loading')} />;
  if (!account) return <AuthForms initialMode={initialMode} next={target} />;
  return <Profile account={account} />;
}

// ---------------------------------------------------------------------------
// Sign in / sign up
// ---------------------------------------------------------------------------

function AuthForms({ initialMode, next }: { initialMode: Mode; next: string | null }) {
  const t = useTranslations('account');
  const [mode, setMode] = useState<Mode>(initialMode);
  return (
    <div className="space-y-5">
      <h1 className="font-display text-4xl font-bold gold-text">{mode === 'signin' ? t('signIn') : t('signUp')}</h1>
      <p className="text-sm leading-relaxed text-muted">{t('why')}</p>
      <Segmented<Mode>
        value={mode}
        onChange={setMode}
        options={[
          { value: 'signin', label: t('signIn') },
          { value: 'signup', label: t('signUp') },
        ]}
      />
      {mode === 'signin' ? <SignInForm next={next} /> : <SignUpForm />}
    </div>
  );
}

function SignInForm({ next }: { next: string | null }) {
  const t = useTranslations('account');
  const id = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ account: AccountView }>('/api/account/login', { method: 'POST', json: { email, password } });
      setAccount(res.account);
    } catch (err) {
      setError(errorCode(err));
      setBusy(false);
    }
  }

  const forgotHref = `/account/forgot${email ? `?email=${encodeURIComponent(email.trim())}` : ''}${next ? `${email ? '&' : '?'}next=${encodeURIComponent(next)}` : ''}`;
  return (
    <form onSubmit={submit} className="panel panel-strong space-y-4 p-5">
      <div>
        <label htmlFor={`${id}-email`} className="label">
          {t('email')}
        </label>
        <input
          id={`${id}-email`}
          className="input"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          dir="ltr"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div>
        <label htmlFor={`${id}-password`} className="label">
          {t('password')}
        </label>
        <PasswordInput id={`${id}-password`} value={password} onChange={setPassword} autoComplete="current-password" />
      </div>
      <ErrorNote code={error} />
      <button type="submit" className="btn btn-gold w-full" disabled={busy}>
        {busy && <Spinner />}
        {busy ? t('signingIn') : t('signIn')}
      </button>
      <Link href={forgotHref} className="block text-center text-sm text-gold-light underline-offset-4 hover:underline">
        {t('forgot')}
      </Link>
    </form>
  );
}

function SignUpForm() {
  const t = useTranslations('account');
  const locale = useLocale() as 'ar' | 'en';
  const id = useId();
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ account: AccountView }>('/api/account/signup', {
        method: 'POST',
        json: { username: username.trim(), fullName: fullName.trim(), age: Number(age), email: email.trim(), password, language: locale },
      });
      setAccount(res.account);
    } catch (err) {
      setError(errorCode(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="panel panel-strong space-y-4 p-5">
      <div>
        <label htmlFor={`${id}-username`} className="label">
          {t('username')}
        </label>
        <input
          id={`${id}-username`}
          className="input text-lg"
          required
          minLength={3}
          maxLength={USERNAME_MAX}
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <p className="mt-1.5 text-xs leading-relaxed text-muted">{t('usernameHint')}</p>
      </div>
      <div className="grid grid-cols-[1fr_6rem] gap-3">
        <div>
          <label htmlFor={`${id}-name`} className="label">
            {t('fullName')}
          </label>
          <input
            id={`${id}-name`}
            className="input"
            required
            maxLength={60}
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor={`${id}-age`} className="label">
            {t('age')}
          </label>
          <input
            id={`${id}-age`}
            className="input text-center"
            type="number"
            inputMode="numeric"
            required
            min={AGE_MIN}
            max={AGE_MAX}
            value={age}
            onChange={(e) => setAge(e.target.value.replace(/\D/g, '').slice(0, 3))}
          />
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-email`} className="label">
          {t('email')}
        </label>
        <input
          id={`${id}-email`}
          className="input"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          dir="ltr"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div>
        <label htmlFor={`${id}-password`} className="label">
          {t('password')}
        </label>
        <PasswordInput id={`${id}-password`} value={password} onChange={setPassword} autoComplete="new-password" minLength={PASSWORD_MIN} />
        <p className="mt-1.5 text-xs text-muted">{t('passwordHint')}</p>
      </div>
      <p className="rounded-xl border border-gold/15 bg-black/20 px-3 py-2 text-xs leading-relaxed text-muted">{t('privacy')}</p>
      <ErrorNote code={error} />
      <button type="submit" className="btn btn-gold w-full" disabled={busy}>
        {busy && <Spinner />}
        {busy ? t('creating') : t('signUp')}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Signed in
// ---------------------------------------------------------------------------

function Profile({ account }: { account: AccountView }) {
  const t = useTranslations('account');
  const tc = useTranslations('common');
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <span className="flex size-16 shrink-0 items-center justify-center rounded-full border border-gold/40 bg-black/30 text-3xl text-gold">
          <UserIcon />
        </span>
        <div className="min-w-0">
          <h1 className="truncate font-display text-3xl font-bold gold-text">{t('welcome', { name: account.username })}</h1>
          <p className="text-sm text-muted">
            {t('friendId')}:{' '}
            <span className="font-mono tracking-widest text-gold-light" dir="ltr">
              {formatFriendCode(account.friendCode)}
            </span>
          </p>
        </div>
      </div>

      <Link href="/friends" className="panel panel-strong flex items-center gap-3 p-4 transition-colors hover:border-gold/60">
        <UsersIcon className="text-2xl text-gold" />
        <span className="flex-1 font-bold">{t('friends')}</span>
        <ChevronForwardIcon className="text-gold" />
      </Link>

      <section className="panel space-y-3 p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-gold-light">{t('details')}</h2>
          {!editing && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
              {t('edit')}
            </button>
          )}
        </div>
        {editing ? (
          <EditProfile account={account} onDone={() => setEditing(false)} />
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">{t('username')}</dt>
            <dd className="font-semibold">{account.username}</dd>
            <dt className="text-muted">{t('fullName')}</dt>
            <dd>{account.fullName}</dd>
            <dt className="text-muted">{t('age')}</dt>
            <dd>{account.age}</dd>
            <dt className="text-muted">{t('email')}</dt>
            <dd className="truncate" dir="ltr">
              {account.email}
            </dd>
          </dl>
        )}
        <p className="text-xs leading-relaxed text-muted">{t('privacy')}</p>
      </section>

      <div className="flex flex-wrap justify-between gap-2">
        <button
          type="button"
          className="btn btn-outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await signOut().catch(() => undefined);
            setBusy(false);
          }}
        >
          {busy ? <Spinner /> : <LogoutIcon />} {t('signOut')}
        </button>
        <button type="button" className="btn btn-ghost text-blood-light" onClick={() => setDeleting(true)}>
          <TrashIcon /> {t('deleteAccount')}
        </button>
      </div>
      <DeleteAccount open={deleting} onClose={() => setDeleting(false)} />
      <p className="text-center text-xs text-muted">
        <Link href="/" className="underline-offset-4 hover:underline">
          {tc('home')}
        </Link>
      </p>
    </div>
  );
}

function EditProfile({ account, onDone }: { account: AccountView; onDone: () => void }) {
  const t = useTranslations('account');
  const tc = useTranslations('common');
  const id = useId();
  const [username, setUsername] = useState(account.username);
  const [fullName, setFullName] = useState(account.fullName);
  const [age, setAge] = useState(String(account.age));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ account: AccountView }>('/api/account', {
        method: 'PATCH',
        json: { username: username.trim(), fullName: fullName.trim(), age: Number(age) },
      });
      setAccount(res.account);
      onDone();
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label htmlFor={`${id}-username`} className="label">
          {t('username')}
        </label>
        <input
          id={`${id}-username`}
          className="input"
          required
          minLength={3}
          maxLength={USERNAME_MAX}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-[1fr_6rem] gap-3">
        <div>
          <label htmlFor={`${id}-name`} className="label">
            {t('fullName')}
          </label>
          <input id={`${id}-name`} className="input" required maxLength={60} value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${id}-age`} className="label">
            {t('age')}
          </label>
          <input
            id={`${id}-age`}
            className="input text-center"
            type="number"
            inputMode="numeric"
            required
            min={AGE_MIN}
            max={AGE_MAX}
            value={age}
            onChange={(e) => setAge(e.target.value.replace(/\D/g, '').slice(0, 3))}
          />
        </div>
      </div>
      <ErrorNote code={error} />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>
          {tc('cancel')}
        </button>
        <button type="submit" className="btn btn-gold btn-sm" disabled={busy}>
          {busy && <Spinner />}
          {busy ? tc('saving') : tc('save')}
        </button>
      </div>
    </form>
  );
}

function DeleteAccount({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations('account');
  const tc = useTranslations('common');
  const id = useId();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/api/account/delete', { method: 'POST', json: { password } });
      setAccount(null);
      onClose();
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} labelledBy={`${id}-title`}>
      <form onSubmit={submit} className="space-y-4">
        <h2 id={`${id}-title`} className="text-lg font-bold text-blood-light">
          {t('deleteAccount')}
        </h2>
        <p className="text-sm leading-relaxed">{t('deleteHint')}</p>
        <div>
          <label htmlFor={`${id}-password`} className="label">
            {t('password')}
          </label>
          <PasswordInput id={`${id}-password`} value={password} onChange={setPassword} autoComplete="current-password" />
        </div>
        <ErrorNote code={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {tc('cancel')}
          </button>
          <button type="submit" className="btn btn-danger" disabled={busy || !password}>
            {busy && <Spinner />}
            {busy ? t('deleting') : t('deleteAccount')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
